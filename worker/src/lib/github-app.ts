// GitHub App auth. The Worker holds TELSTAR_APP_ID + TELSTAR_APP_PRIVATE_KEY
// and mints a 1h installation token per job — the App key never enters the
// container (DECISIONS). RS256 JWT via WebCrypto only, no dependencies.
// Fallback for pre-App operation (Q2): TELSTAR_GH_PAT is passed through.
import type { Env } from "../env";
import { b64Decode, b64urlEncode, encode } from "./bytes";

const GH_API = "https://api.github.com";
const API_TIMEOUT_MS = 10_000;

export class GitHubApiError extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`github api ${path} -> ${status}`);
    this.name = "GitHubApiError";
  }
}

// PEM → DER: tolerates any -----BEGIN/END ...----- armor lines and wrapped
// base64. Never logs the material.
const pemToDer = (pem: string): Uint8Array<ArrayBuffer> => {
  if (pem.includes("BEGIN RSA PRIVATE KEY"))
    throw new Error(
      "TELSTAR_APP_PRIVATE_KEY is PKCS#1 (BEGIN RSA PRIVATE KEY); WebCrypto needs PKCS#8 — convert with: openssl pkcs8 -topk8 -nocrypt -in key.pem -out key.pkcs8.pem",
    );
  const b64 = pem.replace(/-----[A-Z0-9 ]*-----/g, "").replace(/\s+/g, "");
  if (!b64) throw new Error("TELSTAR_APP_PRIVATE_KEY has no PEM body");
  return b64Decode(b64);
};

// App JWT: 9-minute window, iat backdated 60s for clock skew (GitHub docs).
const signAppJwt = async (appId: string, privateKeyPem: string): Promise<string> => {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = [
    b64urlEncode(encode(JSON.stringify({ alg: "RS256", typ: "JWT" }))),
    b64urlEncode(encode(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }))),
  ].join(".");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encode(unsigned));
  return `${unsigned}.${b64urlEncode(signature)}`;
};

const api = async (token: string, method: string, path: string, body?: unknown) => {
  const res = await fetch(`${GH_API}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "telstar",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!res.ok) throw new GitHubApiError(res.status, path);
  return res.json();
};

export type RepoToken = { token: string; expiresAt: number | null };

// Installation token scoped to the single repo (least privilege), or the
// feature-flagged PAT fallback. null = no GitHub auth configured at all.
export const tokenForRepo = async (
  env: Env,
  owner: string,
  repo: string,
): Promise<RepoToken | null> => {
  if (env.TELSTAR_APP_ID && env.TELSTAR_APP_PRIVATE_KEY) {
    const jwt = await signAppJwt(env.TELSTAR_APP_ID, env.TELSTAR_APP_PRIVATE_KEY);
    const installation = (await api(jwt, "GET", `/repos/${owner}/${repo}/installation`)) as {
      id: number;
    };
    const minted = (await api(jwt, "POST", `/app/installations/${installation.id}/access_tokens`, {
      repositories: [repo],
    })) as { token: string; expires_at: string };
    return { token: minted.token, expiresAt: Date.parse(minted.expires_at) };
  }
  if (env.TELSTAR_GH_PAT) return { token: env.TELSTAR_GH_PAT, expiresAt: null };
  return null;
};

export type PullInfo = {
  head_sha: string;
  author: string;
  author_type: string;
  draft: boolean;
  state: string;
};

// PR facts the webhook path needs but comment payloads don't carry — head
// SHA (dispatch key) plus author/draft for the same gates the Actions
// caller applies. Installation token is mintable by construction: unsigned
// payloads never reach this call and signed ones only arrive for repos
// where the App is installed.
export const getPr = async (
  env: Env,
  owner: string,
  repo: string,
  prNumber: number,
): Promise<PullInfo | null> => {
  const minted = await tokenForRepo(env, owner, repo);
  if (!minted) return null;
  const pr = (await api(minted.token, "GET", `/repos/${owner}/${repo}/pulls/${prNumber}`)) as {
    head: { sha: string };
    user: { login: string; type: string };
    draft: boolean;
    state: string;
  };
  return {
    head_sha: pr.head.sha,
    author: pr.user.login,
    author_type: pr.user.type,
    draft: pr.draft,
    state: pr.state,
  };
};

// Best-effort PR status comment — every terminal job state must surface
// somewhere (GOALS). Never throws; failure is logged and reported false.
export const postPrComment = async (
  env: Env,
  owner: string,
  repo: string,
  prNumber: number,
  body: string,
): Promise<boolean> => {
  try {
    const minted = await tokenForRepo(env, owner, repo);
    if (!minted) return false;
    await api(minted.token, "POST", `/repos/${owner}/${repo}/issues/${prNumber}/comments`, { body });
    return true;
  } catch (err) {
    console.warn("telstar: status comment failed", err);
    return false;
  }
};
