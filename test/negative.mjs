// looks-clean — layer 3: what must NOT be reported.
//
// WHY A SUITE OF ITS OWN. Every other layer measures what the tool finds, and a
// rule can always find more by matching more. Each widening looks reasonable
// when it is written; the cost only shows up in somebody else's repository,
// where a report full of things that are not defects teaches the reader to stop
// opening it. This class of tool has a published precision of 18.1%, so the
// question is not whether it will produce noise but whether a particular kind
// of noise can come back after being removed.
//
// Every case below is a shape that LOOKS like a finding and is not. Two of them
// were real false positives during the build:
//
//   * a handler answering `{ known: false, value: null }` was reported as
//     swallowing the failure, because it never touches its error binding and
//     never logs. It hands the outcome to the caller, which is the better trace
//     and the one rule 2 quotes back as the convention.
//   * a whole file that answers `[]` on every failure was going to be reported
//     four times over. That is a decision about the layer, not a deviation
//     inside it, and a rule that fires there has an opinion of its own — which
//     is what every linter already has and what this one is trying not to be.
//
// THE CONTROLS ARE NOT OPTIONAL. A rule that matches nothing at all passes
// every negative test ever written. So the planted deviations must still be
// found in the same run, and a suite where the negatives pass and the controls
// fail is a broken tool, not a careful one.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { collectFiles, relFromRoot } from '../src/collect.mjs';
import { loadConfig } from '../src/config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const CLI = path.join(ROOT, 'bin', 'looks-clean.mjs');
const CONFIG = path.join(HERE, 'fixtures', 'golden.config.json');
const CLEAN = path.join(HERE, 'fixtures', 'clean');
const PLANTED = path.join(HERE, 'fixtures', 'project');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-neg-'));

let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log('  ' + (ok ? 'ok    ' : 'FAIL  ') + name.padEnd(50) + (detail || ''));
};

function scan(dir, extra = []) {
  const snap = path.join(TMP, 'run-' + Math.random().toString(36).slice(2) + '.json');
  const r = spawnSync(process.execPath,
    [CLI, 'scan', dir, ...extra, '--config', CONFIG, '--lang', 'en', '--verbose', '--json', snap],
    { encoding: 'utf8', maxBuffer: 1e9 });
  if (!fs.existsSync(snap)) {
    console.log('  FAIL  the scan of ' + dir + ' wrote no snapshot (exit ' + r.status + ')');
    console.log('        ' + String(r.stderr || r.stdout).trim().split(/[\r\n]+/).slice(-2).join(' | '));
    process.exitCode = 1;
    return null;
  }
  return {
    snap: JSON.parse(fs.readFileSync(snap, 'utf8')),
    out: (r.stdout || '') + (r.stderr || ''),
    status: r.status,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
  };
}

console.log('looks-clean — negatives: what must not be reported\n');

// ---------------------------------------------------------------- the clean tree
const clean = scan(CLEAN);
if (!clean) process.exit(1);

console.log('  a tree with nothing wrong in it');
check('the clean fixture produces no findings at all',
  clean.snap.findings.length === 0,
  clean.snap.findings.length
    ? clean.snap.findings.map(f => f.rule + ' ' + f.file + ':' + f.line).slice(0, 4).join('; ')
    : '0 of ' + (clean.snap.counts.handlers + clean.snap.counts.reads) + ' sites');

// Each file is one shape, and each must be silent for its OWN reason. A file
// that goes quiet for the wrong reason is a coincidence, and coincidences come
// undone.
const CASES = [
  ['service.js', 'handlers that carry the outcome',
    'must not be read as swallowing, nor as a default'],
  ['guarded.js', 'reads that all carry a deadline',
    'three spellings of a time limit, all recognised'],
  ['throwing.js', 'a layer with no deadlines anywhere',
    'a decision about the layer, not a deviation inside it'],
  ['uniform.js', 'a layer that always answers []',
    'no neighbour does it the other way, so there is nothing to deviate from'],
  ['alone.js', 'a read with no neighbours at all',
    'an absence of evidence, not a finding'],
  ['forwarded.js', 'handlers that pass the error on',
    'a shorthand property and an if (error) branch that uses the error'],
  ['snackbar.dart', 'a handler that shows the failure in a snack bar',
    'showSnackBar is a trace even when the catch binds _'],
];
for (const [file, what] of CASES) {
  const hits = clean.snap.findings.filter(f => f.file.endsWith(file));
  check(file + ' — ' + what, hits.length === 0,
    hits.length ? hits.map(h => h.rule + ':' + h.line).join(', ') : '');
}

// The silences must be ACCOUNTED FOR, not merely silent. A site nobody judged
// and a site judged fine must not look alike — which is this tool's whole
// subject, and the reason `alone.js` and `uniform.js` are separate cases.
check('the lonely read is passed over for want of neighbours',
  /alone\.js.*only 1 peer/.test(clean.out), '');
check('the uniform layer is passed over for want of a convention',
  /uniform\.js.*nothing to deviate from/.test(clean.out), '');
check('neither silence is left uncounted',
  /passed over for want of neighbours: \d/.test(clean.out) &&
  /every peer does it the same way[^\n]*: \d/.test(clean.out), '');

// An `if (error)` branch that never mentions `error` is still a swallower.
// Recognising the names in the condition as bindings must not treat the
// condition itself as a use of the failure.
{
  const ignoringDir = path.join(TMP, 'ignoring');
  fs.mkdirSync(ignoringDir, { recursive: true });
  fs.writeFileSync(path.join(ignoringDir, 'notes.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    closeEditor();\n" +
    "  }\n" +
    "}\n");
  const ignoring = scan(ignoringDir);
  const hit = ignoring && ignoring.snap.findings.find(f =>
    f.rule === 'swallowed' && f.file.endsWith('notes.js') && f.line === 3);
  check('an if (error) branch that ignores the error is still reported',
    !!hit, hit ? hit.file + ':' + hit.line : 'no swallowed finding on line 3');
}

// An if (error) branch that returns, redirects, throws, or responds has handled
// the failure even when it never names the error. The success branch
// `if (!error)` drops the error and must still be reported. Commented ignore
// catches, empty cleanup catches, and `.catch(() => {})` stay findings.
{
  const branchDir = path.join(TMP, 'error-branch-handled');
  fs.mkdirSync(branchDir, { recursive: true });
  fs.writeFileSync(path.join(branchDir, 'redirect.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    redirect('/error');\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'respond.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    return Response.json({ ok: false }, { status: 500 });\n" +
    "  }\n" +
    "  return Response.json({ ok: true });\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'return-null.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    return null;\n" +
    "  }\n" +
    "  return note;\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'throw.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    throw new Error('save failed');\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'success.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (!error) {\n" +
    "    closeEditor();\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'success-return.js'),
    "async function loadNote(id) {\n" +
    "  const { data, error } = await supabase.from('notes').select().eq('id', id);\n" +
    "  if (!error) {\n" +
    "    return data;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'ignore-catch.js'),
    "const fs = require('fs');\n" +
    "function readOptional(p) {\n" +
    "  try {\n" +
    "    return fs.readFileSync(p, 'utf8');\n" +
    "  } catch {\n" +
    "    /* ignore */\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'cleanup-catch.js'),
    "const fs = require('fs');\n" +
    "function readAndClose(p, handle) {\n" +
    "  try {\n" +
    "    return fs.readFileSync(p, 'utf8');\n" +
    "  } catch {\n" +
    "    handle.close();\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'empty-guard.js'),
    "function fetchItems(sb) {\n" +
    "  return sb.rpc('items').catch(() => {});\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'metrics-send.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    metrics.send('save-failed');\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'cache-json.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    cache.json('notes');\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'res-json.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    res.status(500).json({ ok: false });\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'nested-return.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    later(() => { return null; });\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'compound-success.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (ready && !error) {\n" +
    "    return note;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'error-not-ok.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (!error.ok) {\n" +
    "    return null;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'error-present.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (!(error == null)) {\n" +
    "    return null;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'negated-inequality.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (!(error != null)) {\n" +
    "    return note;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'optional-ok.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error && !error?.ok) {\n" +
    "    return null;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'bracket-ok.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error && !error['ok']) {\n" +
    "    return null;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'paren-null-and.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (ready && (error == null)) {\n" +
    "    return note;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'paren-null-left.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if ((error == null) && ready) {\n" +
    "    return note;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'nested-status.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    res.status(Number(code)).json({ ok: false });\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'optional-status.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    res?.status(500).json({ ok: false });\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'optional-json.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    res?.json({ ok: false });\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'nonnull-json.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    res!.json({ ok: false });\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'paren-negation.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (!(error)) {\n" +
    "    return note;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'nullable-compare.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error == nullable) {\n" +
    "    return null;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'null-success.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error == null) {\n" +
    "    return note;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'neg-nullable.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (!(error == nullable)) {\n" +
    "    return null;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'cast-null.ts'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error == null as any) {\n" +
    "    return note;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(branchDir, 'cast-null-paren.ts'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error === (null as any)) {\n" +
    "    return note;\n" +
    "  }\n" +
    "}\n");

  const branches = scan(branchDir);
  const branchFindings = branches ? branches.snap.findings : [];
  const swallowedIn = (file) => branchFindings.some(f => f.rule === 'swallowed' && f.file.endsWith(file));

  check('an if (error) branch that redirects is not flagged as swallowed',
    !!branches && !swallowedIn('redirect.js'),
    swallowedIn('redirect.js') ? 'flagged redirect.js' : '');
  check('an if (error) branch that responds with 500 is not flagged as swallowed',
    !!branches && !swallowedIn('respond.js'),
    swallowedIn('respond.js') ? 'flagged respond.js' : '');
  check('an if (error) branch that returns null is not flagged as swallowed',
    !!branches && !swallowedIn('return-null.js'),
    swallowedIn('return-null.js') ? 'flagged return-null.js' : '');
  check('an if (error) branch that throws is not flagged as swallowed',
    !!branches && !swallowedIn('throw.js'),
    swallowedIn('throw.js') ? 'flagged throw.js' : '');
  check('an if (!error) success branch that drops the error is still reported',
    !!branches && swallowedIn('success.js'),
    swallowedIn('success.js') ? 'success.js' : 'missed if (!error) in success.js');
  check('an if (!error) success branch that returns data is still reported',
    !!branches && swallowedIn('success-return.js'),
    swallowedIn('success-return.js') ? 'success-return.js' : 'missed if (!error) return in success-return.js');
  check('a commented ignore catch is still flagged as swallowed',
    !!branches && swallowedIn('ignore-catch.js'),
    swallowedIn('ignore-catch.js') ? 'ignore-catch.js' : 'missed ignore-catch.js');
  check('a cleanup catch that only closes a handle is not flagged as swallowed',
    !!branches && !swallowedIn('cleanup-catch.js'),
    swallowedIn('cleanup-catch.js') ? 'flagged cleanup-catch.js' : '');
  check('a .catch(() => {}) guard is still flagged as swallowed',
    !!branches && swallowedIn('empty-guard.js'),
    swallowedIn('empty-guard.js') ? 'empty-guard.js' : 'missed empty-guard.js');
  check('an if (error) branch that only calls metrics.send is still reported',
    !!branches && swallowedIn('metrics-send.js'),
    swallowedIn('metrics-send.js') ? 'metrics-send.js' : 'missed metrics-send.js');
  check('an if (error) branch that only calls cache.json is still reported',
    !!branches && swallowedIn('cache-json.js'),
    swallowedIn('cache-json.js') ? 'cache-json.js' : 'missed cache-json.js');
  check('an if (error) branch that writes res.status(500).json is not flagged as swallowed',
    !!branches && !swallowedIn('res-json.js'),
    swallowedIn('res-json.js') ? 'flagged res-json.js' : '');
  check('a return inside a nested callback does not hide a swallowed error branch',
    !!branches && swallowedIn('nested-return.js'),
    swallowedIn('nested-return.js') ? 'nested-return.js' : 'missed nested-return.js');
  check('an if (ready && !error) success branch that returns is still reported',
    !!branches && swallowedIn('compound-success.js'),
    swallowedIn('compound-success.js') ? 'compound-success.js' : 'missed compound-success.js');
  check('an if (!error.ok) branch that returns null is not flagged as swallowed',
    !!branches && !swallowedIn('error-not-ok.js'),
    swallowedIn('error-not-ok.js') ? 'flagged error-not-ok.js' : '');
  check('an if (!(error == null)) branch that returns null is not flagged as swallowed',
    !!branches && !swallowedIn('error-present.js'),
    swallowedIn('error-present.js') ? 'flagged error-present.js' : '');
  check('an if (!(error != null)) success branch that returns is still reported',
    !!branches && swallowedIn('negated-inequality.js'),
    swallowedIn('negated-inequality.js') ? 'negated-inequality.js' : 'missed negated-inequality.js');
  check('an if (error && !error?.ok) branch that returns null is not flagged as swallowed',
    !!branches && !swallowedIn('optional-ok.js'),
    swallowedIn('optional-ok.js') ? 'flagged optional-ok.js' : '');
  check('an if (error && !error[\'ok\']) branch that returns null is not flagged as swallowed',
    !!branches && !swallowedIn('bracket-ok.js'),
    swallowedIn('bracket-ok.js') ? 'flagged bracket-ok.js' : '');
  check('an if (ready && (error == null)) success branch that returns is still reported',
    !!branches && swallowedIn('paren-null-and.js'),
    swallowedIn('paren-null-and.js') ? 'paren-null-and.js' : 'missed paren-null-and.js');
  check('an if ((error == null) && ready) success branch that returns is still reported',
    !!branches && swallowedIn('paren-null-left.js'),
    swallowedIn('paren-null-left.js') ? 'paren-null-left.js' : 'missed paren-null-left.js');
  check('an if (error) branch that writes res.status(Number(code)).json is not flagged as swallowed',
    !!branches && !swallowedIn('nested-status.js'),
    swallowedIn('nested-status.js') ? 'flagged nested-status.js' : '');
  check('an if (error) branch that writes res?.status(500).json is not flagged as swallowed',
    !!branches && !swallowedIn('optional-status.js'),
    swallowedIn('optional-status.js') ? 'flagged optional-status.js' : '');
  check('an if (error) branch that writes res?.json is not flagged as swallowed',
    !!branches && !swallowedIn('optional-json.js'),
    swallowedIn('optional-json.js') ? 'flagged optional-json.js' : '');
  check('an if (error) branch that writes res!.json is not flagged as swallowed',
    !!branches && !swallowedIn('nonnull-json.js'),
    swallowedIn('nonnull-json.js') ? 'flagged nonnull-json.js' : '');
  check('an if (!(error)) success branch that returns is still reported',
    !!branches && swallowedIn('paren-negation.js'),
    swallowedIn('paren-negation.js') ? 'paren-negation.js' : 'missed paren-negation.js');
  check('an if (error == nullable) branch that returns null is not flagged as swallowed',
    !!branches && !swallowedIn('nullable-compare.js'),
    swallowedIn('nullable-compare.js') ? 'flagged nullable-compare.js' : '');
  check('an if (error == null) success branch that returns is still reported',
    !!branches && swallowedIn('null-success.js'),
    swallowedIn('null-success.js') ? 'null-success.js' : 'missed null-success.js');
  check('an if (!(error == nullable)) branch that returns null is not flagged as swallowed',
    !!branches && !swallowedIn('neg-nullable.js'),
    swallowedIn('neg-nullable.js') ? 'flagged neg-nullable.js' : '');
  check('an if (error == null as any) success branch that returns is still reported',
    !!branches && swallowedIn('cast-null.ts'),
    swallowedIn('cast-null.ts') ? 'cast-null.ts' : 'missed cast-null.ts');
  check('an if (error === (null as any)) success branch that returns is still reported',
    !!branches && swallowedIn('cast-null-paren.ts'),
    swallowedIn('cast-null-paren.ts') ? 'cast-null-paren.ts' : 'missed cast-null-paren.ts');
}

// A declaration, a Dart named-argument label, or an unrelated variable spelled
// `error` is not a read of the failure. A real read of `result.error` is.
{
  const edgeDir = path.join(TMP, 'edges');
  fs.mkdirSync(edgeDir, { recursive: true });

  fs.writeFileSync(path.join(edgeDir, 'shadow.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    const error = 'x';\n" +
    "    closeEditor();\n" +
    "  }\n" +
    "}\n");
  const shadow = scan(path.join(edgeDir));
  const shadowHit = shadow && shadow.snap.findings.find(f =>
    f.rule === 'swallowed' && f.file.endsWith('shadow.js') && f.line === 3);
  check('an if (error) branch that only declares error is still reported',
    !!shadowHit, shadowHit ? shadowHit.file + ':' + shadowHit.line : 'no swallowed finding on line 3');

  fs.writeFileSync(path.join(edgeDir, 'label.dart'),
    "Future<void> saveNote(String id) async {\n" +
    "  final error = await supabase.from('notes').insert({'id': id});\n" +
    "  if (error != null) {\n" +
    "    show(error: 'oops');\n" +
    "  }\n" +
    "}\n");
  const labelled = scan(edgeDir);
  const labelHit = labelled && labelled.snap.findings.find(f =>
    f.rule === 'swallowed' && f.file.endsWith('label.dart') && f.line === 3);
  check('a Dart named-argument label is not a read of the error',
    !!labelHit, labelHit ? labelHit.file + ':' + labelHit.line : 'no swallowed finding on line 3');

  fs.writeFileSync(path.join(edgeDir, 'member-read.js'),
    "async function saveNote(note) {\n" +
    "  const result = await supabase.from('notes').insert(note);\n" +
    "  if (result.error) {\n" +
    "    return Response.json(result.error);\n" +
    "  }\n" +
    "  return Response.json(result);\n" +
    "}\n");
  fs.writeFileSync(path.join(edgeDir, 'member-ignore.js'),
    "async function saveNote(note) {\n" +
    "  const result = await supabase.from('notes').insert(note);\n" +
    "  if (result.error) {\n" +
    "    const x = error;\n" +
    "  }\n" +
    "}\n");
  const members = scan(edgeDir);
  const memberReadHits = members ? members.snap.findings.filter(f =>
    f.file.endsWith('member-read.js')) : [];
  check('an if (result.error) branch that returns result.error is clean',
    members && memberReadHits.length === 0,
    memberReadHits.length ? memberReadHits.map(h => h.rule + ':' + h.line).join(', ') : '');
  const memberIgnoreHit = members && members.snap.findings.find(f =>
    f.rule === 'swallowed' && f.file.endsWith('member-ignore.js') && f.line === 3);
  check('an if (result.error) branch that only mentions error is still reported',
    !!memberIgnoreHit,
    memberIgnoreHit ? memberIgnoreHit.file + ':' + memberIgnoreHit.line : 'no swallowed finding on line 3');

  fs.writeFileSync(path.join(edgeDir, 'array-pattern.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    const [error] = xs;\n" +
    "    closeEditor();\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(edgeDir, 'renamed-pattern.js'),
    "async function saveNote(note) {\n" +
    "  const { error } = await supabase.from('notes').insert(note);\n" +
    "  if (error) {\n" +
    "    const { code: error } = other;\n" +
    "    closeEditor();\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(edgeDir, 'lambda.java'),
    "import java.nio.file.Files;\n" +
    "import java.nio.file.Path;\n" +
    "class Save {\n" +
    "  void saveNote(Path file) throws Exception {\n" +
    "    String error = Files.readString(file);\n" +
    "    if (error != null) {\n" +
    "      Runnable r = error -> close();\n" +
    "    }\n" +
    "  }\n" +
    "  void close() {}\n" +
    "}\n");
  fs.writeFileSync(path.join(edgeDir, 'dart-store.dart'),
    "Future<void> saveNote(String id) async {\n" +
    "  final error = await supabase.from('notes').insert({'id': id});\n" +
    "  if (error != null) {\n" +
    "    final x = 1, saved = error;\n" +
    "  }\n" +
    "}\n");
  fs.writeFileSync(path.join(edgeDir, 'family.js'),
    "async function saveNote(note) {\n" +
    "  const result = await supabase.from('notes').insert(note);\n" +
    "  const results = await fetch('/tmp');\n" +
    "  if (result.error) {\n" +
    "    closeEditor();\n" +
    "  }\n" +
    "}\n");
  const more = scan(edgeDir);
  const arrayHit = more && more.snap.findings.find(f =>
    f.rule === 'swallowed' && f.file.endsWith('array-pattern.js') && f.line === 3);
  check('an if (error) branch that only binds [error] is still reported',
    !!arrayHit, arrayHit ? arrayHit.file + ':' + arrayHit.line : 'no swallowed finding on line 3');
  const renameHit = more && more.snap.findings.find(f =>
    f.rule === 'swallowed' && f.file.endsWith('renamed-pattern.js') && f.line === 3);
  check('an if (error) branch that only binds { code: error } is still reported',
    !!renameHit, renameHit ? renameHit.file + ':' + renameHit.line : 'no swallowed finding on line 3');
  const lambdaHit = more && more.snap.findings.find(f =>
    f.rule === 'swallowed' && f.file.endsWith('lambda.java') && f.line === 6);
  check('a Java lambda parameter named error is not a read of the failure',
    !!lambdaHit, lambdaHit ? lambdaHit.file + ':' + lambdaHit.line : 'no swallowed finding on line 6');
  const dartStoreHits = more ? more.snap.findings.filter(f =>
    f.file.endsWith('dart-store.dart')) : [];
  check('a Dart initializer that stores the error is a use of the failure',
    more && dartStoreHits.length === 0,
    dartStoreHits.length ? dartStoreHits.map(h => h.rule + ':' + h.line).join(', ') : '');
  const familyHit = more && more.snap.findings.find(f =>
    f.rule === 'swallowed' && f.file.endsWith('family.js') && f.line === 4);
  check('if (result.error) stays with the read that introduced result',
    !!(familyHit && familyHit.meta && familyHit.meta.family === 'supabase'),
    familyHit ? familyHit.file + ':' + familyHit.line + ' family ' + familyHit.meta.family
      : 'no swallowed finding on line 4');
}

// A test file, a protocol conformance suite and a benchmark script are not
// production layers. Their fetch calls are shaped by the case under test or by
// the measurement, so a missing deadline beside neighbours that have one is
// not a deviation. The same shape in production source is still a finding:
// silencing the false alarm must not silence the real case next to it.
//
// The scan pins excludeDefaults off, the same way the rest of this layer does,
// so the files are actually read. A default run already skips `test/`; the
// question here is whether `no-timeout` still reports a site it has opened.
{
  const mixedFetches =
    "async function withLimit(url) {\n" +
    "  return fetch(url, { signal: AbortSignal.timeout(8000) });\n" +
    "}\n" +
    "async function alsoLimited(url) {\n" +
    "  return fetch(url, { signal: AbortSignal.timeout(8000) });\n" +
    "}\n" +
    "async function stillLimited(url) {\n" +
    "  return fetch(url, { signal: AbortSignal.timeout(8000) });\n" +
    "}\n" +
    "async function bare(url) {\n" +
    "  return fetch(url);\n" +
    "}\n";

  const nonProdDir = path.join(TMP, 'nonprod');
  for (const rel of [
    'src/client.js',
    'test/http.js',
    'conformance/protocol.js',
    'benchmark/run.js',
    'test-suite/protocol.js',
    'api-test-suite/client.js',
    'conformance-test-suites/check.js',
  ]) {
    const abs = path.join(nonProdDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, mixedFetches);
  }

  const nonProd = scan(nonProdDir);
  const timeoutHits = nonProd
    ? nonProd.snap.findings.filter(f => f.rule === 'no-timeout')
    : [];
  const hitIn = file => timeoutHits.some(f => f.file.replace(/\\/g, '/').endsWith(file));

  check('no-timeout still fires on a production fetch with no deadline',
    !!nonProd && hitIn('src/client.js'),
    hitIn('src/client.js') ? 'src/client.js' : 'no no-timeout finding in src/client.js');
  check('no-timeout does not flag a test file',
    !!nonProd && !hitIn('test/http.js'),
    hitIn('test/http.js') ? 'flagged test/http.js' : '');
  check('no-timeout does not flag a conformance suite',
    !!nonProd && !hitIn('conformance/protocol.js'),
    hitIn('conformance/protocol.js') ? 'flagged conformance/protocol.js' : '');
  check('no-timeout does not flag a benchmark script',
    !!nonProd && !hitIn('benchmark/run.js'),
    hitIn('benchmark/run.js') ? 'flagged benchmark/run.js' : '');
  check('no-timeout does not flag a test-suite directory',
    !!nonProd && !hitIn('test-suite/protocol.js'),
    hitIn('test-suite/protocol.js') ? 'flagged test-suite/protocol.js' : '');
  check('no-timeout does not flag a *-test-suite directory',
    !!nonProd && !hitIn('api-test-suite/client.js'),
    hitIn('api-test-suite/client.js') ? 'flagged api-test-suite/client.js' : '');
  check('no-timeout does not flag a *-test-suites directory',
    !!nonProd && !hitIn('conformance-test-suites/check.js'),
    hitIn('conformance-test-suites/check.js') ? 'flagged conformance-test-suites/check.js' : '');

  // File paths are stored relative to the scan root. Scanning the conformance
  // directory itself must stay silent: the directory name is no longer a
  // segment of `protocol.js`, and that must not put the suite back into the
  // production population.
  const conformanceRoot = scan(path.join(nonProdDir, 'conformance'));
  const conformanceRootHits = conformanceRoot
    ? conformanceRoot.snap.findings.filter(f => f.rule === 'no-timeout')
    : [];
  check('no-timeout does not flag a conformance suite scanned as the root',
    !!conformanceRoot && conformanceRootHits.length === 0,
    conformanceRootHits.length
      ? conformanceRootHits.map(f => f.file + ':' + f.line).join(', ')
      : '');
}

// An explicit fallback inside a catch block itself — returning a value,
// assigning the same variable written in try, or continuing a loop — is not a
// silent swallow. Bare return, writing an unrelated variable, empty catch with
// a fallback after the block, .catch() callbacks, cleanup calls, and
// default-on-error on ambiguous values must all keep firing.
{
  const fallbackDir = path.join(TMP, 'swallowed-fallback');
  fs.mkdirSync(fallbackDir, { recursive: true });

  fs.writeFileSync(path.join(fallbackDir, 'return-expr.js'),
    "const fs = require('fs');\n" +
    "function readSetting(p, fallback) {\n" +
    "  try {\n" +
    "    return JSON.parse(fs.readFileSync(p, 'utf8'));\n" +
    "  } catch {\n" +
    "    return fallback;\n" +
    "  }\n" +
    "}\n");

  fs.writeFileSync(path.join(fallbackDir, 'assign-try-var.js'),
    "const fs = require('fs');\n" +
    "function resolveHost(p, fallback) {\n" +
    "  let resolved = null;\n" +
    "  try {\n" +
    "    resolved = fs.readFileSync(p, 'utf8').trim();\n" +
    "  } catch {\n" +
    "    resolved = fallback;\n" +
    "  }\n" +
    "  return resolved;\n" +
    "}\n");

  fs.writeFileSync(path.join(fallbackDir, 'continue-loop.js'),
    "const fs = require('fs');\n" +
    "function firstReadable(paths) {\n" +
    "  for (const p of paths) {\n" +
    "    try {\n" +
    "      return fs.readFileSync(p, 'utf8');\n" +
    "    } catch {\n" +
    "      continue;\n" +
    "    }\n" +
    "  }\n" +
    "  return null;\n" +
    "}\n");

  fs.writeFileSync(path.join(fallbackDir, 'bare-return.js'),
    "const fs = require('fs');\n" +
    "function loadOrStop(p, applyConfig) {\n" +
    "  try {\n" +
    "    applyConfig(fs.readFileSync(p, 'utf8'));\n" +
    "  } catch {\n" +
    "    return;\n" +
    "  }\n" +
    "}\n");

  fs.writeFileSync(path.join(fallbackDir, 'unrelated-assign.js'),
    "const fs = require('fs');\n" +
    "function readWithUnrelatedWrite(p) {\n" +
    "  let resolved = null;\n" +
    "  let touched = false;\n" +
    "  try {\n" +
    "    resolved = fs.readFileSync(p, 'utf8');\n" +
    "  } catch {\n" +
    "    touched = true;\n" +
    "  }\n" +
    "  return { resolved, touched };\n" +
    "}\n");

  fs.writeFileSync(path.join(fallbackDir, 'empty-then-null.js'),
    "const fs = require('fs');\n" +
    "function readOptional(p) {\n" +
    "  try {\n" +
    "    return JSON.parse(fs.readFileSync(p, 'utf8'));\n" +
    "  } catch {\n" +
    "    /* ignore */\n" +
    "  }\n" +
    "  return null;\n" +
    "}\n");

  fs.writeFileSync(path.join(fallbackDir, 'promise-catch.js'),
    "function fetchItems(sb) {\n" +
    "  return sb.rpc('items').catch(() => []);\n" +
    "}\n");

  fs.writeFileSync(path.join(fallbackDir, 'cleanup-call.js'),
    "const fs = require('fs');\n" +
    "function readAndClose(p, handle) {\n" +
    "  try {\n" +
    "    return fs.readFileSync(p, 'utf8');\n" +
    "  } catch {\n" +
    "    handle.close();\n" +
    "  }\n" +
    "}\n");

  fs.writeFileSync(path.join(fallbackDir, 'nested-catch-fallback.js'),
    "const fs = require('fs');\n" +
    "function readAndClose(p, handle, fallback) {\n" +
    "  try {\n" +
    "    return fs.readFileSync(p, 'utf8');\n" +
    "  } catch {\n" +
    "    try {\n" +
    "      handle.close();\n" +
    "    } catch {\n" +
    "      return fallback;\n" +
    "    }\n" +
    "  }\n" +
    "}\n");

  fs.writeFileSync(path.join(fallbackDir, 'default-on-error-guard.js'),
    "const fs = require('fs');\n" +
    "function readA(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { throw e; } }\n" +
    "function readB(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { throw e; } }\n" +
    "function readC(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { throw e; } }\n" +
    "function readD(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return []; } }\n");

  const fb = scan(fallbackDir);
  const findings = fb ? fb.snap.findings : [];
  const hasRule = (rule, file) => findings.some(f => f.rule === rule && f.file.endsWith(file));

  check('catch with explicit return expression is not flagged as swallowed',
    !!fb && !hasRule('swallowed', 'return-expr.js'),
    hasRule('swallowed', 'return-expr.js') ? 'flagged return-expr.js' : '');
  check('catch assigning the same variable written in try is not flagged as swallowed',
    !!fb && !hasRule('swallowed', 'assign-try-var.js'),
    hasRule('swallowed', 'assign-try-var.js') ? 'flagged assign-try-var.js' : '');
  check('catch with continue is not flagged as swallowed',
    !!fb && !hasRule('swallowed', 'continue-loop.js'),
    hasRule('swallowed', 'continue-loop.js') ? 'flagged continue-loop.js' : '');

  check('catch with bare return is still flagged as swallowed',
    !!fb && hasRule('swallowed', 'bare-return.js'),
    hasRule('swallowed', 'bare-return.js') ? 'bare-return.js' : 'missed bare-return.js');
  check('catch assigning an unrelated variable is still flagged as swallowed',
    !!fb && hasRule('swallowed', 'unrelated-assign.js'),
    hasRule('swallowed', 'unrelated-assign.js') ? 'unrelated-assign.js' : 'missed unrelated-assign.js');
  check('empty catch followed by return null is still flagged as swallowed',
    !!fb && hasRule('swallowed', 'empty-then-null.js'),
    hasRule('swallowed', 'empty-then-null.js') ? 'empty-then-null.js' : 'missed empty-then-null.js');
  check('promise .catch(() => []) is still flagged as swallowed',
    !!fb && hasRule('swallowed', 'promise-catch.js'),
    hasRule('swallowed', 'promise-catch.js') ? 'promise-catch.js' : 'missed promise-catch.js');
  check('catch with only a cleanup call is not flagged as swallowed',
    !!fb && !hasRule('swallowed', 'cleanup-call.js'),
    hasRule('swallowed', 'cleanup-call.js') ? 'flagged cleanup-call.js' : '');
  check('outer catch whose nested catch returns a fallback is still flagged as swallowed',
    !!fb && findings.some(f => f.rule === 'swallowed' &&
      f.file.endsWith('nested-catch-fallback.js') && f.line === 5),
    findings.some(f => f.rule === 'swallowed' &&
      f.file.endsWith('nested-catch-fallback.js') && f.line === 5)
      ? 'nested-catch-fallback.js:5'
      : 'missed outer catch in nested-catch-fallback.js');
  check('default-on-error still fires on catch returning [] beside distinguishing peers',
    !!fb && hasRule('default-on-error', 'default-on-error-guard.js'),
    hasRule('default-on-error', 'default-on-error-guard.js')
      ? 'default-on-error-guard.js' : 'missed default-on-error on []');
}

// Declaration files and type-only import() are not runtime reads. Paired with
// a real minority runtime fetch() that still has to be caught.
{
  const dtsDir = path.join(TMP, 'declaration-files');
  fs.mkdirSync(dtsDir, { recursive: true });
  fs.writeFileSync(path.join(dtsDir, 'api.d.ts'),
    'export type Foo = import("./bar").Foo;\n' +
    'export type Bar = typeof import("./mod");\n' +
    'declare function load(): Promise<import("./pkg").Thing>;\n');
  fs.writeFileSync(path.join(dtsDir, 'api.d.mts'),
    'export type Foo = import("./bar").Foo;\n');
  fs.writeFileSync(path.join(dtsDir, 'api.d.cts'),
    'export type Foo = import("./bar").Foo;\n');
  fs.writeFileSync(path.join(dtsDir, 'foo.D.TS'),
    'export type Foo = import("./bar").Foo;\n');
  const dts = scan(dtsDir);
  check('declaration files produce 0 findings',
    !!dts && dts.snap.findings.length === 0,
    dts ? dts.snap.findings.map(f => f.rule + ' ' + f.file + ':' + f.line).join('; ') || '0 findings' : 'no snapshot');
  check('declaration files contribute 0 runtime reads',
    !!dts && dts.snap.counts.reads === 0,
    dts ? dts.snap.counts.reads + ' reads, ' + dts.snap.counts.files + ' files' : 'no snapshot');

  const typeDir = path.join(TMP, 'type-only-import');
  fs.mkdirSync(typeDir, { recursive: true });
  fs.writeFileSync(path.join(typeDir, 'mod.ts'),
    'export type X = typeof import("node:worker_threads");\n' +
    'export type A = import("./a").A;\n' +
    'export async function loadD() {\n' +
    '  return Promise.race([fetch("/d"), new Promise((_, rej) => setTimeout(() => rej(new Error("t")), 1000))]);\n' +
    '}\n' +
    'export async function loadE() {\n' +
    '  return Promise.race([fetch("/e"), new Promise((_, rej) => setTimeout(() => rej(new Error("t")), 1000))]);\n' +
    '}\n' +
    'export async function loadF() {\n' +
    '  return Promise.race([fetch("/f"), new Promise((_, rej) => setTimeout(() => rej(new Error("t")), 1000))]);\n' +
    '}\n' +
    'export async function loadG() {\n' +
    '  return Promise.race([fetch("/g"), new Promise((_, rej) => setTimeout(() => rej(new Error("t")), 1000))]);\n' +
    '}\n' +
    'export async function loadH() {\n' +
    '  return Promise.race([fetch("/h"), new Promise((_, rej) => setTimeout(() => rej(new Error("t")), 1000))]);\n' +
    '}\n' +
    'export async function loadI() { return fetch("/i"); }\n');
  const typed = scan(typeDir);
  const typeHits = typed ? typed.snap.findings.filter(f => f.line <= 2) : [];
  check('type X = typeof import("node:worker_threads") in .ts produces 0 findings',
    !!typed && typeHits.length === 0 && typed.snap.findings.every(f => f.line > 2),
    typeHits.length ? typeHits.map(f => f.rule + ':' + f.line).join(', ') : '0 type-position findings');
  const runtimeHit = typed && typed.snap.findings.find(f =>
    f.rule === 'no-timeout' && f.file.endsWith('mod.ts'));
  check('a minority runtime fetch() without timeout is still reported',
    !!runtimeHit, runtimeHit ? runtimeHit.file + ':' + runtimeHit.line : 'missed runtime fetch');
}

// no-timeout may only flag a strict minority: odd > 0 && safe > 0 && odd < safe.
{
  const bunDir = path.join(TMP, 'timeout-180');
  fs.mkdirSync(bunDir, { recursive: true });
  let bunSrc = 'async function safe0(url) { return fetch(url, { signal: AbortSignal.timeout(1000) }); }\n';
  for (let i = 0; i < 179; i++)
    bunSrc += 'async function odd' + i + '(url) { return fetch(url); }\n';
  fs.writeFileSync(path.join(bunDir, 'net.js'), bunSrc);
  const bun = scan(bunDir);
  const bunHits = bun ? bun.snap.findings.filter(f => f.rule === 'no-timeout') : [];
  check('peers=180, safe=1, odd=179 produce 0 no-timeout findings',
    !!bun && bunHits.length === 0,
    bunHits.length ? bunHits.length + ' findings' : '0 findings');

  const tieDir = path.join(TMP, 'timeout-tie');
  fs.mkdirSync(tieDir, { recursive: true });
  let tieSrc = '';
  for (let i = 0; i < 5; i++)
    tieSrc += 'async function safe' + i + '(url) { return fetch(url, { signal: AbortSignal.timeout(1000) }); }\n';
  for (let i = 0; i < 5; i++)
    tieSrc += 'async function odd' + i + '(url) { return fetch(url); }\n';
  fs.writeFileSync(path.join(tieDir, 'net.js'), tieSrc);
  const tie = scan(tieDir);
  const tieHits = tie ? tie.snap.findings.filter(f => f.rule === 'no-timeout') : [];
  check('peers=10, safe=5, odd=5 (50/50 tie) produce 0 no-timeout findings',
    !!tie && tieHits.length === 0,
    tieHits.length ? tieHits.length + ' findings' : '0 findings');

  const minorityDir = path.join(TMP, 'timeout-minority');
  fs.mkdirSync(minorityDir, { recursive: true });
  let minoritySrc = '';
  for (let i = 0; i < 9; i++)
    minoritySrc += 'async function safe' + i + '(url) { return fetch(url, { signal: AbortSignal.timeout(1000) }); }\n';
  minoritySrc += 'async function odd0(url) { return fetch(url); }\n';
  fs.writeFileSync(path.join(minorityDir, 'net.js'), minoritySrc);
  const minority = scan(minorityDir);
  const minorityHits = minority ? minority.snap.findings.filter(f => f.rule === 'no-timeout') : [];
  check('peers=10, safe=9, odd=1 produce 1 no-timeout finding and exit 1',
    minorityHits.length === 1 && !!minority && minority.status === 1,
    minorityHits.length + ' findings, exit ' + (minority ? minority.status : 'none'));
}

// Cleanup/compat catches are respected only narrowly. Excuse comments and
// bare catch {} around JSON.parse / readFile stay findings. alone=true is
// ranked and printed apart from peer-contrast findings.
{
  const quietDir = path.join(TMP, 'deliberate-catch');
  fs.mkdirSync(quietDir, { recursive: true });
  fs.writeFileSync(path.join(quietDir, 'optional.js'),
    "const fs = require('fs');\n" +
    "function readOptional(p) {\n" +
    "  try { return fs.readFileSync(p, 'utf8'); }\n" +
    "  catch { /* intentional: missing file is fine */ }\n" +
    "  return '';\n" +
    "}\n" +
    "function parseJson(s) {\n" +
    "  try { return JSON.parse(s); }\n" +
    "  catch {}\n" +
    "}\n");
  fs.writeFileSync(path.join(quietDir, 'exists.js'),
    "const fs = require('fs');\n" +
    "function existsSync(p) {\n" +
    "  try { fs.accessSync(p); return true; }\n" +
    "  catch { return false; }\n" +
    "}\n");
  fs.writeFileSync(path.join(quietDir, 'cleanup.js'),
    "function drop(handle) {\n" +
    "  try { handle.read(); }\n" +
    "  catch { handle.close(); }\n" +
    "}\n" +
    "function halt(ctrl) {\n" +
    "  try { ctrl.run(); }\n" +
    "  catch { ctrl.abort(); }\n" +
    "}\n");
  fs.writeFileSync(path.join(quietDir, 'ignore.js'),
    "const fs = require('fs');\n" +
    "function readIgnore(p) {\n" +
    "  try { return fs.readFileSync(p, 'utf8'); }\n" +
    "  catch { /* ignore */ }\n" +
    "  return '';\n" +
    "}\n");
  const quiet = scan(quietDir);
  const swallowedQuiet = quiet ? quiet.snap.findings.filter(f => f.rule === 'swallowed') : [];
  check('a catch commented intentional is still flagged as swallowed',
    swallowedQuiet.some(f => f.file.endsWith('optional.js')),
    swallowedQuiet.some(f => f.file.endsWith('optional.js')) ? 'optional.js' : 'missed optional.js');
  check('a bare catch {} around JSON.parse is still flagged as swallowed',
    swallowedQuiet.filter(f => f.file.endsWith('optional.js')).length >= 2,
    swallowedQuiet.filter(f => f.file.endsWith('optional.js')).length + ' findings in optional.js');
  check('an existsSync shim that returns false is not flagged as swallowed',
    !!quiet && !swallowedQuiet.some(f => f.file.endsWith('exists.js')),
    swallowedQuiet.some(f => f.file.endsWith('exists.js')) ? 'flagged exists.js' : 'exists.js quiet');
  check('close/abort cleanup catches are not flagged as swallowed',
    !!quiet && !swallowedQuiet.some(f => f.file.endsWith('cleanup.js')),
    swallowedQuiet.some(f => f.file.endsWith('cleanup.js')) ? 'flagged cleanup.js' : 'cleanup.js quiet');
  check('a catch commented only ignore is still flagged as swallowed',
    swallowedQuiet.some(f => f.file.endsWith('ignore.js')),
    swallowedQuiet.some(f => f.file.endsWith('ignore.js')) ? 'ignore.js' : 'missed ignore.js');
  const ignoreFinding = swallowedQuiet.find(f => f.file.endsWith('ignore.js'));
  check('an alone swallowed finding is marked peers 0/0',
    !!ignoreFinding && ignoreFinding.detail && ignoreFinding.detail.alone === true &&
      ignoreFinding.meta && ignoreFinding.meta.peers === 0,
    ignoreFinding ? 'alone=' + String(ignoreFinding.detail && ignoreFinding.detail.alone) +
      ' peers=' + String(ignoreFinding.meta && ignoreFinding.meta.peers) : 'no ignore finding');
  check('alone observations are printed apart from peer-contrast findings',
    !!quiet && /OBSERVATIONS — swallowed handlers with no neighbours compared \(peers 0\/0\)/.test(quiet.out),
    quiet && /OBSERVATIONS/.test(quiet.out) ? 'heading present' : 'missing alone heading');
  if (quiet && ignoreFinding) {
    const peerHit = quiet.snap.findings.find(f => f.rule !== 'swallowed' || !(f.detail && f.detail.alone));
    if (peerHit && ignoreFinding.score !== undefined && peerHit.score !== undefined) {
      check('alone=true ranks below a peer-contrast finding',
        ignoreFinding.score <= peerHit.score,
        'alone=' + ignoreFinding.score + ' peer=' + peerHit.score);
    }
  }
}

// Windows / PowerShell 5.1: BOM, CRLF, case, slashes, symlinks, sort.
{
  const winDir = path.join(TMP, 'windows-paths');
  fs.mkdirSync(path.join(winDir, 'sub'), { recursive: true });
  const crlf = 'async function safe0(url) {\r\n  return fetch(url, { signal: AbortSignal.timeout(1000) });\r\n}\r\n' +
    'async function safe1(url) {\r\n  return fetch(url, { signal: AbortSignal.timeout(1000) });\r\n}\r\n' +
    'async function safe2(url) {\r\n  return fetch(url, { signal: AbortSignal.timeout(1000) });\r\n}\r\n' +
    'async function odd0(url) {\r\n  return fetch(url);\r\n}\r\n';
  fs.writeFileSync(path.join(winDir, 'sub', 'net.js'), '\uFEFF' + crlf);
  fs.writeFileSync(path.join(winDir, 'aaa.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(winDir, 'zzz.js'), 'export const z = 1;\n');
  fs.writeFileSync(path.join(winDir, 'foo.D.TS'), 'export type X = typeof import("node:worker_threads");\n');
  try {
    fs.symlinkSync(path.join(winDir, 'sub', 'net.js'), path.join(winDir, 'link.js'));
  } catch {
    // looks-clean: ok — a host that cannot create a symlink still has to run the rest of this case
  }
  const win = scan(winDir);
  const winHit = win && win.snap.findings.find(f => f.rule === 'no-timeout');
  check('a BOM + CRLF file still reports the minority fetch on the right line',
    !!winHit && winHit.line === 11,
    winHit ? winHit.file + ':' + winHit.line : 'missed CRLF finding');
  check('finding paths use forward slashes and no leading ./',
    !!winHit && !winHit.file.includes('\\') && !winHit.file.startsWith('./') &&
      winHit.file.replace(/\\/g, '/') === winHit.file,
    winHit ? winHit.file : 'no finding');
  check('a symlink to a source file is not read as a second copy',
    !!win && win.snap.counts.files === 3,
    win ? win.snap.counts.files + ' files' : 'no snapshot');

  const cfg = loadConfig(['--config', CONFIG], winDir);
  const collected = collectFiles(winDir, cfg);
  const names = collected.script.map(f => relFromRoot(winDir, f));
  check('Windows-path unit: relative paths use / and no ./',
    names.every(n => !n.includes('\\') && !n.startsWith('./') && n === n.replace(/\\/g, '/')),
    names.join(', '));
  check('Windows-path unit: collected files are sorted',
    names.join('|') === names.slice().sort((a, b) => a.localeCompare(b)).join('|'),
    names.join(', '));
  check('Windows-path unit: foo.D.TS is treated as a declaration file',
    !names.some(n => n.toLowerCase().endsWith('.d.ts')),
    names.join(', '));
}

// Default exclusions must not treat an ancestor or scan root named Test/Build
// as `test/` or `build/`. Declaration files stay excluded case-insensitively.
{
  const parent = path.join(TMP, 'Test', 'Build');
  const proj = path.join(parent, 'app');
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'Build'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'test'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src', 'a.js'), 'export const n = 1;\n');
  fs.writeFileSync(path.join(proj, 'Build', 'keep.js'), 'export const b = 1;\n');
  fs.writeFileSync(path.join(proj, 'test', 'skip.js'), 'export const t = 1;\n');
  fs.writeFileSync(path.join(proj, 'src', 'api.D.TS'), 'export type X = string;\n');
  const cfg = loadConfig([], proj);
  const collected = collectFiles(proj, cfg);
  const names = collected.script.map(f => relFromRoot(proj, f));
  check('a scan root under ancestors named Test and Build still reads source files',
    names.includes('src/a.js'),
    names.join(', ') || 'no files');
  check('a source directory named Build is not treated as build/',
    names.includes('Build/keep.js'),
    names.join(', ') || 'no files');
  check('a relative test/ directory is still excluded',
    !names.includes('test/skip.js'),
    names.join(', '));
  check('api.D.TS stays excluded under the default declaration patterns',
    !names.some(n => n.toLowerCase().endsWith('.d.ts')),
    names.join(', '));
}

// Returning false is an existsSync shim only when the function is existsSync
// AND the guarded call is accessSync/statSync/lstatSync.
{
  const statDir = path.join(TMP, 'stat-false');
  fs.mkdirSync(statDir, { recursive: true });
  fs.writeFileSync(path.join(statDir, 'meta.js'),
    "const fs = require('fs');\n" +
    "function readMeta(p) {\n" +
    "  try { return fs.statSync(p); }\n" +
    "  catch { return false; }\n" +
    "}\n" +
    "function existsSync(p) {\n" +
    "  try { return fs.readFileSync(p, 'utf8'); }\n" +
    "  catch { return false; }\n" +
    "}\n");
  const stat = scan(statDir);
  const swallowedStat = stat ? stat.snap.findings.filter(f => f.rule === 'swallowed') : [];
  check('a statSync catch that returns false is still flagged as swallowed',
    swallowedStat.some(f => f.file.endsWith('meta.js') && f.line === 4),
    swallowedStat.some(f => f.file.endsWith('meta.js') && f.line === 4) ? 'meta.js:4' : 'missed readMeta');
  check('existsSync that catches readFileSync and returns false is still flagged',
    swallowedStat.some(f => f.file.endsWith('meta.js') && f.line === 8),
    swallowedStat.some(f => f.file.endsWith('meta.js') && f.line === 8) ? 'meta.js:8' : 'missed existsSync/readFile');
}

// Qualified CommonJS shims keep the assignment target as the function name.
{
  const qualDir = path.join(TMP, 'exists-qualified');
  fs.mkdirSync(qualDir, { recursive: true });
  fs.writeFileSync(path.join(qualDir, 'exports-exists.js'),
    "const fs = require('fs');\n" +
    "exports.existsSync = function (p) {\n" +
    "  try { fs.accessSync(p); return true; }\n" +
    "  catch { return false; }\n" +
    "};\n");
  fs.writeFileSync(path.join(qualDir, 'module-exists.js'),
    "const fs = require('fs');\n" +
    "module.exports.existsSync = function (p) {\n" +
    "  try { fs.statSync(p); return true; }\n" +
    "  catch { return false; }\n" +
    "};\n");
  fs.writeFileSync(path.join(qualDir, 'exports-read.js'),
    "const fs = require('fs');\n" +
    "exports.existsSync = function (p) {\n" +
    "  try { return fs.readFileSync(p, 'utf8'); }\n" +
    "  catch { return false; }\n" +
    "};\n" +
    "exports.readMeta = function (p) {\n" +
    "  try { return fs.statSync(p); }\n" +
    "  catch { return false; }\n" +
    "};\n");
  const qual = scan(qualDir);
  const swallowedQual = qual ? qual.snap.findings.filter(f => f.rule === 'swallowed') : [];
  check('exports.existsSync guarding accessSync and returning false is not flagged',
    !!qual && !swallowedQual.some(f => f.file.endsWith('exports-exists.js')),
    swallowedQual.some(f => f.file.endsWith('exports-exists.js')) ? 'flagged exports-exists.js' : 'exports-exists.js quiet');
  check('module.exports.existsSync guarding statSync and returning false is not flagged',
    !!qual && !swallowedQual.some(f => f.file.endsWith('module-exists.js')),
    swallowedQual.some(f => f.file.endsWith('module-exists.js')) ? 'flagged module-exists.js' : 'module-exists.js quiet');
  check('exports.existsSync that catches readFileSync and returns false is still flagged',
    swallowedQual.some(f => f.file.endsWith('exports-read.js') && f.line === 4),
    swallowedQual.some(f => f.file.endsWith('exports-read.js') && f.line === 4) ? 'exports-read.js:4' : 'missed qualified readFile');
  check('exports.readMeta that catches statSync and returns false is still flagged',
    swallowedQual.some(f => f.file.endsWith('exports-read.js') && f.line === 8),
    swallowedQual.some(f => f.file.endsWith('exports-read.js') && f.line === 8) ? 'exports-read.js:8' : 'missed exports.readMeta');
}

// ---------------------------------------------------------------- the controls
//
// A tool that has stopped matching anything passes everything above.
console.log('\n  the controls: the planted deviations must still be found');
const planted = scan(PLANTED);
if (!planted) process.exit(1);

const MUST_FIND = [
  ['default-on-error', 'api.js', 'a handler answering [] beside three that do not'],
  ['no-timeout', 'net.js', 'one read with no deadline beside three that have one'],
  ['same-answer', 'store.js', 'a function whose two paths meet'],
  ['swallowed', 'disk.js', 'a handler that keeps nothing'],
];
for (const [rule, file, what] of MUST_FIND) {
  const hit = planted.snap.findings.find(f => f.rule === rule && f.file.endsWith(file));
  check(rule + ' still fires in ' + file, !!hit, hit ? hit.file + ':' + hit.line : what);
}

// And the clean tree and the planted tree must not merely differ by luck: the
// planted one has to say MORE than the clean one about the same kinds of site.
check('the planted tree reports and the clean tree does not',
  planted.snap.findings.length > 0 && clean.snap.findings.length === 0,
  planted.snap.findings.length + ' vs 0');

try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* best effort */ }

console.log('\n  ' + (failed ? failed + ' failed' : 'every negative held, and every control still fires'));
if (failed) {
  console.log('\n  A widening that gains a finding by also gaining one of these is not a gain.');
  process.exit(1);
}
