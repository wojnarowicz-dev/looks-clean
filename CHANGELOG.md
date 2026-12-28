# Changelog

All notable changes to this project are recorded here. The format follows the
notes that used to sit at the top of the README.

## Unreleased

* **Declaration files and type-only `import("...")` are not runtime reads.**
  `*.d.ts`, `*.d.mts`, and `*.d.cts` are skipped, including mixed-case names
  such as `foo.D.TS`. An `import("...")` node inside a TypeScript type is
  ignored, so `type X = typeof import("node:worker_threads")` is not reported
  as a dynamic import with no time limit. A minority runtime `fetch()` with
  no deadline is still reported.
* **`no-timeout` reports only a strict minority outlier.** A finding requires
  `odd > 0 && safe > 0 && odd < safe`. `peers=180, safe=1, odd=179` and a
  50/50 tie produce no findings. `peers=10, safe=9, odd=1` still reports the
  one unguarded read.
* **A missing runtime dependency or an internal scanner error exits 2.**
  The missing-package line is ASCII:
  `looks-clean: missing dependency "web-tree-sitter". Run "npm ci" first.`
  The process sets `exitCode = 2` rather than calling `process.exit(2)`.
  Last-chance `uncaughtException` and `unhandledRejection` handlers then
  terminate with `process.exit(2)`, so later code cannot replace that code
  with 0. A failed `mcp` start stops after the refusal and does not fall
  through to the command dispatcher. `--format json` and `--format sarif`
  leave stdout empty on that exit. The stack prints only with `DEBUG=1` or
  `--debug`.
* **Cleanup catches are recognised only narrowly; excuse comments are not.**
  A catch that only calls `close`, `abort`, `destroy`, or `unlink` is left
  alone. A Node compatibility shim is left alone only when the function is
  `existsSync`, `exports.existsSync`, or `module.exports.existsSync`, and
  the guarded call is `accessSync`, `statSync`, or `lstatSync`.
  `catch { /* intentional ... */ }` and a bare `catch {}` around
  `JSON.parse` or `readFile` are still reported. Swallowed findings with no
  neighbours (`alone=true`, peers 0/0) are printed under a separate
  observations heading and ranked below peer-contrast findings.
* **Paths and source text are normalised for Windows.** Relative paths use
  `/` and no leading `./`. Exclusion matching uses the path relative to the
  scan root, so an ancestor named `Test` or `Build` does not hide the
  project. Declaration files and non-product/test rules stay
  case-insensitive. Symlinks are skipped. A UTF-8 BOM is stripped, `\r\n`
  is accepted, and collected files are sorted.
* **Marketplace and Claude Code plugin listing metadata.**
  `action.yml` uses the unique name `looks-clean`, a description under 125
  characters, and Feather branding `check-circle` / `green`. The composite
  runtime stays `composite`. `.pre-commit-hooks.yaml` lets pre-commit run
  `looks-clean scan . --fail-on-state`. The Claude Code plugin description is
  the directory listing line, and `package.json` keywords cover the CLI,
  GitHub Action, and plugin. The English README opens with the one-sentence
  promise, one zero-config command, a real scan dump, and
  `uses: wojnarowicz-dev/looks-clean@v0`.
* **Optional `looks-clean init` writes a pinned GitHub Actions workflow.**
  `--dry-run` prints `.github/workflows/looks-clean.yml` and writes nothing.
  An existing file is kept unless `--force` is given. The command never runs
  on install. Claude Code: `/looks-clean-init` previews the workflow with the
  bundled CLI and writes the file only after the user confirms.
* **Claude Code can install this repository as a plugin.**
  `.claude-plugin/plugin.json` names the plugin. `commands/looks-clean.md` and
  `skills/looks-clean/SKILL.md` tell Claude Code to run the bundled CLI with
  `node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs"`, read the findings and the
  exit code, and fix real issues without silencing checks. Install with
  `/plugin install wojnarowicz-dev/looks-clean` on Claude Code v2.1.337 or later.
* **The GitHub Action counts findings from JSON or GitHub output when SARIF is empty or truncated.**
  A partial report no longer publishes `findings-count` as `0`, and the job
  summary uses the same fallback. An empty `sarif-file` still writes a temporary
  SARIF report, and that temporary file is removed when the step ends. A
  user-named `sarif-file` is kept. `format: json` prints JSON only: annotations
  and the human summary stay off stdout, while the job summary is still written.
  `sarif-ready` is true only when that named file parses as SARIF with a
  `runs[0].results` array, so `upload-sarif: true` does not try to upload an
  empty or truncated report. The default `format: sarif` and `format: text`
  have no JSON or GitHub stdout to fall back to, so an unreadable SARIF
  triggers a second `--format json` scan into a temporary file. That file
  fills `findings-count` and the job summary, stays off stdout, and is
  removed with the other Action temp files. `sarif-ready` stays false.
  The same rescan runs when a failed SARIF write exits 2 after findings
  were already collected.
* **SARIF `helpUri` values point at per-rule anchors in the reference.**
  `docs/reference.md` carries `rule-swallowed`, `rule-default-on-error`,
  `rule-no-timeout`, and `rule-same-answer`.
* **Workflow Actions are pinned to commit SHAs.** Checkout, setup-node, and
  upload-sarif no longer float on a major tag.
* **`no-timeout` skips `test-suite` and `*-test-suite(s)` directories.** A
  missing deadline in those suites is the case under measurement, the same way
  `test/` and `conformance/` already were.
* **An `if (error)` branch that returns, redirects, throws, or responds is a
  handled failure.** `redirect('/error')`, `return Response.json(..., { status: 500 })`,
  `res.status(500).json(...)`, and `return null` are no longer reported as
  swallowed. An `if (!error)` or `if (ready && !error)` success branch that
  drops the error is still reported. The same success path written as
  `if (!(error))`, `if (!(error != null))`, or `if (ready && (error == null))`
  is still reported. `if (!error?.ok)` and `if (!error['ok'])` remain failure
  tests. `if (error == nullable)` is not treated as `error == null`.
  `if (!(error == nullable))` is not treated as `!error`.
  `if (error == null as any)` is still a success path.
  `res?.json(...)`, `res!.json(...)`, and
  `res.status(Number(code)).json(...)` count as a response. A nested callback,
  `metrics.send`, or `cache.json` does not count as handling the failure.
  Commented ignore catches, empty cleanup catches, and `.catch(() => {})` stay
  findings.
* **The GitHub Action prints a job summary and pull-request annotations.**
  Raw SARIF is no longer dumped to the workflow log. `--format github` emits
  workflow commands, `--quiet` / `-q` suppresses the text banner, and SARIF
  rules now carry `helpUri`, `help`, and security properties.
* **`no-timeout` does not report test, conformance, or benchmark files.** A
  missing deadline in those files is usually the case under measurement, not a
  production neighbour that forgot the convention. The same unguarded `fetch`
  in production source is still reported.
* **`swallowed` recognises three more ways a handler uses the failure.** An
  error passed on as a shorthand property (`{ error }`), an `if (error)` branch
  that uses the error, and a Dart handler that calls `showSnackBar` are no
  longer reported as swallowed. An `if (error)` branch that ignores the error
  is still reported.
* **A declaration, a Dart named-argument label, and an unrelated variable
  spelled `error` are not reads of the failure.** `if (error) { const error = 'x'; }`
  and `if (error != null) { show(error: 'oops'); }` are still reported.
  `if (result.error) { return Response.json(result.error); }` is a use of the
  failure; `if (result.error) { const x = error; }` is not. Pattern bindings
  such as `const [error] = xs` and `const { code: error } = other`, and a Java
  lambda parameter named `error`, are declarations too. A Dart initializer
  such as `final x = 1, saved = error` is a read. The read that introduced
  `result` is matched as a whole name, so a later `results` does not take
  the handler.

## 0.6.0 — 2026-12-20

**The landing page is shorter. The tool is the same.** If you run this in CI,
the rules, the output and the exit codes are the same as 0.5.1.

* **The README is a Ruff/Biome-style landing page.** `README.md` and
  `README.pl.md` open with the `.catch(() => [])` example, one
  `npx looks-clean scan .` command, the GitHub Action, and the MCP snippet.
  The long reference — rules, layers, precision, exit codes, and the test
  suite — moved to `docs/reference.md` and `docs/reference.pl.md`. Nothing
  from the previous pages was dropped.
* **A dark-terminal demo sits under Quick Start.** `docs/demo.svg` is a
  self-contained window (`#0d1117` / `#161b22`) of a real scan that reports a
  handler answering `[]` on failure and a swallowed error. The README image
  points at the raw file on `main` so the same picture renders on npm.
* **The Action example pins `@v0.6.0`.** The composite-action snippet no
  longer tracks `@main`.

### 0.6.0 (polski)

**Strona startowa jest krótsza. Narzędzie jest to samo.** Jeśli uruchamiasz
to w CI, reguły, wyjście i kody wyjścia są te same co w 0.5.1.

* **README jest stroną startową w stylu Ruff/Biome.** `README.md` i
  `README.pl.md` otwierają się przykładem `.catch(() => [])`, jednym
  poleceniem `npx looks-clean scan .`, akcją GitHub i snippetem MCP. Długa
  dokumentacja — reguły, warstwy, trafność, kody wyjścia i zestaw testów —
  przeszła do `docs/reference.md` i `docs/reference.pl.md`. Nic z poprzednich
  stron nie wypadło.
* **Pod szybkim startem jest ciemny terminal.** `docs/demo.svg` to
  samodzielne okno (`#0d1117` / `#161b22`) z prawdziwego skanu, który zgłasza
  obsługę odpowiadającą `[]` przy awarii i połknięty błąd. Obraz w README
  wskazuje surowy plik na `main`, żeby ten sam rysunek był widoczny na npm.
* **Przykład akcji jest przypięty do `@v0.6.0`.** Snippet composite action
  nie śledzi już `@main`.

## 0.5.1

**Nothing about the tool. Three gates that could not go red now can.** If you
run this in CI, nothing changes: the rules, the output and the exit codes are
the same as 0.5.0.

* **The README gate was standing in the wrong place.** Every command on this
  page is executed from the CLONE, where `test/fixtures/` exists. The reader
  who installs from npm has no such directory, so an example pointing into
  `test/` passed here for ever and failed for everyone else, and there was no
  input at which that layer would have said otherwise. It now asks whether the
  PATH an example names is one the package actually ships. A reader's own path
  — `./src/main/java` — is not this package's path, and the difference is one
  question: does it exist in this repository?
* **The `npx` line on this page had never been run.** It is now, and the first
  version of that check quietly dropped the `.` from `scan .`, ran the bare
  command, got exit 2 and called it acceptable. The accepted set no longer
  includes 2.
* **A new layer reads every sentence about what this tool reads and compares
  it with the code.** The help once carried a command header promising a
  narrower set of languages than the line directly under it, and two gates
  stood green over the contradiction because neither put them side by side.
  `src/languages.mjs` is the fact; a sentence naming languages is a claim
  about it, and a claim narrower than the fact is what is wrong.

### 0.5.1 (polski)

**Nic w samym narzędziu. Trzy bramki, które nie mogły zaświecić na czerwono,
teraz mogą.** Jeśli uruchamiasz to w CI, nic się nie zmienia: reguły, wyjście
i kody wyjścia są te same co w 0.5.0.

* **Bramka README stała w złym miejscu.** Każde polecenie z tej strony jest
  wykonywane w KLONIE, gdzie `test/fixtures/` istnieje. Czytelnik, który
  instaluje paczkę z npm, tego katalogu nie ma — więc przykład wskazujący do
  `test/` przechodził tu zawsze i padał u wszystkich innych, i nie było
  wejścia, przy którym ta warstwa powiedziałaby co innego. Teraz pyta, czy
  ŚCIEŻKA z przykładu jedzie w paczce. Ścieżka czytelnika — `./src/main/java` —
  to nie ścieżka tego pakietu, a odróżnia je jedno pytanie: czy istnieje
  w tym repozytorium?
* **Wiersz z `npx` na tej stronie nigdy nie był uruchamiany.** Teraz jest,
  a pierwsza wersja tego sprawdzenia po cichu gubiła `.` z `scan .`,
  uruchamiała samo polecenie, dostawała kod 2 i uznawała go za dopuszczalny.
  Kod 2 nie jest już na liście dopuszczalnych.
* **Nowa warstwa czyta każde zdanie o tym, co to narzędzie czyta, i zestawia
  je z kodem.** Pomoc niosła kiedyś nagłówek polecenia obiecujący węższy zbiór
  języków niż wiersz bezpośrednio pod nim, a dwie bramki stały zielone nad tą
  sprzecznością, bo żadna nie zestawiała ich ze sobą. `src/languages.mjs` jest
  faktem; zdanie wymieniające języki jest twierdzeniem o nim, a twierdzenie
  węższe niż fakt jest tym, co jest błędne.

## 0.5.0

**If you run this in CI, read this line: the exit codes moved.** `2` now means
*nothing was actionable AND something could not be read* — an empty directory, a
file that will not parse, a path it cannot open. It used to exit `0` there, so a
build pointed at a path holding no source this tool can read was being told the
code was fine. If your job treats any non-zero code as failure, nothing changes
for you. If it distinguishes them, `2` is now reachable on a run that previously
returned `0`. The full rule is under [Exit codes](docs/reference.md#exit-codes).

Everything else:

* Every run now carries a `summary` field — `actionable`, `explained`,
  `notApplicable`, `unreachable` — in the JSON and on screen, at every exit code.
* `--fail-on-state` for anyone who wants `1` whenever anything is actionable,
  rather than only when it is new.
* The list shows one entry per place. A line breaking two rules was printed
  twice, once near the top and once further down; it is now one entry naming
  both.
* Dart: a `return` inside a `catch` is finally on the failure path, so rule 4
  works there at all. It had reported nothing on every Dart project ever
  measured.
* `looks-clean diff` answers with a sentence instead of a stack trace when a
  snapshot carries a timestamp it cannot read.
* A new test layer runs the tool **from the package** rather than from the
  clone.

### 0.5.0 (polski)

**Jeśli uruchamiasz to w CI, przeczytaj ten wiersz: kody wyjścia się zmieniły.**
`2` znaczy teraz *nic nie było do decyzji, a czegoś nie dało się odczytać* —
pusty katalog, plik nie do sparsowania, ścieżka nie do otwarcia. Wcześniej
wychodziło tam `0`, więc budowanie wycelowane w katalog bez kodu, który to
narzędzie umie czytać, dostawało informację, że kod jest w porządku. Jeśli Twoje
zadanie traktuje każdy niezerowy kod jako porażkę, nic się dla Ciebie nie
zmienia. Jeśli je rozróżnia, `2` jest teraz osiągalne tam, gdzie wcześniej
zwracało `0`. Pełna reguła w [Kodach wyjścia](docs/reference.pl.md#kody-wyjścia).

Reszta:

* Każdy przebieg niesie pole `summary` — `actionable`, `explained`,
  `notApplicable`, `unreachable` — w JSON-ie i na ekranie, przy każdym kodzie.
* `--fail-on-state` dla tych, którzy chcą `1` zawsze, gdy cokolwiek jest do
  decyzji, a nie tylko gdy nowe.
* Lista pokazuje jedną pozycję na miejsce. Wiersz łamiący dwie reguły był
  wypisywany dwa razy, raz u góry i raz niżej; teraz to jedna pozycja nazywająca
  obie.
* Dart: `return` z `catch` jest wreszcie na ścieżce porażki, więc reguła 4 w
  ogóle tam działa. Na każdym mierzonym projekcie dartowym zgłaszała zero.
* `looks-clean diff` odpowiada zdaniem zamiast śladem stosu, gdy migawka ma
  znacznik czasu, którego nie da się odczytać.
* Nowa warstwa testowa uruchamia narzędzie **z paczki**, a nie z klonu.

## Earlier releases

0.4.0 added Dart measurement on two public Flutter projects. 0.3.0 added Dart.
0.2.1 corrected Java rule 4. 0.2.0 added Java. 0.1.0 was the first public
release. Those notes lived in git history rather than on the README.
