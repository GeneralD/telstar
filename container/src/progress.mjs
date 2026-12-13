// Progress-file observation — the devin hooks touch this file on every
// Pre/PostToolUse, so its mtime is tool activity rather than agent prose.
import { statSync } from "node:fs";

export const fileProgressAt = (path) => {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
};

// A future mtime is a clock artifact or a process writing outside the hook;
// either way it must not become permanent progress. Activity observed now
// may count as now, never later.
export const mergedProgressAt = (outputAt, fileAt, now = Date.now()) =>
  Math.min(Math.max(outputAt, fileAt ?? 0), now);
