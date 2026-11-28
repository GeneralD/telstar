// devin argv construction, extracted for testability — the model precedence
// (job body > DEVIN_MODEL env > plugin default = omit --model) is the
// behavioral contract the relay's allowlist feeds into.
export const modelArgs = (job, envModel) => {
  const model = job.model ?? envModel;
  return model ? ["--model", model] : [];
};
