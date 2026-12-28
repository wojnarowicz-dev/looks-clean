<div align="center">

# looks-clean

**Finds the places where a failure looks exactly like an empty result.**

[![CI](https://github.com/wojnarowicz-dev/looks-clean/actions/workflows/ci.yml/badge.svg)](https://github.com/wojnarowicz-dev/looks-clean/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/looks-clean.svg)](https://www.npmjs.com/package/looks-clean)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<sub>Claude Code plugin · MCP server · GitHub Action · Node.js 18+ · macOS, Linux, and Windows</sub>

[Quick start](#quick-start) · [GitHub Action](#github-action) · [Reference](docs/reference.md) · [Changelog](CHANGELOG.md)

![looks-clean catching .catch(() => []) and a swallowed error](https://raw.githubusercontent.com/wojnarowicz-dev/looks-clean/main/docs/demo.svg)

</div>

`looks-clean` reports sites where a failure looks exactly like an empty result.
It reads a JavaScript, TypeScript, Java, or Dart project and compares each site
with its neighbours. One command, no config file, and a non-zero exit when a
handler hides a failure behind the same value a healthy empty read would return.

```bash
npx looks-clean scan .
```

<!-- lc:clone-only reason="examples/project ships with the repository, not with the package" -->

A real run over `examples/project` prints 7 findings and exits `1`:

```
looks-clean — failure that is indistinguishable from an empty result
root=examples/project
read: 4 files, 50 functions, 15 error handlers, 19 external reads
rules: swallowed, default-on-error, no-timeout, same-answer   layer: file   minpop: 3
settings: exclusions=21 (config: .looks-clean.json)
findings: 7
per rule: swallowed=2  default-on-error=3  no-timeout=1  same-answer=1
layers where every peer does it the same way, so nothing was reported: 12   (--verbose lists them)

## [1] default-on-error   api.js:44

     sb.rpc answers [] on failure, and [] also means "no data"

WHERE YOU DIFFER FROM YOUR OWN CODE
     3 of 4 error handlers on supabase in this file api.js carry the outcome alongside the
     value. This one does not:
       api.js:13   sb.rpc — answers with the outcome attached
       api.js:22   sb.rpc — answers with the outcome attached
       api.js:31   sb.rpc — answers with the outcome attached

WHY IT MATTERS
     [] is exactly what a healthy read returns when there is genuinely nothing
     there. The caller receives the same value either way, so "could not check"
     arrives dressed as "checked, and there is none".

FIX
     Say which of the two it is, the way the neighbours above already do.
     Not a defect? Write `// looks-clean: ok — reason` on that line, or above it.

... and 5 more findings (--top raises the limit)

summary: actionable=7  explained=12  notApplicable=0  unreachable=0
```

```yaml
- uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
- uses: wojnarowicz-dev/looks-clean@v0
```

A handler that is not empty still hides the failure. ESLint `no-empty` stays
silent, because the block is not empty:

```js
// three neighbours in this file already answer with the outcome attached
.catch(() => ({ known: false, value: [] }));

// this one does not — three seconds, and the bug is invisible to a linter
.catch(() => []);
```

## Requirements

- Node.js 18 or newer
- macOS, Linux, or Windows
- npm installs the tree-sitter parsers the scanner loads
- No config file

## Quick start

```bash
npx looks-clean scan .                      # scan the current directory
npx looks-clean scan src --format sarif     # print SARIF 2.1.0 on stdout
npx looks-clean scan . --fail-on-state      # CI: exit 1 on any finding
npx looks-clean --version                   # print the installed version
```

Use with Claude Code v2.1.337+: `/plugin install wojnarowicz-dev/looks-clean`

Smoke check: `npx looks-clean --version`, then from a clone
`npx looks-clean scan examples/project --config .looks-clean.json` (exit `1`,
7 findings). The scanner runs 4 rules; `npx looks-clean rules` lists them on
Node.js.

This page describes 0.6.0. npm still serves 0.5.1; until 0.6.0 is published,
install the current code with `npm install -D github:wojnarowicz-dev/looks-clean`.

No telemetry — runs locally and offline.

`examples/project` ships with the clone, not with the npm package. Scanning
`test/fixtures/project` directly exits `2` because test directories are
excluded by default.

## GitHub Action

Copy this into `.github/workflows/looks-clean.yml`, or run `looks-clean init`
(`--dry-run` prints the file). Claude Code: `/looks-clean-init`. Exit `1` fails
the job; exit `2` means the scan could not look, and that is not a clean result.

```yaml
name: Silent Failure Audit
on: [pull_request]

permissions: {}

jobs:
  looks-clean:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          persist-credentials: false
      - uses: wojnarowicz-dev/looks-clean@v0
```

SARIF upload and the command-line workflow stay in [docs/reference.md](docs/reference.md).

| exit | meaning |
|---|---|
| `0` | ran, and nothing new is actionable |
| `1` | NEW actionable findings — or, with `--fail-on-state`, any at all |
| `2` | NOTHING was actionable AND something could not be read |

## MCP

`looks-clean` includes a built-in stdio MCP server (`--mcp` or `mcp`) exposing
`looks_clean_scan` and `looks_clean_rules`:

```json
{
  "mcpServers": {
    "looks-clean": {
      "command": "npx",
      "args": ["-y", "looks-clean", "--mcp"]
    }
  }
}
```

## Reference

Rules, neighbour layers, muting, precision measurements, exit codes, and the
test suite: [docs/reference.md](docs/reference.md).

Related MIT tools: [odd-one-out](https://github.com/wojnarowicz-dev/odd-one-out),
[said-vs-done](https://github.com/wojnarowicz-dev/said-vs-done),
[supadrift](https://github.com/wojnarowicz-dev/supadrift).

## Licence

MIT — Aleksander Wojnarowicz. See `LICENSE`.
