import { defineConfig } from "vitest/config";

// Plain vitest: tests import worker/src/app.ts (fetch-level). The workerd
// pool gets wired when DO-level tests land — app.ts deliberately never
// imports `cloudflare:workers` (see worker/src/index.ts).
export default defineConfig({
  test: {
    include: ["worker/tests/**/*.test.ts", "container/tests/**/*.test.mjs"],
    coverage: { reporter: ["text"], include: ["worker/src/**/*.ts"] },
  },
});
