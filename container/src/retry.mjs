// Transient-replication retry. Automation fires within seconds of PR creation,
// but refs/pull/N/head fans out across GitHub's backends asynchronously — a
// clone can hit a replica that has the repo while the fetch hits one that does
// not yet have the ref ("couldn't find remote ref"). The ref is never truly
// absent for an open PR, so backoff-and-retry is the correct and complete fix;
// anything else (auth, missing repo) is deterministic and must NOT be retried.
export const REF_MISSING = /couldn't find remote ref/;

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// retryOn classifies the failure; only classified-transient errors consume a
// retry. Delays bound the total added latency (~41s worst case) far under the
// job ceiling.
export const withRetry = async (
  fn,
  { delays = [3000, 6000, 12000, 20000], retryOn = () => false, sleep = defaultSleep } = {},
) => {
  let lastError;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      if (attempt === delays.length || !retryOn(e)) throw e;
      await sleep(delays[attempt]);
    }
  }
  throw lastError;
};
