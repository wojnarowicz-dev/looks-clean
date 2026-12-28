// looks-clean — the scan: read the tree, run the four rules, report.
//
// THE HEADER IS NOT DECORATION. Every number in it exists so that a run with no
// findings can be told apart from a run that found nothing to look at:
// files read, functions, handlers, reads, how many sites were passed over for
// want of neighbours, and how many files failed to parse. A tool whose empty
// answer looks identical to its clean answer would be the exact defect it
// reports, shipped.
//
// The rules are run in a fixed order and their findings are sorted before the
// snapshot is built, so two runs over the same tree produce byte-identical
// output. That is what makes the golden tests worth anything.
import fs from 'node:fs';
import path from 'node:path';
import { buildSarif, SARIF_RULES } from './sarif.mjs';
import { formatGithubOutput, formatGithubError } from './github.mjs';
import { t } from './lang.mjs';
import { makeFlag, hasFlag, valueOf, firstPositional } from './args.mjs';
import { reportNonUtf8, reportUnreadable, unreadableFiles } from './input.mjs';
import { collectFiles, readProject, notReadSummary } from './collect.mjs';
import { noSourcesIn, noPopulation } from './population.mjs';
import { prepare, diffHeader, resultExit, writeSnapshot, SNAPSHOT_VERSION } from './snapshot.mjs';
import { exitCodeFor } from './summary.mjs';
import { score } from './rank.mjs';
import { loadConfig } from './config.mjs';
import { extensionsShort } from './languages.mjs';
import { errorCode, errorMessage, errorWithCode } from './errors.mjs';
import { installFatalHandlers, stopAfterFatal } from './fatal.mjs';

import { RULES, RULE_IDS } from './rules/index.mjs';

installFatalHandlers();

/** @typedef {import('./types.mjs').Finding} Finding */
/** @typedef {import('./types.mjs').ScanResult} ScanResult */
/** @typedef {import('./types.mjs').SkippedSite} SkippedSite */
/** @typedef {import('./types.mjs').FileBuckets} FileBuckets */

const argv = process.argv.slice(2);
const ROOT = firstPositional(argv);
const flag = makeFlag(argv);
const TOP = Math.max(1, Number(flag('top', 15)) || 15);
const MINPOP = Math.max(2, Number(flag('minpop', 3)) || 3);
const VERBOSE = hasFlag(argv, 'verbose');
const QUIET = hasFlag(argv, 'quiet');
const FAIL_ON_STATE = hasFlag(argv, 'fail-on-state');
const FORMAT = String(valueOf(argv, 'format', 'text') ?? 'text').toLowerCase();
const SARIF_RAW = valueOf(argv, 'sarif');
const SARIF_FILE = typeof SARIF_RAW === 'string' ? SARIF_RAW : null;
if (hasFlag(argv, 'sarif') && !SARIF_FILE) {
  console.error(t('sarifNeedsPath'));
  process.exit(2);
}
if (FORMAT !== 'text' && FORMAT !== 'json' && FORMAT !== 'sarif' && FORMAT !== 'github') {
  console.error(t('unknownFormat', FORMAT));
  process.exit(2);
}

/**
 * @param {string | undefined} file
 * @returns {string}
 */
function workspacePath(file) {
  const name = file || '';
  const abs = path.isAbsolute(name)
    ? name
    : path.resolve(ROOT || process.cwd(), name);
  const rel = path.relative(process.cwd(), abs);
  return (rel || name).split(path.sep).join('/');
}

/**
 * @param {Finding[] | undefined} findings
 */
function findingsToAnnotations(findings) {
  return (findings || []).map((f) => {
    const meta = SARIF_RULES[/** @type {keyof typeof SARIF_RULES} */ (f.rule)];
    return {
      rule: f.rule,
      ruleId: meta ? meta.id : 'looks-clean/' + f.rule,
      file: workspacePath(f.file),
      line: f.line,
      level: meta ? meta.level : 'warning',
      message: f.label || (meta && meta.short) || f.rule,
    };
  });
}

/**
 * @param {unknown} doc
 * @returns {boolean}
 */
function writeSarifFile(doc) {
  if (!SARIF_FILE || !doc) return true;
  const target = path.resolve(SARIF_FILE);
  try {
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
      throw errorWithCode('cannot write over a directory', 'EISDIR');
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(doc, null, 2) + '\n', 'utf8');
    return true;
  } catch (err) {
    console.error(t('sarifWriteFailed', SARIF_FILE, errorCode(err) || errorMessage(err)));
    if (errorCode(err) === 'EISDIR') console.error(t('sarifWriteHintDir'));
    // Same rule as writeSnapshot: after the parser is loaded, process.exit can
    // abort on Windows and replace a clean 2 with a crash code.
    process.exitCode = 2;
    return false;
  }
}

/**
 * @param {Finding[]} findings
 * @param {number} exitCode
 * @param {string | null | undefined} notification
 */
function buildScanSarif(findings, exitCode, notification) {
  return buildSarif(findings, {
    root: ROOT,
    baseDir: process.cwd(),
    executionSuccessful: exitCode !== 2,
    exitCode,
    notification: notification || undefined,
  });
}

/**
 * @param {ScanResult} snap
 * @param {number} exitCode
 * @param {string | null | undefined} notification
 * @returns {boolean}
 */
function emitStructured(snap, exitCode, notification) {
  // prepare() may already have set 2 after a failed --json write. The SARIF
  // invocation has to carry the same status the process will return.
  if (process.exitCode === 2) {
    exitCode = 2;
    notification = notification || t('sarifOutputWriteFailed');
  }
  const findings = snap.findings || [];
  const sarifDoc = (FORMAT === 'sarif' || SARIF_FILE)
    ? buildScanSarif(findings, exitCode, notification)
    : null;
  const wrote = writeSarifFile(sarifDoc);
  // writeSarifFile sets process.exitCode to 2 after a failed write. The local
  // exit code has to follow, or --format github skips the ::error:: annotation.
  if (!wrote || process.exitCode === 2) {
    exitCode = 2;
    notification = notification || t('sarifOutputWriteFailed');
  }
  if (FORMAT === 'sarif') {
    if (wrote && sarifDoc) process.stdout.write(JSON.stringify(sarifDoc, null, 2) + '\n');
    resultExit(exitCode);
    return true;
  }
  if (FORMAT === 'json') {
    process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
    resultExit(exitCode);
    return true;
  }
  if (FORMAT === 'github') {
    process.stdout.write(formatGithubOutput(findingsToAnnotations(findings)));
    if (exitCode === 2)
      process.stdout.write(formatGithubError(notification || t('summaryUnreachableFatal').trim()));
    resultExit(exitCode);
    return true;
  }
  return false;
}

const LAYER = String(flag('layer', 'file') ?? 'file');
if (LAYER !== 'file' && LAYER !== 'dir' && LAYER !== 'root') {
  console.error(t('unknownLayer', LAYER));
  process.exit(2);
}

const only = valueOf(argv, 'rule');
let selected = RULES;
if (only) {
  const wanted = String(only).split(',').map(s => s.trim());
  const bad = wanted.filter(w => !RULE_IDS.includes(/** @type {typeof RULE_IDS[number]} */ (w)));
  if (bad.length) {
    console.error(t('unknownRule', bad.join(', '), RULE_IDS.join(', ')));
    process.exit(2);
  }
  selected = RULES.filter(r => wanted.includes(r.id));
}

const cfg = loadConfig(argv, ROOT);

// ------------------------------------------------------------------ read
const files = collectFiles(/** @type {string} */ (ROOT), cfg);
{
  const missing = noSourcesIn(files.script.length + files.html.length, extensionsShort(), ROOT);
  if (missing) {
    // NOTHING READ IS NOT A CLEAN RESULT. This branch said exactly that, in
    // three careful sentences, and then exited 0 — so every build calling this
    // tool on a path that holds no source it can parse was told the code was
    // fine. The sentence was right and the number contradicted it, and the
    // number is the half a build reads.
    //
    // The record is written too, when one was asked for. A machine that gets
    // no file cannot tell "the tool did not run" from "the tool found
    // nothing", which is the same mistake one layer further out.
    const summary = { actionable: 0, explained: 0, notApplicable: 0, unreachable: 1 };
    if (FORMAT === 'text') {
      if (!QUIET) {
        console.log(t('scanTitle'));
        console.log(t('root') + ROOT);
        console.log('');
        console.log(missing);
        console.log('');
      }
      console.log(t('summaryLine', 0, 0, 0, 1));
      if (!QUIET) console.log(t('summaryUnreachableFatal'));
    }

    const emptySnap = {
      mutedCount: 0,
      mutedByCommentCount: 0,
      summary,
      version: SNAPSHOT_VERSION,
      tool: 'looks-clean',
      detector: 'scan',
      root: ROOT,
      args: [],
      createdAt: new Date().toISOString(),
      counts: {
        files: 0, htmlBlocks: 0, functions: 0, handlers: 0, reads: 0,
        findings: 0, passedOver: 0, noConvention: 0, parseErrors: 0,
        generated: 0, unreadable: 0, notReadBehindExclusions: 0,
      },
      findings: [],
    };
    const out = valueOf(argv, 'json');
    if (typeof out === 'string') writeSnapshot(out, emptySnap);
    emitStructured(emptySnap, 2, t('summaryUnreachableFatal').trim());
    process.exit(2);
  }
}

/** @type {Awaited<ReturnType<typeof readProject>>} */
let ir;
try {
  ir = await readProject(files, /** @type {string} */ (ROOT), { includeGenerated: hasFlag(argv, 'include-generated') });
} catch (err) {
  stopAfterFatal(err);
}

// ------------------------------------------------------------------ rules
const ctx = { minpop: MINPOP, layerMode: LAYER, root: ROOT };
/** @type {Finding[]} */
const findings = [];
/** @type {SkippedSite[]} */
const skipped = [];
/** @type {Map<string, number>} */
const perRule = new Map();

for (const rule of selected) {
  const r = rule.run(ir, ctx);
  perRule.set(rule.id, r.findings.length);
  findings.push(...r.findings);
  skipped.push(...r.skipped);
}

// STRENGTH OF EVIDENCE FIRST, AND STILL REPRODUCIBLE.
//
// The first draft sorted by file, on the grounds that a golden test needs a
// fixed order. It does — but `score` is a pure function of `meta`, so sorting
// by it is just as fixed, and the ties are broken by file, line and rule.
//
// The order matters more than it looks. On the first real project this was run
// against, rule 1 produced 78 of 112 findings — every swallowed
// `localStorage.getItem` in a 600 KB translation file — and file order put all
// of them above the four measured deviations that were the point. A report
// whose first screen is its weakest rule teaches the reader to close it.
const ruleOrder = new Map(RULE_IDS.map((id, i) => [id, i]));
findings.sort((a, b) =>
  score(b.meta, b.rule) - score(a.meta, a.rule) ||
  a.file.localeCompare(b.file) ||
  (a.line || 0) - (b.line || 0) ||
  (ruleOrder.get(a.rule) ?? 0) - (ruleOrder.get(b.rule) ?? 0) ||
  a.anchor.localeCompare(b.anchor));
skipped.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));

// ------------------------------------------------------------------ snapshot
const w = prepare(argv, {
  detector: 'scan',
  root: ROOT,
  args: argv.slice(1),
  cfg,
  counts: {
    files: ir.filesRead,
    htmlBlocks: ir.htmlBlocks,
    functions: ir.functions.length,
    handlers: ir.handlers.length,
    reads: ir.reads.length,
    findings: findings.length,
    passedOver: skipped.length,
    noConvention: skipped.filter(s => s.cause === 'no-convention').length,
    parseErrors: ir.parseErrors.length,
    generated: ir.generated.length,
    unreadable: unreadableFiles().length,
    notReadBehindExclusions: (notReadSummary(files) || { behind: 0 }).behind,
  },
  findings,
});

// ------------------------------------------------------------------ sarif / structured formats
{
  const summary = w.snap.summary;
  if (!summary) throw new Error('scan summary missing');
  const exitCode = exitCodeFor(summary, {
    newActionable: w.newCount,
    failOnState: FAIL_ON_STATE,
  });
  const notification = exitCode === 2 ? t('summaryUnreachableFatal').trim() : null;
  emitStructured(w.snap, exitCode, notification);
}

// ------------------------------------------------------------------ report
if (FORMAT === 'text' && QUIET) {
  for (const f of w.toShow)
    console.log(f.file + ':' + f.line + '  ' + f.rule + '  ' + f.label);
  const quietSummary = w.snap.summary;
  if (!quietSummary) throw new Error('scan summary missing');
  console.log(t('summaryLine', quietSummary.actionable, quietSummary.explained,
    quietSummary.notApplicable, quietSummary.unreachable));
  resultExit(exitCodeFor(quietSummary, {
    newActionable: w.newCount,
    failOnState: FAIL_ON_STATE,
  }));
  reportUnreadable(ir.rel);
  reportNonUtf8(ir.rel);
} else if (FORMAT === 'text') {
console.log(t('scanTitle'));
console.log(t('root') + ROOT);
console.log(t('scanStats', ir.filesRead, ir.functions.length, ir.handlers.length, ir.reads.length));
console.log(t('scanRules', selected.map(r => r.id).join(', '), LAYER, MINPOP));
// WHAT WAS NOT READ, ON EVERY RUN THAT EXCLUDED ANYTHING.
//
// Printed unconditionally rather than above some threshold, because a
// threshold would be a number from thin air and this line is one line. The
// louder sentence below has no threshold either: it fires when more source was
// excluded than read, which is a comparison between two measured quantities and
// not an opinion about either.
{
  const nr = notReadSummary(files, ir.rel);
  if (nr) {
    console.log(t('notRead', nr.behind, nr.dirs, nr.capped ? t('notReadAtLeast') : '', nr.files));
    if (nr.worst.length) console.log(t('notReadWorst', nr.worst.join(', ')));
    if (nr.behind > ir.filesRead) console.log(t('notReadLouder'));
  }
}
console.log(t('settings') + cfg.describe());
console.log(t('scanFindings', w.snap.findings.length, w.diff && !w.showAll ? t('onlyNewShown') : ''));
console.log(t('scanPerRule', RULE_IDS.filter(id => perRule.has(id))
  .map(id => id + '=' + perRule.get(id)).join('  ')));
// TWO DIFFERENT SILENCES, COUNTED SEPARATELY.
//
//   too-few-peers  — the group never reached minpop, so no comparison was made
//   no-convention  — the group was big enough and every member does it this way
//
// The first draft ran them together and derived "did anything speak" from the
// wording of the skip reason. It got it backwards: a lone `fetch` skipped for
// "only 1 peer, 9 needed" was counted as a comparison that happened, so a run
// that compared nothing at all printed `findings: 0` and stopped — this tool's
// own defect, in this tool. The resilience suite caught it; the fix is that the
// rules now say WHY they went quiet instead of the reader guessing from prose.
const tooFew = skipped.filter(s => s.cause === 'too-few-peers');
const noConvention = skipped.filter(s => s.cause === 'no-convention');
const notMinority = skipped.filter(s => s.cause === 'not-minority');
if (tooFew.length) console.log(t('scanSkipped', tooFew.length));
if (noConvention.length) console.log(t('scanNoConvention', noConvention.length));
if (notMinority.length) console.log(t('scanNotMinority', notMinority.length));
diffHeader(w);

// The population check comes AFTER the header, so the numbers that explain it
// are already on screen when the sentence appears.
{
  const none = noPopulation(ir.handlers.length + ir.reads.length + ir.functions.length,
    findings.length + noConvention.length + notMinority.length, MINPOP);
  if (none) { console.log(''); console.log(none); }
}
console.log('');

// ONE PLACE, ONE ENTRY. A line in the code can break two rules — a handler
// that swallows the failure AND answers with a value that already means "no
// data" is one decision to make, not two — and the reader was being sent to
// the same line twice, once near the top of the list and once further down.
//
// THE KEY IS FILE AND LINE, NOT THE UNIT. Merging by unit — the enclosing
// function — was tried first and hid something: two findings four lines apart
// became one entry, and the reader was told "also breaks: swallowed" without
// being told WHERE. That is a place quietly lost, which is this tool's own
// subject. A place is a line.
//
// THE MERGE IS IN THE LIST AND NOWHERE ELSE. Both findings are true, both stay
// in the record, and every count on the page above is untouched: the snapshot,
// the diff, the exit code and the findings count all still count findings.
// What changes is how many places the reader is asked to go and look at.
//
// The first to arrive wins, because toShow is already in the order the reader
// should read. The rules it absorbs are named beside it rather than dropped —
// losing them would silently remove a true statement about the line.
/** @type {Array<Finding & { alsoBreaks: string[] }>} */
const entries = [];
/** @type {Map<string, Finding & { alsoBreaks: string[] }>} */
const bySite = new Map();
for (const f of w.toShow) {
  const key = f.file + ':' + f.line;
  const first = bySite.get(key);
  if (!first) { const e = { ...f, alsoBreaks: [] }; bySite.set(key, e); entries.push(e); continue; }
  if (!first.alsoBreaks.includes(f.rule)) first.alsoBreaks.push(f.rule);
}

// Peer-contrast findings first, then alone=true observations. The two used to
// share one numbered list, so a catch with peers 0/0 sat next to a measured
// deviation and read as the same kind of claim.
const isAlone = (/** @type {Finding} */ f) =>
  f.rule === 'swallowed' && Boolean(f.detail && f.detail.alone);
const measured = entries.filter(f => !isAlone(f));
const alone = entries.filter(isAlone);
const shown = [...measured, ...alone].slice(0, TOP);
let printedAloneHead = false;
for (const [i, f] of shown.entries()) {
  if (isAlone(f) && !printedAloneHead) {
    console.log(t('scanAloneHead', alone.length));
    console.log('');
    printedAloneHead = true;
  }
  print(f, i + 1);
}

if (entries.length > TOP) console.log(t('moreFindings', entries.length - TOP));

if (VERBOSE && skipped.length) {
  console.log('');
  console.log(t('scanSkippedList'));
  for (const s of skipped)
    console.log('   ' + s.file + ':' + s.line + '   [' + s.rule + ']  ' + s.label + '   — ' + s.reason);
}

if (ir.generated.length) {
  console.log('');
  console.log(t('generatedSkipped', ir.generated.length,
    ir.generated.slice(0, 3).map(g => g.file + ' (' + g.why + ')').join(', ') +
    (ir.generated.length > 3 ? ', ...' : '')));
}
if (ir.parseErrors.length) {
  console.log('');
  console.log(t('parseErrors', ir.parseErrors.length,
    ir.parseErrors.slice(0, 5).join(', ') + (ir.parseErrors.length > 5 ? ', ...' : '')));
}
for (const u of files.unreadableDirs || [])
  console.log(t('inputUnreadable', ir.rel(u.dir), u.code));

// FOUR STATES, ONE LINE, BECAUSE A BUILD READS ONE NUMBER. The terminal can
// tell "three findings" from "nothing to read"; a CI job gets an exit code,
// and without this the two arrive identical.
console.log('');
const humanSummary = w.snap.summary;
if (!humanSummary) throw new Error('scan summary missing');
console.log(t('summaryLine', humanSummary.actionable, humanSummary.explained,
  humanSummary.notApplicable, humanSummary.unreachable));
// THE COUNT IS ALWAYS IN THE LINE ABOVE, at every exit code. This sentence
// only says what the count MEANS for the code being returned, and it has to
// tell the two apart: a run that answered nothing while something was
// unreadable is undermined, and a run that answered is not.
if (humanSummary.unreachable > 0) {
  console.log(humanSummary.actionable === 0
    ? t('summaryUnreachableFatal')
    : t('summaryUnreachablePartial', humanSummary.unreachable));
}

resultExit(exitCodeFor(humanSummary, {
  newActionable: w.newCount,
  failOnState: FAIL_ON_STATE,
}));
reportUnreadable(ir.rel);
reportNonUtf8(ir.rel);
}

// ------------------------------------------------------------------ printing
/**
 * @param {Finding & { alsoBreaks?: string[] }} f
 * @param {number} n
 */
function print(f, n) {
  const d = f.detail || {};
  const meta = f.meta;
  console.log('## [' + n + '] ' + f.rule + '   ' + f.file + ':' + f.line);
  console.log('');
  console.log('     ' + f.label);
  if (f.alsoBreaks && f.alsoBreaks.length) console.log(t('rankAlsoBreaks', f.alsoBreaks.join(', ')));
  console.log('');

  console.log(t('secDeviation'));
  if (f.rule === 'swallowed') {
    if (d.alone) console.log(t('r1Alone'));
    else console.log(t('r1Neighbours', meta?.safe, meta?.peers, d.layerText));
  } else if (f.rule === 'default-on-error') {
    console.log(t('r2Neighbours', meta?.safe, meta?.peers, meta?.family, d.layerText));
  } else if (f.rule === 'no-timeout') {
    console.log(t('r3Neighbours', meta?.safe, meta?.peers, meta?.family, d.layerText));
  } else if (f.rule === 'same-answer') {
    console.log(t('r4Neighbours', meta?.safe, meta?.peers, d.layerText));
    console.log(t('r4Where', d.failureLine, d.emptyLine));
  }
  for (const nb of d.neighbours || [])
    console.log('       ' + nb.file + ':' + nb.line + '   ' + nb.note);
  console.log('');

  console.log(t('secWhy'));
  if (f.rule === 'swallowed') console.log(t('r1Why'));
  else if (f.rule === 'default-on-error') console.log(t('r2Why', d.value));
  else if (f.rule === 'no-timeout') console.log(t('r3Why'));
  else if (f.rule === 'same-answer') console.log(t('r4Why'));
  console.log('');

  console.log(t('secFix'));
  if (f.rule === 'swallowed') console.log(t('r1Fix'));
  else if (f.rule === 'default-on-error') console.log(t('r2Fix'));
  else if (f.rule === 'no-timeout') console.log(t('r3Fix', d.guard));
  else if (f.rule === 'same-answer') console.log(t('r4Fix'));
  console.log(t('muteHint'));
  console.log('');
}

export { ROOT, path };
