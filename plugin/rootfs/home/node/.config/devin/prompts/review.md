# Review prompt template

The container's job entrypoint renders this into the `devin -p` prompt.
Placeholders are filled by the relay payload (`worker`/`container`
contract); `${VAR}` names the field each carries.

```text
Review ${OWNER}/${REPO}#${PR_NUMBER} using the peer-review skill, then
post exactly one review via the GitHub Reviews API.

- headRefOid: ${HEAD_SHA}
- Scope: ${SCOPE}            # "incremental since ${PREV_SHA}" | "full"
- Depth: ${DEPTH}            # quick | standard (default) | thorough
- Verdict: COMMENT — the v1 relay posts COMMENT reviews. When the
  skill's verdict table says REQUEST_CHANGES, post COMMENT and name
  the table's verdict in the body; no human can confirm it here.
- Language: the repo's documented review convention, else the PR
  description's language.
- Depth is free — run the repo's test suite at ${HEAD_SHA} in a
  throwaway worktree when that is cheap, and say what you ran in the
  review body's verified-scope line.
- Finish with a stdout report: review URL, verdict, finding counts by
  severity, anything dropped as unverifiable, merge state if not
  MERGEABLE.
```
