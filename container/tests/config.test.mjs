import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { loadModels } from "../src/config.mjs";

const dirs = [];
const dir = () => {
  const d = mkdtempSync(join(tmpdir(), "telstar-cfg-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("loadModels", () => {
  it("reads the models list from the shared catalog file", () => {
    const p = join(dir(), "telstar.json");
    writeFileSync(p, JSON.stringify({ models: ["swe-2-1", "swe-2-1-lightning"] }));
    expect([...loadModels(p)].sort()).toEqual(["swe-2-1", "swe-2-1-lightning"]);
  });

  it("falls back to the built-in list on a missing file", () => {
    const warns = [];
    const models = loadModels(join(dir(), "absent.json"), (m) => warns.push(m));
    expect(models.has("swe-2-1-medium")).toBe(true);
    expect(models.has("swe-2-1-lightning")).toBe(false);
    expect(warns).toHaveLength(1);
  });

  it("falls back on malformed or empty models rather than accepting all", () => {
    for (const bad of ['{"models":[]}', '{"models":5}', "not json", '{"models":[""]}']) {
      const p = join(dir(), "bad.json");
      writeFileSync(p, bad);
      const models = loadModels(p);
      expect(models.has("swe-2-1-medium")).toBe(true);
      expect(models.has("anything-goes")).toBe(false);
    }
  });
});
