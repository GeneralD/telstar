import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { buildPrompt, modeText } from "../src/prompt.mjs";

// The template the image actually ships — render the real file so a
// placeholder/vocabulary drift between template and listener is caught here,
// not on a live review.
const SHIPPED_PROMPT = fileURLToPath(
  new URL("../../plugin/rootfs/home/node/.config/telstar/review-prompt.md", import.meta.url),
);
const BOT = "telstar-review[bot]";
const job = { owner: "GeneralD", repo: "telstar", pr_number: 42, head_sha: "abc1234", event: "opened" };

describe("buildPrompt over the shipped template", () => {
  const prompt = buildPrompt(job, "/tmp/telstar/w", { promptFile: SHIPPED_PROMPT, botLogin: BOT });

  it("interpolates the PR coordinates", () => {
    expect(prompt).toContain("GeneralD/telstar");
    expect(prompt).toContain("pull request #42");
    expect(prompt).toContain("abc1234");
  });

  it("leaves no unresolved {placeholder} or ${PLACEHOLDER} literal", () => {
    expect(prompt).not.toMatch(/\{[a-z_]+\}/);
    expect(prompt).not.toMatch(/\$\{[A-Z_]+\}/);
  });

  it("keeps the empty-findings safeguard the fallback carries", () => {
    expect(prompt).toContain("An empty-findings review is still submitted");
  });

  it("carries the mode text for the command", () => {
    expect(prompt).toContain("INCREMENTAL review");
    const full = buildPrompt({ ...job, command: "full-review" }, "/tmp/telstar/w", {
      promptFile: SHIPPED_PROMPT,
      botLogin: BOT,
    });
    expect(full).toContain("FULL review");
  });
});

describe("buildPrompt fallback", () => {
  it("uses the built-in prompt when the file is absent", () => {
    const prompt = buildPrompt(job, "/tmp/telstar/w", {
      promptFile: "/nonexistent/review-prompt.md",
      botLogin: BOT,
    });
    expect(prompt).toContain("GeneralD/telstar");
    expect(prompt).toContain("pull request #42");
    expect(prompt).not.toMatch(/\{[a-z_]+\}/);
  });
});

describe("modeText", () => {
  it("falls back to review for unknown commands", () => {
    expect(modeText({ command: "nope" }, BOT)).toContain("INCREMENTAL");
  });
});
