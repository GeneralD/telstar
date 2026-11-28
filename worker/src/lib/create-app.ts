import { Hono } from "hono";
import type { Env } from "../env";

// App factory: one place for error/notFound behavior, exemplar
// w3cj/hono-open-api-starter@cloudflare `src/lib/create-app.ts`.
export const createApp = () =>
  new Hono<{ Bindings: Env }>()
    .notFound((c) => c.json({ error: "not found" }, 404))
    .onError((err, c) => {
      console.error("unhandled", err);
      return c.json({ error: "internal" }, 500);
    });
