import { describe, expect, it } from "vitest";

import { modelArgs } from "../src/argv.mjs";

describe("modelArgs precedence", () => {
  it("job.model wins over the DEVIN_MODEL env", () => {
    expect(modelArgs({ model: "swe-2-1-max" }, "swe-2-1-low")).toEqual([
      "--model",
      "swe-2-1-max",
    ]);
  });

  it("falls back to the DEVIN_MODEL env", () => {
    expect(modelArgs({}, "swe-2-1-low")).toEqual(["--model", "swe-2-1-low"]);
  });

  it("omits --model when neither is set — plugin default applies", () => {
    expect(modelArgs({}, undefined)).toEqual([]);
    expect(modelArgs({ model: undefined }, undefined)).toEqual([]);
  });
});
