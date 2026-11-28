import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import { ReviewRunnerCore } from "./review-runner";

// One ReviewRunner per PR (`{owner}/{repo}#{pr}`): owns the container
// lifecycle and serializes jobs. All logic lives in ReviewRunnerCore — this
// class only binds it to the cloudflare:workers DurableObject base, which
// keeps the core importable in plain vitest (no workerd pool needed).
export class ReviewRunner extends DurableObject<Env> {
  private readonly core: ReviewRunnerCore;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.core = new ReviewRunnerCore(ctx, env);
  }

  override fetch(request: Request): Promise<Response> {
    return this.core.fetch(request);
  }

  override alarm(): Promise<void> {
    return this.core.alarm();
  }
}
