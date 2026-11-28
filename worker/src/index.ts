// Worker entry (wrangler `main`): exports the fetch app AND the DO class.
// Tests import `./app` directly — this file pulls `cloudflare:workers`,
// which only resolves inside workerd.
export { default } from "./app";
export { ReviewRunner } from "./durable-object";
