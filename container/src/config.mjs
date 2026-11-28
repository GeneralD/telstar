// The shared review-policy file — copied to ~/.config/telstar/telstar.json by
// the image build; the Worker bundles the same shared/telstar.json source, so
// both gates enforce one catalog (policy is config, not logic — PRODUCT.md).
import { readFileSync } from "node:fs";

// Matches shared/telstar.json today. The file is the source of truth; this is
// only the fail-closed fallback when the copy is missing or unparseable —
// never silently accept everything.
const FALLBACK_MODELS = [
  "swe-2-1",
  "swe-2-1-low",
  "swe-2-1-medium",
  "swe-2-1-high",
  "swe-2-1-xhigh",
  "swe-2-1-max",
];

const usable = (v) =>
  Array.isArray(v) && v.length > 0 && v.every((m) => typeof m === "string" && m);

export const loadModels = (path, warn = () => {}) => {
  try {
    const models = JSON.parse(readFileSync(path, "utf8")).models;
    if (usable(models)) return new Set(models);
    warn(`telstar: ${path} has no usable models list — built-in defaults apply`);
  } catch (e) {
    warn(`telstar: cannot read ${path} (${e.message}) — built-in defaults apply`);
  }
  return new Set(FALLBACK_MODELS);
};
