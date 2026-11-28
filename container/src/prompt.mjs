// Prompt construction — extracted from listener.mjs for testability. The
// template file (~/.config/telstar/review-prompt.md, shipped from
// plugin/rootfs/) uses {lowercase} placeholders; the same vocabulary the
// relay schema's field names use. A placeholder with no key stays literal,
// so template drift is visible in the rendered prompt, and the prompt test
// renders the shipped file to catch it.
import { existsSync, readFileSync } from "node:fs";

export const modeText = (job, botLogin) =>
  ({
    review: `INCREMENTAL review — cover commits since the last review by ${botLogin} on this PR (gh pr view --json reviews); fall back to a full review if there is none.`,
    "full-review": "FULL review — examine the entire diff.",
    describe:
      "Post ONE pull-request comment (not a review) containing a suggested PR title and a walkthrough summary of the changeset; print COMMENT_URL=<url> when done and skip every review step below.",
  })[job.command ?? "review"] ?? modeText({ command: "review" }, botLogin);

export const buildPrompt = (job, workdir, { promptFile, botLogin }) => {
  const template = existsSync(promptFile) ? readFileSync(promptFile, "utf8") : null;
  const vars = {
    owner: job.owner,
    repo: job.repo,
    pr_number: String(job.pr_number),
    head_sha: job.head_sha,
    event: job.event,
    command: job.command ?? "review",
    mode: modeText(job, botLogin),
    workdir,
    bot_login: botLogin,
  };
  if (template) return template.replace(/\{([a-z_]+)\}/g, (m, k) => vars[k] ?? m);
  return `You are telstar, an automated PR review agent inside a container.

Review ${job.owner}/${job.repo} pull request #${job.pr_number} at ${job.head_sha} (event: ${job.event}, command: ${vars.command}).

Rules:
- The checkout at ${workdir} is already at ${job.head_sha} — confirm with: git rev-parse HEAD
- Read the diff with: gh pr diff ${job.pr_number} --repo ${job.owner}/${job.repo}
- ${vars.mode}
${job.event === "command" ? "" : `- If a review by ${botLogin} already exists for head SHA ${job.head_sha} (gh pr view --json reviews), do not post again — dedup is enforced at the GitHub side. (Explicit /telstar commands always run.)\n`}- Post exactly one COMMENT review via the GitHub Reviews API (gh api repos/${job.owner}/${job.repo}/pulls/${job.pr_number}/reviews -f event=COMMENT ...): a walkthrough summary body plus inline comments on valid diff lines where warranted. Put a severity label (High/Medium/Low) on every inline comment and use suggestion blocks when the fix is concrete. An empty-findings review is still submitted — silence reads as failure.
- Do not APPROVE or REQUEST_CHANGES. Do not push commits. Do not edit the PR itself.
- When done, print the review URL on one line as REVIEW_URL=<url>.
`;
};
