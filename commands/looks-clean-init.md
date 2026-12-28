---
description: Preview a looks-clean GitHub Actions workflow and write it only after the user confirms
argument-hint: "[dir]"
allowed-tools: Bash(node:*)
---

Preview a hardened GitHub Actions workflow for `$ARGUMENTS` (default `.`). Do not download a package to start it. Do not write any file until the user confirms.

## Preview

Run the CLI bundled with this plugin:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" init --dry-run
```

When `$ARGUMENTS` names a directory, pass that same path after `init`. Show the generated YAML to the user. `--dry-run` must not create or modify files.

## Write

Write the workflow only after the user confirms. Use the same directory as the preview: `$ARGUMENTS` when it names a directory, otherwise `.`. The file is `<dir>/.github/workflows/looks-clean.yml`.

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" init
```

When `$ARGUMENTS` names a directory, pass that same path after `init` on this write as well. If that file already exists, do not overwrite it unless the user confirms replacement, then pass `--force`. Record the exit code. `0` means the workflow was written. A non-zero exit means nothing was overwritten.
