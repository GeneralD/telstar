import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { fileProgressAt, mergedProgressAt } from "../src/progress.mjs";

const dirs = [];

const fixture = () => {
  const dir = mkdtempSync(join(tmpdir(), "telstar-progress-test-"));
  dirs.push(dir);
  return join(dir, "devin-progress");
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
});

describe("fileProgressAt", () => {
  it("returns null when the progress file does not exist", () => {
    expect(fileProgressAt(join(tmpdir(), "telstar-progress-absent"))).toBeNull();
  });

  it("returns the touched file's mtime in milliseconds", () => {
    const path = fixture();
    writeFileSync(path, "");
    const at = new Date(1_700_000_000_000);
    utimesSync(path, at, at);
    expect(fileProgressAt(path)).toBe(1_700_000_000_000);
  });
});

describe("mergedProgressAt", () => {
  it("keeps the newest past-or-present activity", () => {
    expect(mergedProgressAt(100, 200, 300)).toBe(200);
    expect(mergedProgressAt(200, 100, 300)).toBe(200);
    expect(mergedProgressAt(200, null, 300)).toBe(200);
  });

  it("clamps a future file mtime to observation time", () => {
    expect(mergedProgressAt(100, 400, 300)).toBe(300);
  });
});
