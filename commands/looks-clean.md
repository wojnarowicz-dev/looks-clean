---
description: Scan the current project with looks-clean and fix real silent-failure findings
argument-hint: "[dir]"
allowed-tools: Bash(npx looks-clean:*), Bash(node bin/looks-clean.mjs:*)
---

Scan the tree at `$ARGUMENTS` (default `.`) for handlers whose failure value looks like an empty result.

## Run

Prefer the published CLI. If this checkout is the looks-clean repository, the local CLI is equivalent:

```bash
npx looks-clean scan .
node bin/looks-clean.mjs scan .
```

Use the directory the user named when `$ARGUMENTS` is set. Always pass `scan` and a path. Do not invent flags.

## Read the result

1. Record the exit code. `0` means the run finished and nothing new is actionable. `1` means new actionable findings. `2` means the scan could not look — that is not a clean tree.
2. Confirm the header printed `read:` with a non-zero file count. `findings: 0` after `read: 0 files` is not a clean result.
3. Parse each finding: file, line, rule, neighbour count, and the suggested fix.
4. Report the findings and the exit code to the user before editing anything.

## Fix

Fix real issues in the source. Copy the mechanism neighbouring handlers already use: attach the outcome, leave a trace, add the timeout the neighbours already have, or make the failure path answer differently from the empty path.

Do not silence checks. Do not add `// looks-clean: ok` unless the user asks to mute a deliberate site. Do not skip rules, raise `--minpop`, or narrow the scan to hide a finding. After a fix, re-run the same command and confirm the finding is gone for the right reason.
