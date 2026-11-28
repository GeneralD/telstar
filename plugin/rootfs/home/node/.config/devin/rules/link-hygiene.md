---
description: "Hyperlink hygiene in generated documents — when creating or editing Google Docs, Sheets, slides, HTML reports, exported artifacts, or pasted content meant for others, never leave bare URL text; anchor descriptive text and attach the URL as the link target."
trigger: model_decision
---

# Link Hygiene in Generated Documents

When producing content a human will read — Google Docs/Sheets edits via
API, generated HTML, Slack-friendly write-ups, exported artifacts — a bare
`https://...` string in a cell or paragraph is a defect, not a shortcut.

- Anchor text that describes the destination, and set the URL as the
  link target: `ずれメカニズム一覧`, `index.py#L95-L140`, `SP2-server#2108`.
- Multiple links in one cell/paragraph are fine — link each label
  separately (Sheets `textFormatRuns` + `format.link.uri`; Docs
  `updateTextStyle` + `link.url`; HTML `<a href>`).
- Only acceptable raw URL: when the user explicitly asks for the URL
  itself (e.g. "copy the link", terminal output meant for pasting into
  a browser bar) or a paste-buffer hand-off where link metadata cannot
  survive anyway.
- Tool notes: Docs API `insertText` inherits the surrounding paragraph
  style — fix `namedStyleType` after inserting; Sheets link runs need
  `startIndex` < string length, so skip the reset run on a trailing link.
