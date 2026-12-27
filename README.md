<div align="center">

# looks-clean

**Finds the places where a failure looks exactly like an empty result.**

[![CI](https://github.com/wojnarowicz-dev/looks-clean/actions/workflows/ci.yml/badge.svg)](https://github.com/wojnarowicz-dev/looks-clean/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/looks-clean.svg)](https://www.npmjs.com/package/looks-clean)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<sub>Claude Code plugin · MCP server · GitHub Action · Node 18+ · Linux and Windows</sub>

[Quick start](#quick-start) · [GitHub Action](#github-action) · [Reference](docs/reference.md) · [Changelog](CHANGELOG.md)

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

No telemetry — runs locally and offline.

`examples/project` ships with the clone, not with the npm package. Scanning
`test/fixtures/project` directly exits `2` because test directories are
excluded by default.

```bash
git clone https://github.com/wojnarowicz-dev/looks-clean.git
cd looks-clean
npx looks-clean scan examples/project
```

## GitHub Action

Copy this into `.github/workflows/looks-clean.yml`. The composite action writes
a job summary, annotates the pull request diff, and records SARIF 2.1.0.
Exit `1` fails the job; exit `2` means the scan could not look, and that is
not a clean result.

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
      - uses: wojnarowicz-dev/looks-clean@main
```

<details>
<summary>Upload SARIF to GitHub Code Scanning</summary>

```yaml
name: Silent Failure Audit
on: [pull_request]

permissions: {}

jobs:
  looks-clean:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
      security-events: write
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          persist-credentials: false
      - uses: wojnarowicz-dev/looks-clean@main
        with:
          upload-sarif: true
```

</details>

<details>
<summary>Alternative: run the CLI with npx</summary>

```yaml
name: looks-clean
on:
  push:
  pull_request:

permissions: {}

jobs:
  scan:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6.1.0
        with:
          persist-credentials: false
      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0
        with:
          node-version: 22
      - run: npx looks-clean scan .
```

</details>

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
test suite: [docs/reference.md](docs/reference.md).

Related MIT tools: [odd-one-out](https://github.com/wojnarowicz-dev/odd-one-out),
[said-vs-done](https://github.com/wojnarowicz-dev/said-vs-done),
[supadrift](https://github.com/wojnarowicz-dev/supadrift).

## Licence

MIT — Aleksander Wojnarowicz. See `LICENSE`.
