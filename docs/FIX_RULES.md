# SurakshitPath Fix Rules

- Re-read current code first; audit line numbers may have shifted.
- If an audit claim is wrong, say so and don't force a change.
- Touch only what the batch names. If another file is needed, ask.
- No new dependencies without asking. No file deletion unless told.
- Never fake success, data or safety. Never print secrets.
- After changes run tsc, build and tests; paste results vs baseline.
- Report: files changed, what changed, NOT DONE, UNSURE.
- Commit once per batch with the batch name. Do not push.
