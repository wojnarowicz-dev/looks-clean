// looks-clean — layer 9: does the README tell the truth?
//
// THE JOKE THAT IS NOT ONE. This tool reports code whose output does not depend
// on what it claims to have checked. Its README is two pages of claims about
// what its code does. A page of numbers nobody re-derives is the same defect in
// prose: it looks like a report and it is a memory.
//
// So the READMEs are checkable artefacts. Every number is tagged in the
// Markdown and re-derived here from the running tool; every command shown is
// executed; every flag, file, script, link and anchor is resolved. When they
// disagree the README is wrong until somebody says otherwise — the code is the
// fact and the page is the claim, which is the same order of authority this
// tool applies to everybody else.
//
// HOW A CLAIM IS TAGGED. An HTML comment carrying a name and a value:
//
//     <!-- lc:claim name=rules value=4 -->
//
// Invisible when rendered, impossible to update by accident. That is the point:
// a number in prose drifts in silence, a tagged number fails a build.
//
// BOTH LANGUAGES ARE CHECKED, AND AGAINST EACH OTHER. A translated page is
// where numbers go to rot: the English one gets updated with the code and the
// other keeps last quarter's figures, which is worse than having no second page
// at all.
//
// WHAT IS NOT CHECKED, deliberately: the prose. No test can tell whether an
// explanation is honest. What it can tell is whether the numbers, the commands,
// the flags, the file names and the links are real — and every documentation
// lie this project has told so far has been one of those.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RULE_IDS, NEEDS_POPULATION } from '../src/rules/index.mjs';
import { FAMILY_NAMES } from '../src/reads.mjs';
import { KEYS, TABLE } from '../src/lang.mjs';
import { DEFAULT_EXCLUDE } from '../src/config.mjs';
import { LANGUAGES } from '../src/languages.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const CLI = path.join(ROOT, 'bin', 'looks-clean.mjs');
const CONFIG = path.join(HERE, 'fixtures', 'golden.config.json');
const READMES = [['README.md', 'en'], ['README.pl.md', 'pl']];
const REFERENCES = [['docs/reference.md', 'en'], ['docs/reference.pl.md', 'pl']];
const PAGES = [...READMES, ...REFERENCES];
const LANG_DOCS = {
  en: ['README.md', 'docs/reference.md'],
  pl: ['README.pl.md', 'docs/reference.pl.md'],
};

let failed = 0;
let unreachable = null;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log('  ' + (ok ? 'ok    ' : 'FAIL  ') + name.padEnd(52) + (detail || ''));
};

console.log('looks-clean — does the README tell the truth\n');

for (const [file] of PAGES)
  if (!fs.existsSync(path.join(ROOT, file))) {
    console.log('  FAIL  there is no ' + file);
    process.exit(1);
  }
const text = Object.fromEntries(PAGES.map(([f]) => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// ---------------------------------------------------------------- the truths
//
// Each of these is measured, not remembered. Two of them cost a scan, which is
// why this layer is not the first one the runner reaches.
function scanCount(dir) {
  const snap = path.join(ROOT, '.looks-clean', 'readme-check-' +
    path.basename(dir) + '.json');
  const r = spawnSync(process.execPath,
    [CLI, 'scan', dir, '--config', CONFIG, '--lang', 'en', '--json', snap],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9 });
  if (!fs.existsSync(snap)) throw new Error('scan of ' + dir + ' wrote nothing (exit ' + r.status + ')');
  const n = JSON.parse(fs.readFileSync(snap, 'utf8')).findings.length;
  try { fs.rmSync(snap, { force: true }); } catch { /* leaves no harm */ }
  return n;
}

// THE SELF-CHECK, MEASURED RATHER THAN DESCRIBED. The page said "the
// self-check is clean now" and named four muted sites. The tool says two
// findings and seven mutes, and has done for some time — the sentence was
// written once, was true once, and nothing was comparing it to anything.
// This is the page committing the subject matter of the tool it documents.
//
// Deliberately NOT --config CONFIG: self-check runs against the repository's
// own .looks-clean.json, and a different exclusion list is a different run.
function selfScan() {
  const snap = path.join(ROOT, '.looks-clean', 'readme-check-self.json');
  const r = spawnSync(process.execPath,
    [CLI, 'scan', 'src', '--lang', 'en', '--json', snap],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9 });
  if (!fs.existsSync(snap)) throw new Error('self-scan wrote nothing (exit ' + r.status + ')');
  const run = JSON.parse(fs.readFileSync(snap, 'utf8'));
  try { fs.rmSync(snap, { force: true }); } catch { /* leaves no harm */ }
  // FROM THE RECORD, NOT FROM THE PRINTOUT. This read stdout until 0.5.0,
  // because the snapshot did not carry the number: `mutedCount` counts mutes
  // from the config file, and comment mutes are applied afterwards, once the
  // line is known. A number the tool printed and did not record tied this
  // check to the wording of a sentence — rename the message and the gate
  // reads zero and says the page is right.
  return { findings: run.findings.length, muted: run.mutedByCommentCount };
}
const self = selfScan();

// The layer list and the known-answer table are read from the files that own
// them, so adding a layer or an answer without touching the README fails here.
const layersSource = fs.readFileSync(path.join(HERE, 'all.mjs'), 'utf8');
const layerCount = (layersSource.match(/^\s{2}\['[a-z-]+', '/gm) || []).length;

const answersSource = fs.readFileSync(path.join(HERE, 'known-answers.mjs'), 'utf8');
const answerCount = (answersSource.match(/^\s{4}id: \d+,$/gm) || []).length;
const outOfScope = (answersSource.match(/^\s{4}state: 'SKIP',$/gm) || []).length;

const plantedSource = fs.readFileSync(path.join(HERE, 'golden.mjs'), 'utf8');
const plantedCount = (plantedSource.match(/\{ rule: '[a-z-]+', file:/g) || []).length;

// THE PRECISION MEASUREMENT IS DATA, NOT A RUN.
//
// The verdicts in test/precision.json were reached by reading code; nothing here
// can re-derive them, and a gate that pretended to would be worse than none. So
// two things are checked instead, and both are the kind of thing that rots:
// that the page quotes the file, and that the file adds up. A record whose
// totals do not match its own rows is a measurement nobody can trust, however
// carefully the individual judgements were made.
const precision = JSON.parse(fs.readFileSync(path.join(HERE, 'precision.json'), 'utf8'));

// EVERY MEASUREMENT IS CHECKED, NOT JUST THE LATEST. An old number left on the
// page is the easiest thing in this repository to let rot: nobody re-reads it,
// and it is exactly the number a sceptical reader will check first. Both runs
// are held to the same arithmetic.
for (const m of precision.measurements) {
  const tag = m.id.slice(-24);
  const rows = m.findings;
  const real = rows.filter(r => r.verdict === 'real').length;
  const noise = rows.filter(r => r.verdict === 'noise').length;
  check(tag + ': a row per checked finding',
    rows.length === m.checked, rows.length + ' rows, ' + m.checked + ' declared');
  check(tag + ': verdicts add up', real === m.real && noise === m.noise &&
    real + noise === m.checked, real + ' real + ' + noise + ' noise = ' + (real + noise));

  // Every false alarm names a cause, and the cause tally matches the rows. A
  // cause is the useful half of a precision number: the count says how often,
  // the cause says what to do about it.
  const uncaused = rows.filter(r => r.verdict === 'noise' && !r.cause);
  check(tag + ': every false alarm names a cause', uncaused.length === 0,
    uncaused.length ? uncaused[0].site : noise + ' causes given');
  const tally = {};
  for (const r of rows) if (r.cause) tally[r.cause] = (tally[r.cause] || 0) + 1;
  const wrongTally = Object.keys(m.causes).filter(k => m.causes[k].count !== (tally[k] || 0));
  const undeclared = Object.keys(tally).filter(k => !(k in m.causes));
  check(tag + ': the cause tally matches the rows',
    wrongTally.length === 0 && undeclared.length === 0,
    wrongTally.length ? wrongTally.map(k => k + ': ' + m.causes[k].count + ' vs ' + tally[k]).join(', ')
      : undeclared.length ? 'undeclared: ' + undeclared.join(', ')
        : Object.keys(tally).length + ' causes');

  // The per-project rows must add up, and no project may claim to have checked
  // more findings than it reported. A project that reported nothing must say
  // WHY, because a zero with no reason attached is the shape of defect this
  // whole tool is about.
  const sum = (k) => m.projects.reduce((a, p) => a + p[k], 0);
  check(tag + ': the per-project rows add up',
    sum('checked') === m.checked && sum('real') === m.real && sum('noise') === m.noise &&
    m.projects.reduce((a, p) => a + p.counts.findings, 0) === m.reportedInTotal,
    sum('checked') + ' checked, ' + m.reportedInTotal + ' reported');
  const overClaimed = m.projects.filter(p => p.checked > p.counts.findings);
  check(tag + ': nothing claims more checked than reported', overClaimed.length === 0,
    overClaimed.length ? overClaimed[0].name : m.projects.length + ' projects');
  const unexplainedZero = m.projects.filter(p => p.counts.findings === 0 && !p.zeroBecause);
  check(tag + ': every zero says why it is a zero', unexplainedZero.length === 0,
    unexplainedZero.length ? unexplainedZero[0].name
      : m.projects.filter(p => p.counts.findings === 0).length + ' zero(s)');
}

// A BEFORE/AFTER THAT CLAIMS NOTHING CHANGED HAS TO ADD UP TOO, and it is the
// easiest record here to write carelessly: "no change" is what everybody hopes
// for, so nobody checks it. The per-project rows must sum to the declared
// totals, and a run declared identical must actually have the same count on
// both sides — otherwise a change that moved findings could sit in this file
// describing itself as harmless.
for (const c of precision.changeChecks || []) {
  const tag = c.id.slice(-28);
  const before = c.projects.reduce((a, p) => a + p.findingsBefore, 0);
  const after = c.projects.reduce((a, p) => a + p.findingsAfter, 0);
  check(tag + ': the per-project rows add up',
    before === c.findingsBefore && after === c.findingsAfter,
    before + ' before, ' + after + ' after');
  const disagree = c.projects.filter(p => p.identical && p.findingsBefore !== p.findingsAfter);
  check(tag + ': nothing calls itself identical and differs', disagree.length === 0,
    disagree.length ? disagree[0].name : c.projects.length + ' projects');
  check(tag + ': the verdict matches the rows',
    c.identical === c.projects.every(p => p.identical),
    c.identical ? 'identical' : 'changed');
  // A record may carry its own explanatory count, and where it does the count
  // has to agree with the verdict. Asked of every record, this would fail on a
  // field the next one has no reason to carry, and the failure would look real.
  if (c.projects.some(p => 'ofThoseTheDirectoryHadOne' in p)) {
    const climbed = c.projects.reduce((a, p) => a + (p.ofThoseTheDirectoryHadOne || 0), 0);
    check(tag + ': nothing moved because no rung above had an answer',
      !c.identical || climbed === 0, climbed + ' climb(s) available');
  }
  // Where a record counts what moved BELOW the findings, an identical verdict is
  // not contradicted by a non-zero count — a changed attribution that reported
  // nothing either way is exactly what happened here — but the count must be
  // declared rather than left to be assumed zero.
  // A per-corpus count of what a correction removed has to subtract correctly.
  // It is the one line of this record somebody would edit to make a correction
  // look larger than it was.
  for (const row of c.rule4ByCorpus || []) {
    check(tag + ': ' + row.corpus.slice(0, 30) + ' subtracts',
      row.before - row.after === row.removed && row.after <= row.before,
      row.before + ' - ' + row.removed + ' = ' + row.after);
  }
  if (c.projects.some(p => 'attributionsMoved' in p)) {
    const undeclared = c.projects.filter(p => !('attributionsMoved' in p && 'handlersOverARead' in p));
    const impossible = c.projects.filter(p => p.attributionsMoved > p.handlersOverARead);
    check(tag + ': every project counts what moved underneath',
      undeclared.length === 0 && impossible.length === 0,
      undeclared.length ? 'undeclared: ' + undeclared[0].name
        : impossible.length ? 'more moved than exist: ' + impossible[0].name
          : c.projects.reduce((a, p) => a + p.attributionsMoved, 0) + ' of ' +
            c.projects.reduce((a, p) => a + p.handlersOverARead, 0));
  }
}

// A LANGUAGE SAMPLE HAS THREE VERDICTS, so it has more ways to add up wrongly
// than a two-verdict measurement. The tempting error here is not arithmetic: it
// is moving a finding from `noise` to `deliberate` after the fact, which lowers
// the number the threshold is checked against without anybody editing a total.
// So the per-rule tallies and the cause tally are both held to the rows.
for (const smp of precision.languageSamples || []) {
  // A SAMPLE IS NOT ALWAYS TWO HALVES. Java drew twenty at random and twenty
  // from the top, because the top of a ranked list is not the middle of it.
  // Dart reported twenty-two, which is few enough to read all of, so there is
  // one part and it is the whole. Hard-coding the two halves would have made
  // the honest record the one the gate could not check.
  // A FOURTH SHAPE, AND THE COMMENT ABOVE PREDICTED IT. A release that adds
  // findings to a population already measured reads the NEW ones, and calling
  // that `sample` would have been a lie about what was checked. Hard-coding
  // three names had made the honest record the one this gate could not see —
  // the same mistake, one shape later.
  const parts = [['random', smp.randomSample], ['first', smp.firstSample],
    ['all', smp.sample], ['new', smp.newFindings]]
    .filter(([, part]) => part);
  check(smp.language + ': the record carries at least one sample', parts.length > 0,
    parts.map(p => p[0]).join(', ') || 'none');
  for (const [which, part] of parts) {
    const tag = smp.language + '/' + which;
    const rows = part.findings;
    const n = v => rows.filter(r => r.verdict === v).length;
    check(tag + ': a row per checked finding',
      rows.length === part.checked, rows.length + ' rows, ' + part.checked + ' declared');
    check(tag + ': the three verdicts add up',
      n('real') === part.real && n('deliberate') === part.deliberate && n('noise') === part.noise &&
      part.real + part.deliberate + part.noise === part.checked,
      part.real + ' real + ' + part.deliberate + ' deliberate + ' + part.noise + ' noise');

    // Only noise names a cause, and only noise may. A cause on a finding that
    // was judged real is the record disagreeing with itself.
    const uncaused = rows.filter(r => r.verdict === 'noise' && !r.cause);
    const overCaused = rows.filter(r => r.verdict !== 'noise' && r.cause);
    check(tag + ': every false alarm names a cause, and only those',
      uncaused.length === 0 && overCaused.length === 0,
      uncaused.length ? 'uncaused: ' + uncaused[0].ref
        : overCaused.length ? 'caused but not noise: ' + overCaused[0].ref
          : Object.keys(part.causes).length + ' causes');
    const tally = {};
    for (const r of rows) if (r.cause) tally[r.cause] = (tally[r.cause] || 0) + 1;
    const wrong = Object.keys(part.causes).filter(k => part.causes[k] !== (tally[k] || 0));
    const undeclared = Object.keys(tally).filter(k => !(k in part.causes));
    check(tag + ': the cause tally matches the rows',
      wrong.length === 0 && undeclared.length === 0,
      wrong.length ? wrong.join(', ') : undeclared.length ? 'undeclared: ' + undeclared.join(', ')
        : part.noise + ' noise accounted for');

    const byRule = {};
    for (const r of rows) {
      byRule[r.rule] = byRule[r.rule] || { checked: 0, real: 0, deliberate: 0, noise: 0 };
      byRule[r.rule].checked++; byRule[r.rule][r.verdict]++;
    }
    const ruleMismatch = Object.keys({ ...byRule, ...part.perRule }).filter(k =>
      !part.perRule[k] || !byRule[k] ||
      ['checked', 'real', 'deliberate', 'noise'].some(f => part.perRule[k][f] !== byRule[k][f]));
    check(tag + ': the per-rule tally matches the rows', ruleMismatch.length === 0,
      ruleMismatch.length ? ruleMismatch.join(', ') : Object.keys(byRule).length + ' rules');

    check(tag + ': nothing claims more checked than reported',
      part.checked <= smp.reported, part.checked + ' of ' + smp.reported);
  }

  // The record says every false alarm came from ONE rule, and that sentence is
  // the whole reason the correction is aimed at a rule instead of a dictionary.
  // If a second rule ever starts producing noise, the conclusion has to be
  // rewritten rather than reread.
  // Java's record says every false alarm came from ONE rule, and that sentence
  // is why its correction was aimed at a rule rather than a dictionary. Dart's
  // says the opposite in as many words, so the check is not that there is one
  // noisy rule but that the record and the rows agree about which rules those
  // are — a claim about concentration that the rows have stopped supporting is
  // the edit nobody would notice.
  const noisyRules = [...new Set(parts.flatMap(([, p]) => p.findings)
    .filter(r => r.verdict === 'noise').map(r => r.rule))].sort();
  const blamed = [...new Set(Object.entries(
    parts.reduce((acc, [, p]) => {
      for (const [rule, t] of Object.entries(p.perRule)) acc[rule] = (acc[rule] || 0) + t.noise;
      return acc;
    }, {})).filter(([, n]) => n > 0).map(([rule]) => rule))].sort();
  check(smp.language + ': the per-rule tallies name the same noisy rules as the rows',
    JSON.stringify(noisyRules) === JSON.stringify(blamed),
    noisyRules.join(', ') || 'none');
}

// A PAGE THAT NAMES THE LANGUAGES HAS TO NAME THIS SET, and must not deny one
// of them in the same breath. Both pages offered "JavaScript, TypeScript or
// Java" for a release after Dart shipped, and both listed Dart under what the
// tool does NOT read — on the page whose whole subject is a tool that finds
// sentences disagreeing with the code beneath them.
for (const [file] of PAGES) {
  const page = text[file];
  const missing = LANGUAGES.map(l => l.name).filter(nm => !page.includes(nm));
  check(file + ' names every language that is read', missing.length === 0,
    missing.length ? 'missing: ' + missing.join(', ') : LANGUAGES.length + ' languages');

  // The line that lists what is NOT read is the one that goes stale silently,
  // because adding a language is a happy edit and nobody rereads the denials.
  // ONLY THE DENIAL ITSELF. The same line carries the positive half —
  // "JavaScript and TypeScript first" — so a line-wide match reads its answer
  // out of the wrong clause and fails a page that is correct.
  const denials = [...page.matchAll(/\*\*(?:It does not read|Nie czyta)([^*]*)\*\*/g)].map(m => m[1]);
  const denied = LANGUAGES.map(l => l.name)
    .filter(nm => denials.some(d => new RegExp('\\b' + nm, 'i').test(d)));
  check(file + ' does not deny a language it reads', denied.length === 0,
    denied.length ? 'denied: ' + denied.join(', ') : denials.length + ' denial line(s) checked');
}

// AND THE SAME FOR THE FAMILIES, for the same reason. The count is already a
// claim, and the claim caught the count — but the sentence beside it spells
// the families out by name, and a number agreeing with the tool while the
// list beside it is short by one is exactly the shape this tool reports.
// Adding `assets` in 0.3.1 left both pages naming eight of nine.
//
// SPELLINGS, NOT SLUGS. A page is prose: it writes "a dynamic import", not
// `dynamic-import`. Each variant is listed here with the family it stands
// for, so a page cannot satisfy this by accident and a family cannot be
// quietly dropped by rewording the sentence around it.
const FAMILY_SPELLINGS = {
  'dynamic-import': ['dynamic-import', 'dynamic import', 'dynamiczny import'],
};
for (const [lang, files] of Object.entries(LANG_DOCS)) {
  const page = files.map(f => text[f]).join('\n');
  const missing = FAMILY_NAMES.filter(nm =>
    !(FAMILY_SPELLINGS[nm] || [nm]).some(v => page.includes(v)));
  check(lang + ' docs name every family a read can have', missing.length === 0,
    missing.length ? 'missing: ' + missing.join(', ') : FAMILY_NAMES.length + ' families');
}

// THE TWO RUNS MUST STAY TWO RUNS. Collapsing them into one figure is the
// tempting edit — it reads better and it is a lie about how the number was
// arrived at.
check('two measurements are kept, not one corrected',
  precision.measurements.length >= 2,
  precision.measurements.length + ' recorded');

const latest = precision.measurements[precision.measurements.length - 1];
const earlier = precision.measurements[0];

// THE JAVA SAMPLE HAS TWO NUMBERS AND THE PAGE MUST CARRY BOTH. The one a
// reader meets first is the top of the list, and on this material that is the
// worse of the two — so a page quoting only the random figure would be making
// exactly the promise this tool exists to catch: a number that reads clean
// because of what it left out.
const javaSample = (precision.languageSamples || []).find(s => s.language === 'java');
// PINNED BY ID, NOT BY LANGUAGE. From 0.4.0 there are two Dart samples — the
// closed application measured before 0.3.0, and the two public projects
// measured before 0.4.0. A find() on the language alone would have silently
// answered with whichever was written first, and every Dart claim on the page
// would have followed it.
const dartSample = (precision.languageSamples || [])
  .find(s => s.id === '2026-09-21-dart-flutter-app');
const freshDartSample = (precision.languageSamples || [])
  .find(s => s.id === '2026-09-21-dart-two-public-projects');
const freshDartChange = (precision.changeChecks || [])
  .find(c => c.id === '2026-09-21-dart-sees-past-one-application');
check('a dart sample is recorded', !!dartSample, dartSample ? dartSample.id : 'none');
check('the 0.4.0 dart sample is recorded', !!freshDartSample,
  freshDartSample ? freshDartSample.id : 'none');
check('the 0.4.0 change check is recorded', !!freshDartChange,
  freshDartChange ? freshDartChange.id : 'none');
check('a java sample is recorded', !!javaSample, javaSample ? javaSample.id : 'none');
const noisyRules = javaSample
  ? new Set([...javaSample.randomSample.findings, ...javaSample.firstSample.findings]
    .filter(r => r.verdict === 'noise').map(r => r.rule)).size
  : null;

const TRUTH = {
  precisionMeasurements: precision.measurements.length,
  precisionProjects: latest.projects.length,
  precisionReported: latest.reportedInTotal,
  precisionChecked: latest.checked,
  precisionReal: latest.real,
  precisionNoise: latest.noise,
  precisionCheckedBefore: earlier.checked,
  precisionRealBefore: earlier.real,
  precisionNoiseBefore: earlier.noise,
  precisionReportedBefore: earlier.reportedInTotal,
  precisionTestCode: earlier.excludingTestsWouldRemove.ofTheThirtyChecked,
  rules: RULE_IDS.length,
  rulesNeedingPopulation: Object.values(NEEDS_POPULATION).filter(Boolean).length,
  layers: layerCount,
  knownAnswers: answerCount,
  knownAnswersInScope: answerCount - outOfScope,
  families: FAMILY_NAMES.length,
  languages: new Set(Object.values(TABLE).flatMap(e => Object.keys(e))).size,
  messages: KEYS.length,
  fixtureFindings: scanCount(path.join(HERE, 'fixtures', 'project')),
  fixturePlanted: plantedCount,
  cleanFindings: scanCount(path.join(HERE, 'fixtures', 'clean')),
  defaultExclusions: DEFAULT_EXCLUDE.length,
  selfCheckFindings: self.findings,
  selfCheckMuted: self.muted,
  javaSampleReported: javaSample && javaSample.reported,
  javaRandomChecked: javaSample && javaSample.randomSample.checked,
  javaRandomReal: javaSample && javaSample.randomSample.real,
  javaRandomDeliberate: javaSample && javaSample.randomSample.deliberate,
  javaRandomNoise: javaSample && javaSample.randomSample.noise,
  javaFirstChecked: javaSample && javaSample.firstSample.checked,
  javaFirstReal: javaSample && javaSample.firstSample.real,
  javaFirstDeliberate: javaSample && javaSample.firstSample.deliberate,
  javaFirstNoise: javaSample && javaSample.firstSample.noise,
  javaNoisyRules: noisyRules,
  dartReported: dartSample && dartSample.reported,
  dartChecked: dartSample && dartSample.sample.checked,
  dartReal: dartSample && dartSample.sample.real,
  dartDeliberate: dartSample && dartSample.sample.deliberate,
  dartNoise: dartSample && dartSample.sample.noise,
  // The 0.4.0 measurement, kept beside the 0.3.0 one rather than replacing it.
  dartFreshReads: freshDartChange && freshDartChange.dartTotals.readsAfter,
  dartFreshReported: freshDartSample && freshDartSample.reported,
  dartFreshChecked: freshDartSample && freshDartSample.newFindings.checked,
  dartFreshReal: freshDartSample && freshDartSample.newFindings.real,
  dartFreshDeliberate: freshDartSample && freshDartSample.newFindings.deliberate,
  dartFreshNoise: freshDartSample && freshDartSample.newFindings.noise,
};

// ---------------------------------------------------------------- 1. claims
const claimsOf = src => [...src.matchAll(/<!--\s*lc:claim\s+name=([\w.]+)\s+value=([^\s]+)\s*-->/g)]
  .map(m => ({ name: m[1], value: m[2] }));

const claimsByLang = {};
for (const [lang, files] of Object.entries(LANG_DOCS)) {
  const claims = files.flatMap(f => claimsOf(text[f]).map(c => ({ ...c, file: f })));
  claimsByLang[lang] = claims;
  check(lang + ' docs carry tagged claims', claims.length > 0, claims.length + ' found');
  const seen = {};
  for (const c of claims) {
    if (!(c.name in TRUTH)) {
      check(c.file + ' claim ' + c.name, false,
        'no such measurement — the page names something the tool does not report');
      continue;
    }
    check(c.file + ' claim ' + c.name, String(TRUTH[c.name]) === c.value,
      'the page says ' + c.value + ', the tool says ' + TRUTH[c.name]);
    if (c.name in seen && seen[c.name] !== c.value)
      check(lang + ' claim ' + c.name + ' agrees across pages', false,
        seen[c.name] + ' vs ' + c.value);
    seen[c.name] = c.value;
  }
  // A measurement nobody claims is a gate protecting nothing.
  const unclaimed = Object.keys(TRUTH).filter(k => !(k in seen));
  check(lang + ' docs claim every measurement', unclaimed.length === 0,
    unclaimed.length ? 'unclaimed: ' + unclaimed.join(', ') : Object.keys(TRUTH).length + ' measurements');
}

// The two languages must agree with each other as well as with the tool.
{
  const a = Object.fromEntries(claimsByLang.en.map(c => [c.name, c.value]));
  const b = Object.fromEntries(claimsByLang.pl.map(c => [c.name, c.value]));
  const drifted = Object.keys(a).filter(k => a[k] !== b[k]);
  check('the two languages claim the same numbers', drifted.length === 0,
    drifted.length ? drifted.map(k => k + ': ' + a[k] + ' vs ' + b[k]).join(', ') : '');
}

// ---------------------------------------------------------------- 2. commands
//
// EVERY COMMAND SHOWN MUST RUN. odd-one-out once shipped a help screen telling
// people to type a command that did not exist until `npm i -g`, and a README is
// the likeliest place for the same mistake: a flag renamed in the code and left
// standing in the examples.
for (const [file] of PAGES) {
  const commands = [...text[file].matchAll(/^ {4}\$ looks-clean (.+)$/gm)].map(m => m[1].trim());
  const npx = [...text[file].matchAll(/\bnpx\s+looks-clean\b/g)];
  check(file + ' shows runnable commands', commands.length > 0 || npx.length > 0,
    commands.length + ' prompt, ' + npx.length + ' npx');
  for (const line of commands) {
    const args = line.split(/\s+/)
      .map(a => a.replace('<dir>', path.join(HERE, 'fixtures', 'project'))
        .replace('.looks-clean/run.json', path.join(ROOT, '.looks-clean', 'readme-cmd.json')));
    const r = spawnSync(process.execPath, [CLI, ...args, '--config', CONFIG, '--top', '1'],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9, timeout: 120000 });
    // 0 and 1 are results; 2 is a usage error, which is exactly what a stale
    // example produces. Anything else is a crash.
    const ok = r.status === 0 || r.status === 1;
    check('runs: looks-clean ' + line.slice(0, 34), ok,
      ok ? 'exit ' + r.status : 'exit ' + r.status + '  ' +
        String(r.stderr || r.stdout).trim().split(/[\r\n]+/).slice(-1)[0].slice(0, 60));
  }
}
try { fs.rmSync(path.join(ROOT, '.looks-clean', 'readme-cmd.json'), { force: true }); } catch { /* fine */ }

// ------------------------------------------------- 2a. what the reader can run
//
// THE GATE USED TO MEASURE WHERE THE ERROR COULD NOT HAPPEN. Every command on
// this page is executed above — in the CLONE, where `test/fixtures/` exists.
// The person who installs from npm has no such directory: `files` ships bin,
// src, vendor and the two pages. So an example pointing into `test/` passed
// here for ever and failed for every reader, and there was no input at which
// this layer would have said otherwise.
//
// That is shape two from the broken-measurement list — a check that passes
// independently of the state of the world — inside a tool that exists to find
// exactly that. The comment forty lines above predicted this class of defect
// in a neighbouring tool and did not see it here.
//
// THE FIX IS NOT "RUN IT FROM THE PACKAGE" ALONE. Layer 11 already runs the
// tool from an installed tarball. What was missing is cheaper and sharper:
// ask whether the PATH an example names is a path the reader will have.
//
// A clone-only example is legitimate — reproducing a recorded run needs the
// fixtures — but it has to SAY so in a way a machine can read, and be skipped
// out loud. The prose above the block already said it; nothing enforced it,
// so the next example added without the sentence would have gone unnoticed.
{
  const packed = JSON.parse(spawnSync('npm', ['pack', '--dry-run', '--json'],
    { cwd: ROOT, encoding: 'utf8', shell: true, maxBuffer: 1e9 }).stdout);
  const shipped = new Set(packed[0].files.map(f => f.path.replace(/\\/g, '/')));
  const shipsDir = d => [...shipped].some(f => f === d || f.startsWith(d.replace(/\/+$/, '') + '/'));

  check('the package list could be read', shipped.size > 0, shipped.size + ' files');

  for (const [file] of PAGES) {
    const lines = text[file].split(/\r?\n/);
    let skipped = 0, checked = 0;
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^ {4}\$ looks-clean (.+)$/);
      if (!m) continue;

      // The marker is read from the six lines above the block, which is where
      // the sentence that explains it already lives.
      const near = lines.slice(Math.max(0, i - 6), i).join('\n');
      const cloneOnly = /<!--\s*lc:clone-only\s+reason="([^"]+)"\s*-->/.exec(near);

      // Anything that looks like a path and is not a flag or a placeholder.
      const paths = m[1].split(/\s+/)
        .filter(a => !a.startsWith('--') && !a.startsWith('<') && a !== '.')
        .filter(a => /[/\\]/.test(a) || /^[\w.-]+\.\w+$/.test(a));

      // A PATH THE READER SUPPLIES IS NOT A PATH THIS PACKAGE OWES THEM.
    // `./src/main/java` names a directory in THEIR project and is nowhere in
    // this repository; `test/fixtures/project` is in this repository and does
    // not ship. Only the second kind is a broken promise, and telling them
    // apart is one question: does it exist here?
    const outside = paths.filter(p => fs.existsSync(path.join(ROOT, p))
      && !shipped.has(p) && !shipsDir(p) && !p.startsWith('.looks-clean/'));
      if (!outside.length) { checked++; continue; }

      if (cloneOnly) {
        skipped++;
        console.log('  skip  looks-clean ' + m[1].slice(0, 40));
        console.log('        ' + cloneOnly[1] + '   (' + outside.join(', ') + ')');
        continue;
      }
      check(file + ' example points at something the reader has', false,
        'looks-clean ' + m[1].slice(0, 30) + '  ->  ' + outside.join(', ') + ' is not in the package');
    }
    check(file + ' every example is runnable or marked clone-only', true,
      checked + ' runnable, ' + skipped + ' marked');
  }
}

// ---------------------------------------------------------------- 2b. npx
//
// THE FIRST COMMAND ANYBODY TYPES, AND NOTHING WAS CHECKING IT. The page opens
// with "run it without installing" and an `npx looks-clean` line, and the command
// gate above never saw it: its pattern wants the prompt form, and the npx
// block is written without one. Three of these four tools had the same hole;
// the fourth caught it because its pattern happened to include npx.
//
// TWO THINGS ARE ASKED, because they fail differently. A wrong package name
// sends the reader to somebody else's package — or to nothing — and no amount
// of running the tool locally would show it. A stale sub-command or flag is
// the ordinary drift the gate above already watches for, in a place it could
// not reach.
{
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const binNames = Object.keys(pkg.bin || {});

  for (const [file] of PAGES) {
    const npx = [...text[file].matchAll(/\bnpx\s+([a-z0-9@._-]+)([^\n`]*)/gi)]
      .map(m => ({ pkg: m[1], rest: (m[2] || '').trim() }));

    check(file + ' shows an npx line at all', npx.length > 0, npx.length + ' found');

    // THE NAME ON THE PAGE IS THE NAME ON THE REGISTRY.
    const wrongName = npx.filter(n => n.pkg.replace(/@.*$/, '') !== pkg.name);
    check(file + ' npx names this package', wrongName.length === 0,
      wrongName.length ? 'says ' + wrongName[0].pkg + ', package is ' + pkg.name
        : pkg.name);

    // AND THAT NAME HAS TO BE A BIN KEY, or `npx` finds the package and then
    // has nothing to run.
    check(file + ' npx name is an executable', binNames.includes(pkg.name),
      binNames.length ? 'bin: ' + binNames.join(', ') : 'no bin at all');

    // Every sub-command and flag on an npx line must still exist.
    for (const n of npx) {
      // TRAILING PUNCTUATION, BUT NOT AN ARGUMENT. `scan .` ends in a dot
      // that IS the directory; stripping it made this gate run `scan` with no
      // path, get exit 2 back, and call that a pass — this tool's own subject,
      // inside the test written to prevent it. Only a dot glued to a word is
      // punctuation.
      const rest = n.rest.replace(/\s+#.*$/, '').replace(/(?<=[A-Za-z0-9])[.,;:]$/, '').replace(/[,;:]$/, '').trim();
      if (!rest) continue;
      const args = rest.split(/\s+/)
        .map(a => a.replace('<dir>', path.join(HERE, 'fixtures', 'project'))
          .replace(/^\.$/, path.join(HERE, 'fixtures', 'project')));
      const r = spawnSync(process.execPath, [CLI, ...args, '--config', CONFIG, '--top', '1'],
        { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9, timeout: 120000 });
      // 2 IS NOT ACCEPTABLE HERE. It means the run could not look — which is
      // exactly what a reader gets from an example that no longer works.
      const ok = r.status === 0 || r.status === 1;
      check('runs: npx ' + pkg.name + ' ' + rest.slice(0, 28), ok,
        ok ? 'exit ' + r.status
          : 'exit ' + r.status + '  ' +
            String(r.stderr || r.stdout).trim().split(/[\r\n]+/).slice(-1)[0].slice(0, 50));
    }
  }
}


// ---------------------------------------------------------------- 3. names
const KNOWN_FLAGS = new Set(['rule', 'layer', 'minpop', 'top', 'verbose', 'all', 'json',
  'config', 'include-generated', 'lang', 'help', 'version', 'update', 'fail-on-state', 'format', 'sarif', 'mcp', 'quiet',
  'dry-run', 'force']);

for (const [file] of PAGES) {
  const flags = [...new Set([...text[file].matchAll(/`--([a-z-]+)/g)].map(m => m[1]))];
  const bad = flags.filter(f => !KNOWN_FLAGS.has(f));
  check(file + ' names only real flags', bad.length === 0,
    bad.length ? 'unknown: --' + bad.join(', --') : flags.length + ' flags');

  const files = [...new Set([...text[file].matchAll(/`((?:src|bin|test)\/[\w./-]+)`/g)].map(m => m[1]))];
  const missing = files.filter(f => !fs.existsSync(path.join(ROOT, f)));
  check(file + ' names only real files', missing.length === 0,
    missing.length ? 'missing: ' + missing.join(', ') : files.length + ' files');

  const scripts = [...new Set([...text[file].matchAll(/`npm run ([a-z-]+)`/g)].map(m => m[1]))];
  const noScript = scripts.filter(s => !(s in pkg.scripts));
  check(file + ' names only real npm scripts', noScript.length === 0,
    noScript.length ? 'missing: ' + noScript.join(', ') : scripts.length + ' scripts');

  const rules = [...new Set([...text[file].matchAll(/`(swallowed|default-on-error|no-timeout|same-answer)`/g)].map(m => m[1]))];
  check(file + ' names only real rules', rules.every(r => RULE_IDS.includes(r)),
    rules.length + ' of ' + RULE_IDS.length + ' named');
}

// ---------------------------------------------------------------- 4. links
for (const [file] of PAGES) {
  const links = [...text[file].matchAll(/\[[^\]]*\]\(([^)]+)\)/g)].map(m => m[1]);
  const broken = [];
  for (const href of links) {
    if (/^https?:/.test(href)) continue;                 // not this layer's business
    if (href.startsWith('#')) {
      // An anchor must name a heading on the same page, slugged the way GitHub
      // slugs it. A dead anchor is the commonest rot in a long README and the
      // one nobody notices, because the page still scrolls.
      const slugs = [...text[file].matchAll(/^#{2,6} (.+)$/gm)].map(m =>
        m[1].toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').trim().replace(/\s+/g, '-'));
      if (!slugs.includes(href.slice(1))) broken.push(href);
      continue;
    }
    const target = href.split('#')[0];
    const resolved = path.normalize(path.join(path.dirname(path.join(ROOT, file)), target));
    if (!resolved.startsWith(ROOT) || !fs.existsSync(resolved)) broken.push(href);
  }
  check(file + ' has no broken links', broken.length === 0,
    broken.length ? broken.join(', ') : links.length + ' links');
}

// The Polish README still points at the English page. The English landing page
// no longer carries a language switcher; the translation file stays in the repo.
check('the Polish README links to the English README',
  text['README.pl.md'].includes('(README.md)'), '');
check('the English README does not link to the Polish README',
  !text['README.md'].includes('(README.pl.md)'), '');
check('the two reference pages link to each other',
  text['docs/reference.md'].includes('(reference.pl.md)') &&
  text['docs/reference.pl.md'].includes('(reference.md)'), '');
check('each README links to its reference',
  text['README.md'].includes('(docs/reference.md)') &&
  text['README.pl.md'].includes('(docs/reference.pl.md)'), '');

// ---------------------------------------------------------------- 5. the output example
//
// THE SAMPLE REPORT IS RE-RUN AND COMPARED LINE FOR LINE.
//
// The first version of both pages quoted a run against a private repository.
// It was a better story — a real defect in shipped code — and it was
// unverifiable: nobody reading the page could reproduce it, and nothing in this
// repository could tell whether the tool still printed anything like it. A
// sample output that cannot be checked is the same defect this tool reports,
// written in a fenced code block.
//
// So the example is a run over `test/fixtures/project`, the block is tagged
// with the language it was produced in, and it is regenerated here and diffed.
// If a message changes, this fails and names the first line that moved.
for (const [refFile, lang] of REFERENCES) {
  const file = refFile;
  const m = text[file].match(/<!--\s*lc:example\s+lang=(\w+)\s*-->\n```\n([\s\S]*?)\n```/);
  if (!m) { check(file + ' carries a tagged output example', false, 'no lc:example block'); continue; }
  check(file + ' tags the example with its language', m[1] === lang, 'lang=' + m[1]);

  const r = spawnSync(process.execPath,
    [CLI, 'scan', path.join(HERE, 'fixtures', 'project'), '--config', CONFIG,
      '--rule', 'default-on-error', '--top', '1', '--lang', lang],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9 });
  const lines = (r.stdout || '').split('\n');
  const start = lines.findIndex(l => l.startsWith('## [1]'));
  const end = lines.findIndex((l, i) => i > start && l.startsWith('...'));
  const fresh = start < 0 || end < 0 ? null : lines.slice(start, end - 1).join('\n').replace(/\s+$/, '');

  if (fresh === null) {
    check(file + ' example is reproducible', false, 'the scan printed no first finding');
    continue;
  }
  const shown = m[2].replace(/\s+$/, '').split('\n');
  const got = fresh.split('\n');
  let firstDiff = -1;
  for (let i = 0; i < Math.max(shown.length, got.length); i++)
    if (shown[i] !== got[i]) { firstDiff = i; break; }
  check(file + ' example matches a fresh run', firstDiff === -1,
    firstDiff === -1 ? got.length + ' lines identical'
      : 'line ' + (firstDiff + 1) + ': page ' + JSON.stringify((shown[firstDiff] || '').slice(0, 40)) +
        ' vs tool ' + JSON.stringify((got[firstDiff] || '').slice(0, 40)));

  // And the headings in it must be the dictionary's current ones, so a renamed
  // heading is named as such rather than showing up as an anonymous line diff.
  const wanted = ['secDeviation', 'secWhy', 'secFix'].map(k => TABLE[k][lang]);
  const absent = wanted.filter(w => !m[2].includes(w));
  check(file + ' example shows the headings the tool prints', absent.length === 0,
    absent.length ? 'not in the block: ' + absent.join(', ') : wanted.length + ' headings');
}

// ---------------------------------------------------------------- 5a. the landing demo
//
// The slim README is the page a stranger meets first. Its opener and
// docs/demo.svg have to be the same run, or the picture is a memory of a scan
// rather than the scan. The English landing page now lets the picture carry
// the sample, so a duplicated CLI dump is optional there; when a page still
// prints the dump, every line has to match a fresh run.
{
  const demo = spawnSync(process.execPath,
    [CLI, 'scan', 'test/fixtures/project', '--config', 'test/fixtures/golden.config.json',
      '--rule', 'default-on-error,swallowed', '--top', '2', '--lang', 'en'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9 });
  const fresh = (demo.stdout || '').replace(/\s+$/, '');
  check('the demo scan still reports the planted handlers',
    demo.status === 0 || demo.status === 1, 'exit ' + demo.status);

  const svgPath = path.join(ROOT, 'docs', 'demo.svg');
  check('docs/demo.svg exists', fs.existsSync(svgPath), svgPath);
  const svg = fs.existsSync(svgPath) ? fs.readFileSync(svgPath, 'utf8') : '';
  check('docs/demo.svg is a dark terminal window',
    svg.includes('#0d1117') && svg.includes('#161b22') && /font-family="[^"]*monospace/.test(svg),
    svg ? 'palette and type checked' : 'missing');
  check('docs/demo.svg is the compact 820x420 window',
    /<svg\b[^>]*\bwidth="820"/.test(svg) && /<svg\b[^>]*\bheight="420"/.test(svg),
    svg ? 'size checked' : 'missing');
  check('docs/demo.svg is static from the first frame',
    !/<animate[\s>]/.test(svg) && !/@keyframes\b/.test(svg) && !/\banimation(?:-delay)?:/.test(svg),
    '');
  check('docs/demo.svg uses a >_ looks-clean bar and no macOS dots',
    svg.includes('&gt;_') && />looks-clean</.test(svg) &&
      !svg.includes('#ff5f56') && !svg.includes('#ffbd2e') && !svg.includes('#27c93f'),
    '');
  check('docs/demo.svg shows $ npx looks-clean scan .',
    svg.includes('npx looks-clean scan .'), '');
  check('docs/demo.svg shows the .catch [] finding',
    svg.includes('api.js:44') && svg.includes('answers [] on failure'), '');
  check('docs/demo.svg shows the swallowed finding',
    svg.includes('api.js:42') && svg.includes('swallows the failure'), '');

  const escapeXml = line => line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const collapse = s => s.replace(/\s+/g, ' ').trim();
  const freshLines = fresh.split('\n').filter(Boolean);
  const svgBody = [...svg.matchAll(/<tspan\b[^>]*>([^<]*)<\/tspan>/g)].map(m => m[1])
    .filter(line => line && line !== '$' && !line.startsWith(' npx looks-clean'))
    .map(line => line.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  const freshSet = new Set(freshLines);
  const wrapped = new Set();
  // A wrap is allowed only when neighbouring picture lines rebuild one or more
  // neighbouring scan lines exactly. A substring, or a picture line that merely
  // contains a short scan line such as "FIX", is not a match.
  for (let i = 0; i < svgBody.length; i++) {
    if (freshSet.has(svgBody[i])) continue;
    for (const svgSpan of [2, 3]) {
      for (let s = Math.max(0, i - svgSpan + 1); s <= i && s + svgSpan <= svgBody.length; s++) {
        const pictured = collapse(svgBody.slice(s, s + svgSpan).join(' '));
        for (let f = 0; f < freshLines.length; f++) {
          for (const freshSpan of [1, 2, 3]) {
            if (f + freshSpan > freshLines.length) continue;
            if (collapse(freshLines.slice(f, f + freshSpan).join(' ')) === pictured)
              for (let k = s; k < s + svgSpan; k++) wrapped.add(k);
          }
        }
      }
    }
  }
  const unknownSvg = svgBody.filter((line, i) => !freshSet.has(line) && !wrapped.has(i));
  check('docs/demo.svg lines come from a fresh scan', unknownSvg.length === 0,
    unknownSvg.length ? unknownSvg[0].slice(0, 60) : svgBody.length + ' lines');
  check('docs/demo.svg still names the planted findings from the fresh run',
    freshLines.some(l => l.includes('api.js:44')) && svg.includes('api.js:44') &&
      freshLines.some(l => l.includes('api.js:42')) && svg.includes('api.js:42'),
    '');

  const landing = spawnSync(process.execPath,
    [CLI, 'scan', 'examples/project', '--config', '.looks-clean.json',
      '--top', '1', '--lang', 'en'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9 });
  const landingOut = (landing.stdout || '').replace(/\s+$/, '');
  check('the landing scan of examples/project exits 1 with 7 findings',
    landing.status === 1 && /^findings: 7$/m.test(landingOut),
    'exit ' + landing.status);

  for (const [file] of READMES) {
    const page = text[file];
    const lines = page.replace(/\n$/, '').split(/\r?\n/).length;
    const minLines = file === 'README.md' ? 120 : 150;
    check(file + ' stays a short landing page', lines >= minLines && lines <= 200, lines + ' lines');
    check(file + ' opens with the .catch(() => []) example',
      page.includes('.catch(() => [])'), '');
    check(file + ' embeds docs/demo.svg', page.includes('docs/demo.svg'), '');
    const block = page.match(/```\n(looks-clean —[\s\S]*?)\n```/);
    if (!block) {
      check(file + ' lets the demo picture carry the sample output',
        file === 'README.md' && page.includes('docs/demo.svg'),
        file === 'README.md' ? 'SVG is the sample' : 'no looks-clean output block');
      continue;
    }
    const shown = block[1].replace(/\s+$/, '');
    const expected = file === 'README.md' ? landingOut : fresh;
    check(file + ' demo output matches a fresh run', shown === expected,
      shown === expected ? expected.split('\n').length + ' lines identical'
        : 'page and tool disagree');
    const svgHasFullDump = freshLines.every(line => svg.includes(escapeXml(line)));
    if (svgHasFullDump)
      check(file + ' demo.svg carries the same output lines', true, '');
  }

  check('README.md documents the Claude Code plugin install',
    text['README.md'].includes('/plugin install wojnarowicz-dev/looks-clean'), '');
  check('README.md states Node.js 18+ above the install commands',
    /Node\.js 18/.test(text['README.md']) &&
      text['README.md'].indexOf('Node.js 18') < text['README.md'].indexOf('npx looks-clean scan .'),
    '');
  check('README.md names a post-install smoke check',
    text['README.md'].includes('npx looks-clean --version') &&
      text['README.md'].includes('examples/project'),
    '');
  check('README.md puts a methodology note next to the rule count',
    /4 rules/.test(text['README.md']) && text['README.md'].includes('npx looks-clean rules'),
    '');
  check('README.md does not link a Polish doc',
    !/\(README\.pl\.md\)|\(docs\/[^)]+\.pl\.md\)/.test(text['README.md']), '');
  const contributing = fs.readFileSync(path.join(ROOT, 'CONTRIBUTING.md'), 'utf8');
  check('CONTRIBUTING.md names the CI reproduce command',
    contributing.includes('npm ci --ignore-scripts && npm test'), '');

  check('README.md links the GitHub Action from the top nav',
    text['README.md'].includes('[GitHub Action](#github-action)'), '');
}

// ---------------------------------------------------------------- 5b. no private names
//
// The examples must be reproducible by a stranger, which also means they must
// not name repositories a stranger cannot open. Public test files use the
// placeholders sample-web-app and sample-java-app instead.
{
  const PRIVATE = /VideoAnalyzerProWeb|VideoAudioAnalyzer|VideoAnalyzer|vap-account|vap-site|opinions-vap|i18n-vap/i;
  const ISOLATED = /@gmail\.com/i;
  for (const [file] of PAGES) {
    check(file + ' names no private repository', !PRIVATE.test(text[file]),
      (text[file].match(PRIVATE) || [''])[0]);
    check(file + ' names no personal mailbox', !ISOLATED.test(text[file]),
      (text[file].match(ISOLATED) || [''])[0]);
  }
  const svg = fs.readFileSync(path.join(ROOT, 'docs', 'demo.svg'), 'utf8');
  check('docs/demo.svg names no private repository', !PRIVATE.test(svg),
    (svg.match(PRIVATE) || [''])[0]);
  check('docs/demo.svg names no personal mailbox', !ISOLATED.test(svg),
    (svg.match(ISOLATED) || [''])[0]);

  // THE RECORD IS READ BY THE SAME STRANGER. This guard watched the two pages
  // and not test/precision.json, and the first thing to slip past it was a
  // sample id naming the product it was measured on — written by the person
  // who had just finished withholding every location inside it.
  //
  // The same stranger reads known-answers.mjs and precision.json. Naming a
  // private repository in either file is a leak, so both are checked.
  {
    const record = fs.readFileSync(path.join(HERE, 'precision.json'), 'utf8');
    const hit = record.match(PRIVATE);
    check('the precision record names no private repository', !hit, hit ? hit[0] : 'none');
    const answers = fs.readFileSync(path.join(HERE, 'known-answers.mjs'), 'utf8');
    const answersHit = answers.match(PRIVATE);
    check('the known-answers contract names no private repository', !answersHit,
      answersHit ? answersHit[0] : 'none');
  }
}

// ---------------------------------------------------------------- 6. the licence
//
// AND THE RECORD SAYS WHICH TOOL PRODUCED IT. precision.json carries a
// toolVersion, and it read 0.1.0 through the whole of 0.2.0, 0.2.1 and 0.3.0
// — three releases of measurements filed under the version that did not make
// them. Nothing was comparing the two, so nothing said so.
//
// The per-measurement toolVersion fields are NOT checked against this: an old
// measurement is supposed to name the old tool, and forcing those to match
// would destroy the one thing the record is for. Only the top-level field,
// which says what this file describes NOW, has to be the version in hand.
check('the record names the version that produced it',
  precision.toolVersion === pkg.version,
  'record ' + precision.toolVersion + ', package ' + pkg.version);

// THREE PLACES SAY WHAT THE LICENCE IS — the LICENSE file, package.json, and a
// line at the bottom of each page — and there is nothing to stop them drifting
// apart. Two of them agreeing while the third says something else is the worst
// case, because whichever one the reader happens to open, they get an answer
// that looks authoritative.
{
  const licence = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
  const AUTHOR = 'Aleksander Wojnarowicz';
  check('LICENSE is MIT and names the author',
    /^MIT License/m.test(licence) && licence.includes(AUTHOR),
    licence.split('\n')[0]);
  check('package.json says the same licence and author',
    pkg.license === 'MIT' && pkg.author === AUTHOR,
    pkg.license + ' / ' + pkg.author);
  for (const [file] of PAGES)
    check(file + ' says the same licence and author',
      /\bMIT\b/.test(text[file]) && text[file].includes(AUTHOR), '');
}

// ---------------------------------------------------------------- 7. the package
//
// WHAT A STRANGER ACTUALLY RECEIVES. Everything above checks the page; this
// checks the parcel. `npm pack` is run for real rather than the allow-list in
// package.json being read back, because the allow-list is a claim about the
// tarball and the tarball is the fact — the same order of authority applied to
// packaging.
//
// test/ is excluded deliberately: the suite reaches for two private
// repositories by path, and shipping it would hand every installer a set of
// tests that skip on their machine. A tool whose subject is telling "skipped"
// from "passed" should not make that its first impression.
{
  // NPM IS RUN THROUGH ITS OWN JAVASCRIPT ENTRY POINT, and the two obvious
  // spellings both failed on the machine this was written on:
  //   `npm`      -> ENOENT: spawn does not apply PATHEXT to an extensionless name
  //   `npm.cmd`  -> EINVAL: Node refuses to spawn a .cmd without a shell
  // and `shell: true` earns a deprecation warning on every run — a warning
  // nobody can silence is a line people learn to scroll past, including the
  // next one. `npm-cli.js` under node is none of those things.
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].filter(Boolean).filter(p => /npm-cli\.js$/.test(p) && fs.existsSync(p));

  let files = null;
  let why = 'npm-cli.js was not found next to ' + process.execPath;
  if (candidates.length) {
    const r = spawnSync(process.execPath, [candidates[0], 'pack', '--dry-run', '--json'],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9 });
    try { files = JSON.parse(r.stdout)[0].files.map(f => f.path.replace(/\\/g, '/')); }
    catch (e) { why = 'could not read `npm pack --dry-run --json` (exit ' + r.status + ')'; }
  }

  if (!files) {
    // NOT A PASS AND NOT A FAILURE. Nothing is wrong with the package; this
    // machine could not be asked what the package contains. The layer exits 2,
    // which is the runner's code for exactly that, and the difference between
    // it and a green tick is the whole subject of this project.
    unreachable = why;
    console.log('  ????  ' + 'the package could not be inspected'.padEnd(52) + why);
  } else {
    const FORBIDDEN = [/^test\//, /^\.github\//, /(^|\/)\.env/, /^node_modules\//,
      /^\.looks-clean\//, /\.local$/];
    const leaked = files.filter(f => FORBIDDEN.some(re => re.test(f)));
    check('the package ships nothing it should not', leaked.length === 0,
      leaked.length ? leaked.join(', ') : files.length + ' files');

    // And the control: a package that ships nothing at all also ships nothing
    // forbidden. What must be there has to be there.
    const REQUIRED = ['package.json', 'LICENSE', 'README.md', 'README.pl.md',
      'bin/looks-clean.mjs', 'src/scan.mjs', 'docs/demo.svg',
      'docs/reference.md', 'docs/reference.pl.md'];
    const absent = REQUIRED.filter(f => !files.includes(f));
    check('the package ships what it must', absent.length === 0,
      absent.length ? 'missing: ' + absent.join(', ') : REQUIRED.length + ' required files');
  }
}

// ---------------------------------------------------------------- 8. the badges
//
// A BADGE IS A CLAIM, AND THE SECOND ONE IS THE CLAIM THAT MATTERS.
//
// GitHub Actions has no amber. `npm test` exits 2 when a layer could not reach
// its material, and CI maps that onto a green job so the badge stays useful —
// which leaves a green badge standing over four known answers nobody checked.
// The static yellow badge beside it is what stops that being a lie, so it is
// held to the same standard as every other number on the page: it is re-derived
// by running the contract with no external material, exactly as CI does.
{
  const WORKFLOW = '.github/workflows/ci.yml';
  check('the CI workflow exists', fs.existsSync(path.join(ROOT, WORKFLOW)), WORKFLOW);

  // What the known-answer contract reports when it cannot reach the private
  // repositories — which is the state every CI run is in.
  const r = spawnSync(process.execPath, [path.join(HERE, 'known-answers.mjs')], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9,
    env: {
      ...process.env,
      LC_ODD: path.join(ROOT, 'no-such-checkout'),
      LC_WEB: path.join(ROOT, 'no-such-checkout'),
      LC_JAVA: path.join(ROOT, 'no-such-checkout'),
    },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = out.match(/(\d+) found \([^)]*\), (\d+) lost, (\d+) unreachable\s+\((\d+) answers\)/);
  check('the contract reports its CI state', !!m && r.status === 2,
    m ? m[3] + ' unreachable of ' + m[4] + ', exit ' + r.status : 'could not parse the summary');

  if (m) {
    const unreachable = m[3], total = m[4];
    for (const [file] of READMES) {
      const badges = [...text[file].matchAll(/\[!\[[^\]]*\]\(([^)]+)\)\]\(([^)]+)\)/g)];
      check(file + ' carries CI, npm and MIT badges', badges.length >= 3, badges.length + ' found');

      const wf = badges.find(b => /actions\/workflows\//.test(b[1]));
      check(file + ' badge names a real workflow',
        !!wf && wf[1].includes(path.basename(WORKFLOW)) && wf[1].includes('badge.svg'),
        wf ? wf[1].split('/actions/')[1] : 'no workflow badge');

      const npmBadge = badges.find(b => /img\.shields\.io\/npm\/v\/looks-clean/.test(b[1]));
      check(file + ' carries the npm version badge', !!npmBadge,
        npmBadge ? npmBadge[1] : 'no npm badge');

      const mit = badges.find(b => /license-MIT|badge\/license-MIT/i.test(b[1]) || /MIT/.test(b[0]));
      check(file + ' carries the MIT licence badge', !!mit,
        mit ? mit[1] : 'no MIT badge');
    }

    for (const [file] of REFERENCES) {
      const badges = [...text[file].matchAll(/\[!\[[^\]]*\]\(([^)]+)\)\]\(([^)]+)\)/g)];
      const wf = badges.find(b => /actions\/workflows\//.test(b[1]));
      check(file + ' badge names a real workflow',
        !!wf && wf[1].includes(path.basename(WORKFLOW)) && wf[1].includes('badge.svg'),
        wf ? wf[1].split('/actions/')[1] : 'no workflow badge');

      // The honest half: the numbers baked into the shields.io URL must be the
      // numbers the contract reports. Nothing else on this page is allowed to
      // be a remembered figure, and a badge is the most-read figure of all.
      const yellow = badges.find(b => /img\.shields\.io/.test(b[1]) && /yellow/.test(b[1]));
      if (!yellow) {
        check(file + ' carries the known-answer badge', false, 'no yellow shields.io badge');
      } else {
        const url = decodeURIComponent(yellow[1]);
        const ok = new RegExp('\\b' + unreachable + '\\b').test(url) &&
          new RegExp('\\b' + total + '\\b').test(url) && /yellow/.test(url);
        check(file + ' known-answer badge states the real numbers', ok,
          ok ? unreachable + ' of ' + total + ', yellow'
            : 'badge says ' + JSON.stringify(url.split('/badge/')[1] || url) +
              ', the contract says ' + unreachable + ' of ' + total);
        check(file + ' known-answer badge links to the contract',
          yellow[2].includes('known-answers.mjs'), yellow[2]);
      }
    }
  }
}

console.log('\n  ' + (failed ? failed + ' failed' : 'the pages agree with the tool'));
if (failed) {
  console.log('\n  The code is the fact and the README is the claim. Fix the claim, or fix');
  console.log('  the code and re-record — but a page of numbers that drifts away from what');
  console.log('  it describes is the defect this whole tool is about, written in prose.');
  process.exit(1);
}
if (unreachable) {
  console.log('');
  console.log('  One check could not be run on this machine, so it proves nothing:');
  console.log('  ' + unreachable);
  process.exit(2);
}
