<div align="center">

# looks-clean

**Finds the places where a failure looks exactly like an empty result.**

[![CI](https://github.com/wojnarowicz-dev/looks-clean/actions/workflows/ci.yml/badge.svg)](https://github.com/wojnarowicz-dev/looks-clean/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/looks-clean.svg)](https://www.npmjs.com/package/looks-clean)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<sub>Claude Code plugin · MCP server · GitHub Action · Node 18+ · Linux and Windows</sub>

[Quick start](#quick-start) · [Reference](docs/reference.md) · [Changelog](CHANGELOG.md) · [Polski](README.pl.md)

![looks-clean catching .catch(() => []) and a swallowed error](https://raw.githubusercontent.com/wojnarowicz-dev/looks-clean/main/docs/demo.svg)

</div>

A handler that is not empty still hides the failure. ESLint `no-empty` stays
silent, because the block is not empty:

```js
// three neighbours in this file already answer with the outcome attached
.catch(() => ({ known: false, value: [] }));

// this one does not — three seconds, and the bug is invisible to a linter
.catch(() => []);
```

`looks-clean` flags the second handler: `[]` on failure is also what a healthy
read returns when there is genuinely nothing there. It reads a JavaScript,
TypeScript, Java or Dart project and compares each site with its neighbours,
not with a rulebook.

## Quick start

```
npx looks-clean scan .
```

Node 18 or newer. Nothing to clone, nothing to configure, no config file.

This page describes 0.6.0. npm still serves 0.5.1; until 0.6.0 is published, install the current code in your project with `npm install -D github:wojnarowicz-dev/looks-clean` and the command above will use it.

The example below is generic open-source-style code from this repository
(`test/fixtures/project`, shipped with the clone). One handler answers `[]` on
failure; another swallows the error and leaves no trace.

```
looks-clean — failure that is indistinguishable from an empty result
root=test/fixtures/project
read: 4 files, 50 functions, 15 error handlers, 19 external reads
rules: swallowed, default-on-error   layer: file   minpop: 3
settings: exclusions=0 (config: test/fixtures/golden.config.json)
findings: 5
per rule: swallowed=2  default-on-error=3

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

## [2] swallowed   api.js:42

     sb.rpc swallows the failure and leaves no trace

WHERE YOU DIFFER FROM YOUR OWN CODE
     3 of 4 handlers in this file api.js leave a trace. This one does not:
       api.js:13   sb.rpc — uses the error
       api.js:22   sb.rpc — uses the error
       api.js:31   sb.rpc — uses the error

WHY IT MATTERS
     Nothing is logged, nothing is rethrown, nothing on screen changes. After this
     handler has run, no reader of this program — human or machine — can tell that
     anything went wrong.

FIX
     Leave one trace: log it, rethrow it, or record it where the caller can see it.
     Not a defect? Write `// looks-clean: ok — reason` on that line, or above it.

... and 3 more findings (--top raises the limit)

summary: actionable=5  explained=0  notApplicable=0  unreachable=0
```

Reproduce it from a clone — `test/fixtures/` ships with the repository, not
with the package:

<!-- lc:clone-only reason="test/fixtures/ ships with the repository, not with the package" -->

    $ looks-clean scan test/fixtures/project --config test/fixtures/golden.config.json --rule default-on-error,swallowed --top 2

## GitHub Action

Copy this into `.github/workflows/looks-clean.yml`. The composite action writes
SARIF 2.1.0 for GitHub Code Scanning (Security tab). Exit `1` fails the job;
exit `2` means the scan could not look, and that is not a clean result.

```yaml
name: Silent Failure Audit
on: [pull_request]

permissions:
  contents: read
  security-events: write

jobs:
  looks-clean:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: wojnarowicz-dev/looks-clean@main
        with:
          path: src
          format: sarif
          sarif-file: looks-clean.sarif
          fail-on-findings: true
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: looks-clean.sarif
```

Alternatively, run the CLI with npx:

```yaml
name: looks-clean
on:
  push:
  pull_request:
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npx looks-clean scan .
```

```bash
npx looks-clean scan src --format sarif
```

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
test suite: [docs/reference.md](docs/reference.md) ·
[docs/reference.pl.md](docs/reference.pl.md).

Related MIT tools: [odd-one-out](https://github.com/wojnarowicz-dev/odd-one-out),
[said-vs-done](https://github.com/wojnarowicz-dev/said-vs-done),
[supadrift](https://github.com/wojnarowicz-dev/supadrift).

## Licence

MIT — Aleksander Wojnarowicz. See `LICENSE`.
