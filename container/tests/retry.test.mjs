import { describe, it, expect } from "vitest";
import { withRetry, REF_MISSING } from "../src/retry.mjs";

const noSleep = () => Promise.resolve();
const refMiss = () => new Error("fetch pr head failed (128): fatal: couldn't find remote ref pull/848/head");

describe("withRetry", () => {
  it("returns the first success without retrying", async () => {
    let calls = 0;
    const r = await withRetry(() => { calls++; return Promise.resolve("ok"); }, { sleep: noSleep });
    expect(r).toBe("ok");
    expect(calls).toBe(1);
  });

  it("retries a replication-lag ref miss until success", async () => {
    let calls = 0;
    const r = await withRetry(() => {
      calls++;
      if (calls < 3) throw refMiss();
      return Promise.resolve("fetched");
    }, { retryOn: (e) => REF_MISSING.test(e.message), sleep: noSleep });
    expect(r).toBe("fetched");
    expect(calls).toBe(3);
  });

  it("does not retry a deterministic auth failure", async () => {
    let calls = 0;
    await expect(withRetry(() => {
      calls++;
      throw new Error("fetch pr head failed (128): fatal: could not read Username");
    }, { retryOn: (e) => REF_MISSING.test(e.message), sleep: noSleep })).rejects.toThrow("could not read Username");
    expect(calls).toBe(1);
  });

  it("gives up after the delays are exhausted", async () => {
    let calls = 0;
    await expect(withRetry(() => {
      calls++;
      throw refMiss();
    }, { delays: [1, 1], retryOn: (e) => REF_MISSING.test(e.message), sleep: noSleep })).rejects.toThrow("couldn't find remote ref");
    expect(calls).toBe(3); // initial + 2 retries
  });

  it("waits the configured delay between attempts", async () => {
    const slept = [];
    let calls = 0;
    await withRetry(() => {
      calls++;
      if (calls < 2) throw refMiss();
      return Promise.resolve("ok");
    }, { delays: [7000], retryOn: (e) => REF_MISSING.test(e.message), sleep: async (ms) => void slept.push(ms) });
    expect(slept).toEqual([7000]);
  });
});

describe("REF_MISSING", () => {
  it("matches the exact git replication-lag message", () => {
    expect(REF_MISSING.test("fatal: couldn't find remote ref pull/848/head")).toBe(true);
    expect(REF_MISSING.test("fatal: could not read Username for 'https://github.com'")).toBe(false);
    expect(REF_MISSING.test("fatal: repository not found")).toBe(false);
  });
});
