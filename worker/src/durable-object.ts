import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

// One ReviewRunner per PR (`{owner}/{repo}#{pr}`): owns the container
// lifecycle and serializes jobs. Container work does NOT renew the DO's
// inactivity clock — setInactivityTimeout + alarms are the spec (DECISIONS).
export class ReviewRunner extends DurableObject<Env> {
  async fetch(_request: Request): Promise<Response> {
    return new Response("review runner not implemented", { status: 501 });
  }
}
