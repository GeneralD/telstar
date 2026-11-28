// Byte, hex, and base64 helpers shared by the edge crypto paths
// (HMAC verify, App-JWT signing, creds fingerprints). Worker globals only.
const encoder = new TextEncoder();

export const encode = (s: string): Uint8Array<ArrayBuffer> => encoder.encode(s);

export const hexEncode = (buf: ArrayBuffer | Uint8Array): string =>
  [...(buf instanceof Uint8Array ? buf : new Uint8Array(buf))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

// Strict decoder: rejects odd length and non-hex input instead of guessing.
export const hexDecode = (hex: string): Uint8Array<ArrayBuffer> | null =>
  /^[0-9a-f]*$/i.test(hex) && hex.length % 2 === 0
    ? Uint8Array.from((hex.match(/../g) ?? []).map((h) => Number.parseInt(h, 16)))
    : null;

export const b64Decode = (b64: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export const b64urlEncode = (buf: ArrayBuffer | Uint8Array): string => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
};

// Timing-safe equality — crypto.subtle.timingSafeEqual exists nowhere
// outside Node's webcrypto typing, so this runs the whole XOR reduction
// with no early exit on a matching prefix.
export const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean =>
  a.byteLength === b.byteLength && a.reduce((acc, x, i) => acc | (x ^ (b[i] ?? 0)), 0) === 0;

export const sha256Hex = async (s: string): Promise<string> =>
  hexEncode(await crypto.subtle.digest("SHA-256", encoder.encode(s)));
