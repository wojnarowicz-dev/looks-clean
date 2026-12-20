// looks-clean — SARIF 2.1.0 output unit & CLI tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildSarif, SARIF_SCHEMA } from '../src/sarif.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const CLI = path.join(ROOT, 'bin', 'looks-clean.mjs');
const GOLDEN_CONFIG = path.join(HERE, 'fixtures', 'golden.config.json');
const FIXTURE_PROJECT = path.join(HERE, 'fixtures', 'project');

console.log('looks-clean — SARIF 2.1.0 tests');

// 1. Unit test: empty findings
{
  const doc = buildSarif([], { version: '0.5.1', root: ROOT, baseDir: ROOT });
  assert.equal(doc.$schema, SARIF_SCHEMA);
  assert.equal(doc.version, '2.1.0');
  assert.equal(doc.runs.length, 1);
  assert.equal(doc.runs[0].tool.driver.name, 'looks-clean');
  assert.equal(doc.runs[0].tool.driver.version, '0.5.1');
  assert.ok(doc.runs[0].tool.driver.informationUri.startsWith('https://'));
  assert.deepEqual(doc.runs[0].tool.driver.rules, []);
  assert.deepEqual(doc.runs[0].results, []);
  assert.equal(doc.runs[0].invocations[0].executionSuccessful, true);
  console.log('  PASS  empty findings produce valid SARIF 2.1.0');
}

// 2. Unit test: rule IDs, severity mapping, locations
{
  const doc = buildSarif([
    { rule: 'swallowed', file: 'src/a.js', line: 12, label: 'empty catch', anchor: 'fnA' },
    { rule: 'default-on-error', file: 'src/b.js', line: 45, label: 'returns []', anchor: 'fnB' },
  ], { version: '0.5.1', root: ROOT, baseDir: ROOT });

  assert.equal(doc.runs[0].tool.driver.rules.length, 2);
  assert.equal(doc.runs[0].tool.driver.rules[0].id, 'looks-clean/swallowed');
  assert.equal(doc.runs[0].tool.driver.rules[1].id, 'looks-clean/default-on-error');
  assert.equal(doc.runs[0].results.length, 2);
  assert.equal(doc.runs[0].results[0].ruleId, 'looks-clean/swallowed');
  assert.equal(doc.runs[0].results[0].level, 'warning');
  assert.equal(doc.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'src/a.js');
  assert.equal(doc.runs[0].results[0].locations[0].physicalLocation.region.startLine, 12);
  const moved = buildSarif([
    { rule: 'swallowed', file: 'src/a.js', line: 99, label: 'empty catch', anchor: 'fnA' },
  ], { version: '0.5.1', root: ROOT, baseDir: ROOT });
  assert.equal(
    doc.runs[0].results[0].partialFingerprints.looksCleanKey,
    moved.runs[0].results[0].partialFingerprints.looksCleanKey,
    'fingerprint must not change when only the line number moves');
  console.log('  PASS  unit builder maps rules, severities, and locations');
}

// 3. CLI test: --format sarif on fixture with findings
{
  const r = spawnSync(process.execPath, [CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'sarif'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.ok(r.status === 0 || r.status === 1, 'unexpected exit ' + r.status + ': ' + r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.version, '2.1.0');
  assert.equal(doc.runs[0].tool.driver.name, 'looks-clean');
  assert.ok(doc.runs[0].results.length > 0, 'expected findings on fixture project');
  for (const res of doc.runs[0].results) {
    assert.ok(res.ruleId.startsWith('looks-clean/'));
    assert.ok(['error', 'warning', 'note'].includes(res.level));
    assert.ok(res.locations[0].physicalLocation.artifactLocation.uri.length > 0);
    assert.ok(res.locations[0].physicalLocation.region.startLine >= 1);
  }
  console.log('  PASS  CLI --format sarif outputs valid SARIF 2.1.0 (' + doc.runs[0].results.length + ' findings)');
}

// 4. CLI test: --format sarif on clean codebase (0 findings)
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-sarif-clean-'));
  fs.writeFileSync(path.join(tmpDir, 'clean.js'), [
    'export function add(a, b) { return a + b; }',
    'export function safeRun(fn) { try { return fn(); } catch (err) { throw err; } }',
  ].join('\n'), 'utf8');
  const r = spawnSync(process.execPath, [CLI, 'scan', tmpDir, '--lang', 'en', '--format', 'sarif'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(r.status, 0, 'expected exit 0 on clean dir: ' + r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.version, '2.1.0');
  assert.equal(doc.runs[0].results.length, 0);
  console.log('  PASS  CLI --format sarif handles clean codebase (0 findings)');
}

{
  const eisdir = spawnSync(process.execPath, [CLI, 'scan', path.join(ROOT, 'src'), '--sarif', os.tmpdir()], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(eisdir.status, 2, 'Expected exit code 2 when --sarif points to a directory; got ' + eisdir.status);
  assert.match(eisdir.stderr, /SARIF/i);
  console.log('  PASS  --sarif directory target exits 2 cleanly');
}

{
  const missing = spawnSync(process.execPath, [CLI, 'scan', path.join(ROOT, 'src'), '--sarif'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(missing.status, 2, 'Expected exit 2 when --sarif has no path; got ' + missing.status);
  assert.match(missing.stderr, /--sarif/);
  console.log('  PASS  --sarif without a path exits 2');
}

{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-sarif-empty-'));
  const sarifPath = path.join(tmpDir, 'out.sarif');
  const r = spawnSync(process.execPath, [CLI, 'scan', tmpDir, '--lang', 'en', '--format', 'sarif', '--sarif', sarifPath], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(r.status, 2, 'empty directory must exit 2, got ' + r.status + ' ' + r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.version, '2.1.0');
  assert.equal(doc.runs[0].results.length, 0);
  assert.equal(doc.runs[0].invocations[0].executionSuccessful, false);
  assert.equal(doc.runs[0].invocations[0].exitCode, 2);
  assert.ok(fs.existsSync(sarifPath), 'empty scan must still write the SARIF file');
  const written = JSON.parse(fs.readFileSync(sarifPath, 'utf8'));
  assert.equal(written.runs[0].invocations[0].executionSuccessful, false);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('  PASS  empty scan emits unsuccessful SARIF, not a clean text report');
}

{
  const r = spawnSync(process.execPath, [
    CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en',
    '--format', 'sarif', '--json', os.tmpdir(),
  ], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(r.status, 2, 'failed --json write must exit 2, got ' + r.status + ' ' + r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.runs[0].invocations[0].executionSuccessful, false);
  assert.equal(doc.runs[0].invocations[0].exitCode, 2);
  console.log('  PASS  SARIF records exit 2 when the --json snapshot cannot be written');
}
