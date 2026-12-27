<div align="center">

# looks-clean

**Szuka miejsc, w których awaria wygląda dokładnie jak pusty wynik.**

[![CI](https://github.com/wojnarowicz-dev/looks-clean/actions/workflows/ci.yml/badge.svg)](https://github.com/wojnarowicz-dev/looks-clean/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/looks-clean.svg)](https://www.npmjs.com/package/looks-clean)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<sub>wtyczka Claude Code · serwer MCP · GitHub Action · Node 18+ · Linux i Windows</sub>

[Szybki start](#szybki-start) · [Dokumentacja](docs/reference.pl.md) · [Changelog](CHANGELOG.md) · [English](README.md)

![looks-clean łapie .catch(() => []) i połknięty błąd](https://raw.githubusercontent.com/wojnarowicz-dev/looks-clean/main/docs/demo.svg)

</div>

Obsługa, która nie jest pusta, nadal potrafi ukryć awarię. ESLint `no-empty`
milczy, bo blok nie jest pusty:

```js
// three neighbours in this file already answer with the outcome attached
.catch(() => ({ known: false, value: [] }));

// this one does not — three seconds, and the bug is invisible to a linter
.catch(() => []);
```

`looks-clean` oznacza drugą obsługę: `[]` przy porażce to także to, co zdrowy
odczyt zwraca, gdy naprawdę nic tam nie ma. Czyta projekt JavaScript,
TypeScript, Java albo Dart i porównuje każde miejsce z jego sąsiadami,
nie ze zbiorem reguł.

## Szybki start

```
npx looks-clean scan .
```

Node 18 albo nowszy. Nie trzeba klonować, nie trzeba niczego ustawiać, nie ma
pliku konfiguracyjnego.

Ta strona opisuje wersję 0.6.0. W npm jest jeszcze 0.5.1; do czasu publikacji 0.6.0 zainstaluj aktualny kod w swoim projekcie: `npm install -D github:wojnarowicz-dev/looks-clean`, a powyższe polecenie użyje właśnie jego.

Przykład poniżej to zwykły kod w stylu otwartego projektu z tego repozytorium
(`test/fixtures/project`, jedzie z klonem). Jedna obsługa przy awarii odpowiada
`[]`; druga połyka błąd i nie zostawia śladu.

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

Odtwórz to u siebie z klonu — `test/fixtures/` jedzie z repozytorium, nie
z paczką:

<!-- lc:clone-only reason="test/fixtures/ ships with the repository, not with the package" -->

    $ looks-clean scan test/fixtures/project --config test/fixtures/golden.config.json --rule default-on-error,swallowed --top 2

## GitHub Action

Wklej to do `.github/workflows/looks-clean.yml`. Kod `1` wywala zadanie;
kod `2` znaczy, że skan nie mógł zajrzeć, a to nie jest czysty wynik.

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

SARIF 2.1.0 do GitHub Code Scanning, przez composite action z tego
repozytorium:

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
      - uses: github/codeql-action/upload-sarif@v4
        if: always()
        with:
          sarif_file: looks-clean.sarif
          category: looks-clean
```

```bash
npx looks-clean scan src --format sarif
```

| kod | znaczenie |
|---|---|
| `0` | przebiegł i nic nowego nie jest do decyzji |
| `1` | NOWE zgłoszenia do decyzji — albo, z `--fail-on-state`, jakiekolwiek |
| `2` | NIC nie było do decyzji ORAZ czegoś nie dało się odczytać |

## MCP

`looks-clean` zawiera wbudowany serwer MCP stdio (`--mcp` albo `mcp`), który
udostępnia `looks_clean_scan` i `looks_clean_rules`:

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

## Dokumentacja

Reguły, warstwy sąsiadów, wyciszanie, pomiary trafności, kody wyjścia i zestaw
testów: [docs/reference.pl.md](docs/reference.pl.md) ·
[docs/reference.md](docs/reference.md).

Powiązane narzędzia MIT: [odd-one-out](https://github.com/wojnarowicz-dev/odd-one-out),
[said-vs-done](https://github.com/wojnarowicz-dev/said-vs-done),
[supadrift](https://github.com/wojnarowicz-dev/supadrift).

## Licencja

MIT — Aleksander Wojnarowicz. Patrz `LICENSE`.
