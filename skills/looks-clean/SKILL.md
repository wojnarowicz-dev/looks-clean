---
name: looks-clean
description: Use when reviewing JavaScript, TypeScript, Java, or Dart for swallowed errors, catch handlers that return []/null/false/0, missing timeouts, or a failure path that looks identical to an empty result.
---

# looks-clean

Finds sites where the program says *I found nothing* instead of *I could not check*. Each site is compared with its neighbours in the same file and operation family, not with a rulebook. The tool never edits files.

## When to run it

- Code review, audit, or a check before release on JS, TS, Java, or Dart.
- A handler returns `[]`, `null`, `false`, or `0` on failure.
- A `catch` swallows the error with no log, rethrow, or visible trace.
- A read has no timeout while neighbouring reads of the same kind do.
- The user asks whether a failure looks like an empty result.

Skip a single function in isolation when the rest of the tree is unavailable: three of the four rules need neighbours.

## Commands

Always non-interactive. Node 18 or newer. Run the CLI bundled with this plugin:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" scan .
node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" scan ./src --json .looks-clean/run.json
node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" scan ./src --format json
node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" scan ./src --format sarif
node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" scan ./src --sarif looks-clean.sarif
node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" rank .looks-clean/run.json
node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" rules
node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" diff before.json after.json
```

Useful flags: `--rule swallowed,default-on-error,no-timeout,same-answer`, `--layer file|dir|root`, `--minpop 3`, `--top 15`, `--verbose`, `--all`, `--fail-on-state`, `--lang en|pl`.

`--json <file>` writes a run snapshot. Re-running with the same path reports only new findings unless `--all` is set.

`--format json` prints the snapshot on stdout. `--format sarif` prints SARIF 2.1.0 on stdout. `--sarif <file>` writes that SARIF document to a file and can be combined with text output.

## Exit codes

| code | meaning |
|---|---|
| `0` | ran, and nothing new is actionable |
| `1` | new actionable findings — or, with `--fail-on-state`, any at all |
| `2` | nothing was actionable **and** something could not be read |

Treat `2` as "could not look", never as a clean tree. A run that did report findings still exits `0` or `1` when part of the tree was unreadable; read `summary.unreachable`.

## How to read a finding

Each finding names the file and line, the neighbour count, why the empty-looking value is ambiguous, and a fix that copies the mechanism the neighbours already use. Mute a deliberate site with `// looks-clean: ok — reason` on that line or the line above. Do not apply fixes unless the user asks.

## Verification

1. Run `node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" scan <dir>` and record the exit code.
2. Confirm the header printed `read:` with a non-zero file count. `findings: 0` after `read: 0 files` is not a clean result.
3. Confirm the last line is `summary: actionable=… explained=… notApplicable=… unreachable=…`.
4. For JSON: `node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" scan <dir> --format json` must parse, and `summary.actionable` must match the finding list.
5. For SARIF: `node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" scan <dir> --format sarif` must parse as JSON with `"version": "2.1.0"` and `runs[0].tool.driver.name` equal to `looks-clean`.
6. If `--json` or `--sarif` was requested, confirm the output file exists and parses.
7. Re-run the same scan with `--json` pointed at the previous snapshot; only new findings should appear unless `--all` is set.
8. Exit `2` means stop and report what could not be read. Do not describe that run as clean.
