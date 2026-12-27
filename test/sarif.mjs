// looks-clean — SARIF 2.1.0 output unit & CLI tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildSarif, SARIF_RULES, SARIF_SCHEMA } from '../src/sarif.mjs';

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

// 5. SARIF rule metadata: helpUri, help, security-severity, tags, precision
{
  const expected = ['swallowed', 'default-on-error', 'no-timeout', 'same-answer'];
  for (const name of expected) {
    const meta = SARIF_RULES[name];
    assert.ok(meta, 'missing SARIF_RULES entry for ' + name);
    assert.ok(typeof meta.helpUri === 'string' && meta.helpUri.startsWith('https://'),
      name + ' helpUri must be an https URL');
    assert.ok(meta.help && typeof meta.help.text === 'string' && meta.help.text.length > 20,
      name + ' help.text is required');
    assert.ok(meta.help && typeof meta.help.markdown === 'string' && meta.help.markdown.length > 20,
      name + ' help.markdown is required');
    assert.ok(meta.properties && typeof meta.properties['security-severity'] === 'string',
      name + ' security-severity is required');
    const score = Number(meta.properties['security-severity']);
    assert.ok(score >= 0 && score <= 10, name + ' security-severity must be 0.0-10.0');
    assert.ok(Array.isArray(meta.properties.tags) && meta.properties.tags.length > 0,
      name + ' tags must be a non-empty array');
    assert.equal(meta.properties.precision, 'high', name + ' precision must be high');
  }

  const doc = buildSarif([
    { rule: 'swallowed', file: 'src/a.js', line: 12, label: 'empty catch', anchor: 'fnA' },
    { rule: 'default-on-error', file: 'src/b.js', line: 45, label: 'returns []', anchor: 'fnB' },
    { rule: 'no-timeout', file: 'src/c.js', line: 8, label: 'fetch without timeout', anchor: 'fnC' },
    { rule: 'same-answer', file: 'src/d.js', line: 3, label: 'same []', anchor: 'fnD' },
  ], { version: '0.6.0', root: ROOT, baseDir: ROOT });

  assert.equal(doc.runs[0].tool.driver.rules.length, 4);
  for (const rule of doc.runs[0].tool.driver.rules) {
    assert.ok(rule.helpUri && rule.helpUri.startsWith('https://'), rule.id + ' missing helpUri');
    assert.ok(rule.help && rule.help.text && rule.help.markdown, rule.id + ' missing help');
    assert.equal(rule.properties.precision, 'high');
    assert.ok(rule.properties['security-severity']);
    assert.ok(Array.isArray(rule.properties.tags) && rule.properties.tags.length > 0);
    assert.ok(rule.shortDescription && rule.shortDescription.text);
    assert.ok(rule.fullDescription && rule.fullDescription.text);
    assert.ok(rule.defaultConfiguration && rule.defaultConfiguration.level);
  }
  console.log('  PASS  SARIF rules carry helpUri, help, and security properties');
}

{
  const r = spawnSync(process.execPath, [CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'sarif'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.ok(r.status === 0 || r.status === 1, 'unexpected exit ' + r.status + ': ' + r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.ok(doc.runs[0].tool.driver.rules.length > 0);
  for (const rule of doc.runs[0].tool.driver.rules) {
    assert.ok(rule.helpUri, rule.id + ' CLI SARIF missing helpUri');
    assert.ok(rule.help && rule.help.text && rule.help.markdown, rule.id + ' CLI SARIF missing help');
    assert.equal(rule.properties.precision, 'high');
    assert.match(String(rule.properties['security-severity']), /^\d+(\.\d+)?$/);
  }
  console.log('  PASS  CLI SARIF emits enriched rule metadata');
}

// 6. --format github workflow commands and escaping
{
  const {
    escapeWorkflowData,
    escapeWorkflowProperty,
    formatGithubAnnotation,
    formatGithubOutput,
  } = await import('../src/github.mjs');

  assert.equal(escapeWorkflowData('100% done'), '100%25 done');
  assert.equal(escapeWorkflowData('a\rb\nc'), 'a%0Db%0Ac');
  assert.equal(escapeWorkflowProperty('src/foo:bar,baz.js'), 'src/foo%3Abar%2Cbaz.js');
  assert.equal(escapeWorkflowProperty('100%\npath'), '100%25%0Apath');

  const line = formatGithubAnnotation({
    rule: 'swallowed',
    ruleId: 'looks-clean/swallowed',
    file: 'src/a.js',
    line: 12,
    level: 'warning',
    message: 'empty catch',
  });
  assert.equal(line, '::warning file=src/a.js,line=12,title=looks-clean/swallowed::[looks-clean/swallowed] empty catch');

  const escaped = formatGithubAnnotation({
    rule: 'swallowed',
    ruleId: 'looks-clean/swallowed',
    file: 'src/foo:bar,baz.js',
    line: 4,
    level: 'error',
    message: '100%\r\nbroken',
  });
  assert.equal(
    escaped,
    '::error file=src/foo%3Abar%2Cbaz.js,line=4,title=looks-clean/swallowed::[looks-clean/swallowed] 100%25%0D%0Abroken');

  const out = formatGithubOutput([
    { rule: 'swallowed', file: 'a.js', line: 1, level: 'warning', message: 'one' },
    { rule: 'no-timeout', file: 'b.js', line: 2, level: 'warning', message: 'two' },
  ]);
  assert.match(out, /^::warning file=a\.js,line=1,/);
  assert.match(out, /::warning file=b\.js,line=2,/);
  console.log('  PASS  GitHub annotation helper escapes workflow commands');
}

{
  const r = spawnSync(process.execPath, [CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'github'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.ok(r.status === 0 || r.status === 1, 'unexpected exit ' + r.status + ': ' + r.stderr + r.stdout);
  const lines = r.stdout.trim().split(/\r?\n/).filter(Boolean);
  assert.ok(lines.length > 0, 'expected GitHub annotations on fixture project');
  for (const line of lines) {
    assert.match(line, /^::(error|warning) file=[^,]+,line=\d+,title=[^:]+::\[looks-clean\/[^\]]+\] /);
  }
  assert.equal(r.stdout.includes('"version": "2.1.0"'), false, 'github format must not dump SARIF');
  console.log('  PASS  CLI --format github emits workflow commands (' + lines.length + ' annotations)');
}

{
  const r = spawnSync(process.execPath, [CLI, 'scan', 'src', '--lang', 'en', '--format', 'github'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.ok(r.status === 0 || r.status === 1, 'unexpected exit ' + r.status + ': ' + r.stderr + r.stdout);
  const lines = r.stdout.trim().split(/\r?\n/).filter(Boolean);
  assert.ok(lines.length > 0, 'expected GitHub annotations when scanning src');
  for (const line of lines) {
    assert.match(line, /file=src\//, 'annotation paths must be workspace-relative, got: ' + line);
    assert.equal(/file=snapshot\.mjs/.test(line), false, 'scan-root-relative path leaked into annotation: ' + line);
  }
  console.log('  PASS  CLI --format github uses workspace-relative annotation paths');
}

{
  const github = spawnSync(process.execPath, [
    CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'github',
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  const sarif = spawnSync(process.execPath, [
    CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'sarif',
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  assert.ok(github.status === 0 || github.status === 1, github.stderr);
  const uris = JSON.parse(sarif.stdout).runs[0].results.map(
    (result) => result.locations[0].physicalLocation.artifactLocation.uri,
  );
  assert.ok(uris.length > 0);
  assert.ok(uris.every((uri) => uri.startsWith('test/fixtures/project/')),
    'SARIF URIs must be workspace-relative, got ' + uris.join(', '));
  const files = [...github.stdout.matchAll(/file=([^,]+)/g)].map((m) => m[1]);
  assert.deepEqual(files, uris, 'GitHub annotation paths must match SARIF workspace-relative URIs');
  assert.equal(files.some((file) => file === 'api.js' || file.startsWith('api.js')), false,
    'scan-root-relative path leaked into annotation: ' + files.join(', '));
  console.log('  PASS  CLI --format github paths match SARIF for a subdirectory scan');
}

{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-github-empty-'));
  const r = spawnSync(process.execPath, [CLI, 'scan', tmpDir, '--lang', 'en', '--format', 'github'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(r.status, 2, 'empty scan must exit 2, got ' + r.status + ' ' + r.stderr);
  assert.match(r.stdout, /^::error::/m, 'failed github scan must emit an error workflow command');
  console.log('  PASS  CLI --format github reports a scan that could not look');
}

{
  const sarifTarget = os.tmpdir();
  const r = spawnSync(process.execPath, [
    CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en',
    '--format', 'github', '--sarif', sarifTarget,
  ], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(r.status, 2, 'unwritable --sarif must exit 2, got ' + r.status);
  assert.match(r.stdout, /^::warning file=/m, 'annotations must still print when the SARIF file cannot be written');
  assert.match(r.stdout, /^::error::/m, 'a failed SARIF write must emit an error workflow command');
  console.log('  PASS  CLI --format github still annotates when SARIF write fails');
}

{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-github-clean-'));
  fs.writeFileSync(path.join(tmpDir, 'clean.js'), [
    'export function add(a, b) { return a + b; }',
    'export function safeRun(fn) { try { return fn(); } catch (err) { throw err; } }',
  ].join('\n'), 'utf8');
  const r = spawnSync(process.execPath, [CLI, 'scan', tmpDir, '--lang', 'en', '--format', 'github'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.equal(r.status, 0, 'expected exit 0 on clean dir: ' + r.stderr);
  assert.equal(r.stdout.trim(), '', 'clean github format must print no annotations');
  console.log('  PASS  CLI --format github is silent on a clean tree');
}

{
  const r = spawnSync(process.execPath, [CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'nope'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /github/);
  console.log('  PASS  unknown --format lists github among supported values');
}

// 7. --quiet / -q
{
  const loud = spawnSync(process.execPath, [CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  const quiet = spawnSync(process.execPath, [CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--quiet'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  const short = spawnSync(process.execPath, [CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '-q'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(quiet.status, loud.status, '--quiet must preserve the exit code');
  assert.equal(short.status, loud.status, '-q must preserve the exit code');
  assert.ok(loud.stdout.includes('looks-clean —'), 'loud scan prints the title');
  assert.equal(quiet.stdout.includes('looks-clean —'), false, '--quiet must suppress the title banner');
  assert.equal(short.stdout.includes('WHERE YOU DIFFER FROM YOUR OWN CODE'), false, '-q must suppress neighbour essays');
  assert.ok(quiet.stdout.includes('summary:'), '--quiet still prints the summary line');
  assert.ok(short.stdout.includes('api.js:'), '-q still names finding locations');

  const jsonLoud = spawnSync(process.execPath, [CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'json'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  const jsonQuiet = spawnSync(process.execPath, [CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'json', '--quiet'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(jsonQuiet.status, jsonLoud.status);
  const a = JSON.parse(jsonLoud.stdout);
  const b = JSON.parse(jsonQuiet.stdout);
  assert.equal(b.findings.length, a.findings.length, '--quiet must not drop JSON findings');

  const sarifQuiet = spawnSync(process.execPath, [CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'sarif', '-q'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  const sarifDoc = JSON.parse(sarifQuiet.stdout);
  assert.equal(sarifDoc.version, '2.1.0');
  assert.ok(sarifDoc.runs[0].results.length > 0);

  const leading = spawnSync(process.execPath, [CLI, 'scan', '-q', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(leading.status, loud.status, '-q before the path must not be treated as the directory');
  console.log('  PASS  --quiet and -q suppress chatter and keep machine-readable output');
}

{
  const help = spawnSync(process.execPath, [CLI, '--help', '--lang', 'en'], {
    cwd: ROOT, encoding: 'utf8', timeout: 15000,
  });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--quiet/);
  assert.match(help.stdout, /-q/);
  assert.match(help.stdout, /github/);
  console.log('  PASS  help documents --quiet, -q, and --format github');
}

// 8. Action summary helper
{
  const {
    humanSummary,
    markdownSummary,
    writeStepSummary,
  } = await import('../src/github.mjs');

  const empty = buildSarif([], { version: '0.6.0', root: ROOT, baseDir: ROOT });
  const passText = humanSummary(empty);
  assert.match(passText, /0 findings|no findings|clean/i);
  assert.equal(passText.includes('"$schema"'), false);
  const passMd = markdownSummary(empty);
  assert.match(passMd, /0 findings|no findings|clean|passed/i);
  assert.equal(passMd.includes('| Rule |'), false, 'clean summary should not invent a findings table');

  const failed = buildSarif([], {
    version: '0.6.0',
    root: ROOT,
    baseDir: ROOT,
    executionSuccessful: false,
    exitCode: 2,
    notification: 'nothing here was actionable AND something could not be read',
  });
  const failText = humanSummary(failed);
  const failMd = markdownSummary(failed);
  assert.match(failText, /could not look|exit 2|unsuccessful/i);
  assert.equal(/completed cleanly/i.test(failText), false);
  assert.equal(/no findings/i.test(failText), false);
  assert.match(failMd, /The scan could not look \(exit 2\)\. This is not a clean result\./);
  assert.equal(/completed cleanly/i.test(failMd), false);
  assert.equal(/no findings/i.test(failMd), false);

  // A caller that knows the process exited 2 must not be told the tree is clean,
  // even when the SARIF document has no invocation block.
  const silent = { runs: [{ results: [] }] };
  const silentText = humanSummary(silent, 2);
  const silentMd = markdownSummary(silent, 2);
  assert.match(silentText, /The scan could not look \(exit 2\)\. This is not a clean result\./);
  assert.equal(/no findings/i.test(silentText), false);
  assert.equal(/cleanly/i.test(silentText), false);
  assert.match(silentMd, /The scan could not look \(exit 2\)\. This is not a clean result\./);
  assert.equal(/no findings/i.test(silentMd), false);
  assert.equal(/cleanly/i.test(silentMd), false);

  const doc = buildSarif([
    { rule: 'swallowed', file: 'src/a.js', line: 12, label: 'empty catch', anchor: 'fnA' },
    { rule: 'no-timeout', file: 'src/c.js', line: 8, label: 'fetch without timeout', anchor: 'fnC' },
  ], { version: '0.6.0', root: ROOT, baseDir: ROOT });
  const text = humanSummary(doc);
  assert.match(text, /2 findings/);
  assert.match(text, /looks-clean\/swallowed/);
  assert.equal(text.includes('"$schema"'), false, 'human summary must not dump SARIF JSON');

  const md = markdownSummary(doc);
  assert.match(md, /\| Rule \| Severity \| Location \| Message \|/);
  assert.match(md, /looks-clean\/swallowed/);
  assert.match(md, /src\/a\.js:12/);
  assert.match(md, /warning/);

  const hostile = buildSarif([
    { rule: 'swallowed', file: 'src/<x>.js', line: 3, label: 'use `x` | <b>y</b>', anchor: 'fnX' },
  ], { version: '0.6.0', root: ROOT, baseDir: ROOT });
  const hostileMd = markdownSummary(hostile);
  assert.equal(hostileMd.includes('<x>'), false, 'summary must escape < in table cells');
  assert.equal(hostileMd.includes('<b>'), false, 'summary must escape HTML in table cells');
  assert.match(hostileMd, /&lt;/);
  assert.match(hostileMd, /&gt;/);
  assert.equal(hostileMd.includes('`x`'), false, 'summary must escape backticks in table cells');
  assert.match(hostileMd, /\\\|/);

  const many = buildSarif(Array.from({ length: 51 }, (_, i) => ({
    rule: 'swallowed', file: 'src/f' + i + '.js', line: i + 1, label: 'empty catch', anchor: 'fn' + i,
  })), { version: '0.6.0', root: ROOT, baseDir: ROOT });
  const manyMd = markdownSummary(many);
  const rowCount = manyMd.split('\n').filter((line) => line.startsWith('| looks-clean/')).length;
  assert.equal(rowCount, 50, 'summary table must cap at 50 rows, got ' + rowCount);
  assert.match(manyMd, /\.\.\.and 1 more findings/);

  const summaryFile = path.join(os.tmpdir(), 'lc-step-summary-' + process.pid + '.md');
  fs.writeFileSync(summaryFile, '', 'utf8');
  writeStepSummary(doc, summaryFile);
  const written = fs.readFileSync(summaryFile, 'utf8');
  fs.rmSync(summaryFile, { force: true });
  assert.match(written, /\| Rule \| Severity \| Location \| Message \|/);
  console.log('  PASS  action summary helper writes a Markdown table or a clean pass');
}

{
  const action = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
  assert.match(action, /annotations:/);
  assert.match(action, /upload-sarif:/);
  assert.match(action, /github\/codeql-action\/upload-sarif@536ab0cf61cdc964bbc218ac93b5274e7c297b2c/);
  assert.match(action, /GITHUB_STEP_SUMMARY/);
  assert.equal(action.includes('cat "$OUT_FILE"'), false, 'action must not dump captured stdout blindly');
  const runBlocks = [...action.matchAll(/run: \|([\s\S]*?)(?=\n    - |\n*$)/g)].map(m => m[1]).join('\n');
  assert.equal(/\$\{\{\s*github\.action_path\s*\}\}/.test(runBlocks), false,
    'run: blocks must use $GITHUB_ACTION_PATH, not ${{ github.action_path }}');
  assert.equal(/\$\{\{\s*inputs\./.test(runBlocks), false,
    'run: blocks must read inputs from env, not ${{ inputs.* }}');
  assert.equal(/CLI_FORMAT="github"/.test(action), false,
    'annotations must not override the requested format');
  assert.match(action, /rm -f -- "\$INPUT_SARIF_FILE"/,
    'action must delete a leftover SARIF file before scanning');
  assert.match(action, /--annotations/,
    'action must be able to emit annotations without forcing --format github');
  assert.match(action, /--format" "\$INPUT_FORMAT"/,
    'action must run the requested format instead of rewriting it to github');
  assert.match(action, /sarif_ready=\$SARIF_READY/,
    'action must publish sarif_ready from the scan step');
  assert.match(action, /SARIF_READY=true/,
    'action must set sarif_ready only after a successful look');
  assert.match(action, /Array\.isArray\(d\?\.runs\?\.\[0\]\?\.results\)/,
    'action must require parseable SARIF results before treating the report as ready');
  assert.match(action, /\[ -n "\$INPUT_SARIF_FILE" \] && \[ "\$SARIF_READABLE" = true \]/,
    'sarif_ready must require a named file whose SARIF parses');
  assert.match(action, /if:\s*\$\{\{\s*always\(\)\s*&&\s*inputs\.upload-sarif\s*==\s*'true'\s*&&\s*steps\.scan\.outputs\.sarif_ready\s*==\s*'true'\s*\}\}/,
    'upload-sarif must require a fresh SARIF from exit 0 or 1');
  assert.equal(/id: sarif-ready/.test(action), false,
    'upload readiness belongs on the scan step, not a later existence check');
  assert.match(action, /--exit-code/,
    'action must pass the scan exit code into the summary helper');
  assert.match(action, /INPUT_FORMAT=.*toLowerCase|tr '\[:upper:\]' '\[:lower:\]'/,
    'action must lowercase format the same way the CLI does');
  assert.equal(/grep -c .*\|\| echo 0/.test(action), false,
    'grep -c already prints 0 on no match; || echo 0 would append a second line');
  assert.match(action, /if \[ -f "\$SARIF_PATH" \]; then/,
    'summary must use this run\'s SARIF path even when sarif-file is empty');
  assert.equal(/INPUT_FORMAT" = "json" \] && \[ "\$EXIT_CODE" -ne 2 \]/.test(action), false,
    'json findings-count must still be read when a SARIF write failure exits 2');
  assert.equal(/INPUT_FORMAT" = "github" \] && \[ "\$EXIT_CODE" -ne 2 \]/.test(action), false,
    'github findings-count must still be read when a SARIF write failure exits 2');
  console.log('  PASS  action.yml avoids template injection and raw SARIF dump');
}

{
  const helper = fs.readFileSync(path.join(ROOT, 'bin', 'action-summary.mjs'), 'utf8');
  assert.equal(/process\.exit\(/.test(helper), false,
    'action-summary must set process.exitCode so piped stdout can flush');
  assert.match(helper, /process\.exitCode\s*=/);
  console.log('  PASS  action-summary sets exitCode instead of calling process.exit');
}

{
  const upper = spawnSync(process.execPath, [
    CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'SARIF',
  ], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  assert.ok(upper.status === 0 || upper.status === 1, 'CLI must accept --format SARIF');
  const doc = JSON.parse(upper.stdout);
  assert.equal(doc.version, '2.1.0');

  const action = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
  const run = [...action.matchAll(/run: \|([\s\S]*?)(?=\n    - |\n*$)/g)].map(m => m[1]).join('\n');
  assert.match(run, /INPUT_FORMAT=/, 'action must normalize INPUT_FORMAT before comparing it');
  console.log('  PASS  format names are case-insensitive in the CLI and the Action');
}

{
  const action = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
  const countLine = action.split('\n').find(line => line.includes('grep -c') && line.includes('FINDINGS_COUNT'));
  assert.ok(countLine, 'action.yml must count github annotations when SARIF is missing');
  const empty = path.join(os.tmpdir(), 'lc-grep-empty-' + process.pid + '.txt');
  fs.writeFileSync(empty, '', 'utf8');
  const counted = spawnSync('bash', ['-lc',
    'OUT_FILE="$1"; ' + countLine.trim() + '; printf \'%s\' "$FINDINGS_COUNT"',
    'count', empty,
  ], { encoding: 'utf8' });
  fs.rmSync(empty, { force: true });
  assert.equal(counted.status, 0, counted.stderr);
  assert.equal(counted.stdout, '0', 'empty annotation output must count as a single 0, got ' + JSON.stringify(counted.stdout));
  console.log('  PASS  empty GitHub annotation count stays a single 0');
}

{
  const helper = path.join(ROOT, 'bin', 'action-summary.mjs');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-action-fail-'));
  const emptyDir = path.join(tmpDir, 'empty');
  fs.mkdirSync(emptyDir);
  const sarifPath = path.join(tmpDir, 'out.sarif');
  const summaryPath = path.join(tmpDir, 'summary.md');
  const scan = spawnSync(process.execPath, [
    CLI, 'scan', emptyDir, '--lang', 'en', '--format', 'sarif', '--sarif', sarifPath,
  ], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(scan.status, 2, 'empty directory must exit 2, got ' + scan.status + ' ' + scan.stderr);
  const report = spawnSync(process.execPath, [helper, sarifPath, '--exit-code', String(scan.status)], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 15000,
    env: { ...process.env, GITHUB_STEP_SUMMARY: summaryPath },
  });
  assert.equal(report.status, 2, 'action-summary must preserve exit 2, got ' + report.status + ' ' + report.stderr);
  assert.equal(/no findings/i.test(report.stdout), false, 'stdout must not say No findings: ' + report.stdout);
  assert.equal(/cleanly/i.test(report.stdout), false, 'stdout must not say cleanly: ' + report.stdout);
  assert.match(report.stdout, /The scan could not look \(exit 2\)\. This is not a clean result\./);
  const md = fs.readFileSync(summaryPath, 'utf8');
  assert.equal(/no findings/i.test(md), false, 'step summary must not say No findings: ' + md);
  assert.equal(/cleanly/i.test(md), false, 'step summary must not say cleanly: ' + md);
  assert.match(md, /The scan could not look \(exit 2\)\. This is not a clean result\./);

  const missingSummary = path.join(tmpDir, 'missing-summary.md');
  const missing = spawnSync(process.execPath, [
    helper, path.join(tmpDir, 'absent.sarif'), '--exit-code', '2',
  ], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 15000,
    env: { ...process.env, GITHUB_STEP_SUMMARY: missingSummary },
  });
  assert.equal(missing.status, 2, 'missing SARIF with exit 2 must still report could not look');
  assert.equal(/no findings/i.test(missing.stdout), false);
  assert.equal(/cleanly/i.test(missing.stdout), false);
  assert.match(missing.stdout, /The scan could not look \(exit 2\)\. This is not a clean result\./);
  const missingMd = fs.readFileSync(missingSummary, 'utf8');
  assert.equal(/no findings/i.test(missingMd), false);
  assert.equal(/cleanly/i.test(missingMd), false);
  assert.match(missingMd, /The scan could not look \(exit 2\)\. This is not a clean result\./);

  const missingPath = path.join(tmpDir, 'does-not-exist');
  const missingScan = spawnSync(process.execPath, [
    CLI, 'scan', missingPath, '--lang', 'en', '--format', 'sarif', '--sarif', path.join(tmpDir, 'missing-path.sarif'),
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  assert.equal(missingScan.status, 2, 'missing path must exit 2');
  const missingPathSummary = path.join(tmpDir, 'missing-path-summary.md');
  const missingPathReport = spawnSync(process.execPath, [
    helper, path.join(tmpDir, 'missing-path.sarif'), '--exit-code', '2',
  ], {
    cwd: ROOT, encoding: 'utf8', timeout: 15000,
    env: { ...process.env, GITHUB_STEP_SUMMARY: missingPathSummary },
  });
  assert.equal(missingPathReport.status, 2);
  assert.equal(/no findings/i.test(missingPathReport.stdout), false);
  assert.equal(/cleanly/i.test(missingPathReport.stdout), false);
  assert.match(missingPathReport.stdout, /could not look \(exit 2\)/);
  const missingPathMd = fs.readFileSync(missingPathSummary, 'utf8');
  assert.equal(/no findings/i.test(missingPathMd), false);
  assert.equal(/cleanly/i.test(missingPathMd), false);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('  PASS  exit-2 scan summaries never report a clean result');
}

{
  const helper = path.join(ROOT, 'bin', 'action-summary.mjs');
  assert.equal(fs.existsSync(helper), true, 'bin/action-summary.mjs must exist');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-action-sum-'));
  const sarifPath = path.join(tmpDir, 'out.sarif');
  const summaryPath = path.join(tmpDir, 'summary.md');
  const scan = spawnSync(process.execPath, [CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'sarif', '--sarif', sarifPath], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  assert.ok(scan.status === 0 || scan.status === 1);
  const report = spawnSync(process.execPath, [helper, sarifPath], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 15000,
    env: { ...process.env, GITHUB_STEP_SUMMARY: summaryPath },
  });
  assert.equal(report.status, 0, report.stderr);
  assert.equal(report.stdout.includes('"$schema"'), false);
  assert.match(report.stdout, /findings/);
  const md = fs.readFileSync(summaryPath, 'utf8');
  assert.match(md, /\| Rule \| Severity \| Location \| Message \|/);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('  PASS  action-summary helper prints a human report and writes the step summary');
}

// 9. packaging exports
{
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.exports && typeof pkg.exports === 'object', 'package.json needs an exports field');
  assert.ok(pkg.exports['.'], 'exports["."] is required');
  assert.ok(pkg.exports['./package.json'], 'exports["./package.json"] is required');
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('bin') && pkg.files.includes('src'),
    'files must still ship bin and src');
  console.log('  PASS  package.json declares exports and keeps the files allow-list');
}

// 10. supply-chain files and workflow hardening
{
  const security = fs.readFileSync(path.join(ROOT, 'SECURITY.md'), 'utf8');
  assert.match(security, /GitHub Security Advisories|security\/advisories/i);
  assert.equal(/phone|telephone|\+\d{6,}/i.test(security), false, 'SECURITY.md must not list a phone number');

  const dependabot = fs.readFileSync(path.join(ROOT, '.github', 'dependabot.yml'), 'utf8');
  assert.match(dependabot, /package-ecosystem:\s*npm/);
  assert.match(dependabot, /package-ecosystem:\s*github-actions/);
  assert.match(dependabot, /interval:\s*weekly/);

  for (const wf of ['ci.yml', 'action.yml', 'release.yml']) {
    const text = fs.readFileSync(path.join(ROOT, '.github', 'workflows', wf), 'utf8');
    assert.match(text, /^permissions:\s*\{\}/m, wf + ' must set top-level permissions: {}');
    assert.match(text, /persist-credentials:\s*false/, wf + ' checkout must set persist-credentials: false');
  }

  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /permissions:\s*\{\}/);
  assert.match(readme, /runs-on:\s*ubuntu-24\.04/);
  assert.match(readme, /actions\/checkout@d23441a48e516b6c34aea4fa41551a30e30af803/);
  assert.match(readme, /persist-credentials:\s*false/);
  assert.match(readme, /uses:\s*wojnarowicz-dev\/looks-clean@/);
  assert.equal(/path:\s*src/.test(readme.split('## GitHub Action')[1].split('<details>')[0]), false,
    'primary Action snippet must not restate default with: keys');
  console.log('  PASS  SECURITY.md, Dependabot, workflows, and README carry the hardening');
}

function actionScanScript() {
  const action = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
  const match = action.match(/    - name: Run looks-clean\n[\s\S]*?      run: \|\n([\s\S]*?)\n    - name: /);
  assert.ok(match, 'action.yml must contain the scan run block');
  return match[1].split('\n').map((line) => (line.startsWith('        ') ? line.slice(8) : line)).join('\n');
}

function runActionScan(overrides = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-action-run-'));
  const outputFile = path.join(tmp, 'github-output');
  const summaryFile = path.join(tmp, 'step-summary.md');
  const runnerTemp = path.join(tmp, 'runner-temp');
  fs.writeFileSync(outputFile, '');
  fs.writeFileSync(summaryFile, '');
  fs.mkdirSync(runnerTemp);
  const env = {
    ...process.env,
    GITHUB_ACTION_PATH: ROOT,
    GITHUB_OUTPUT: outputFile,
    GITHUB_STEP_SUMMARY: summaryFile,
    RUNNER_TEMP: runnerTemp,
    INPUT_PATH: FIXTURE_PROJECT,
    INPUT_RULE: '',
    INPUT_FORMAT: 'sarif',
    INPUT_SARIF_FILE: path.join(tmp, 'looks-clean.sarif'),
    INPUT_FAIL_ON_FINDINGS: 'false',
    INPUT_ANNOTATIONS: 'true',
    ...overrides,
  };
  const r = spawnSync('bash', ['-c', actionScanScript()], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
    env,
  });
  return { r, tmp, outputFile, summaryFile, runnerTemp, env };
}

function readActionOutput(outputFile, key) {
  const text = fs.readFileSync(outputFile, 'utf8');
  const match = text.match(new RegExp('^' + key + '=(.*)$', 'm'));
  return match ? match[1] : '';
}

function writeActionSample() {
  const sample = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-action-sample-'));
  fs.writeFileSync(path.join(sample, 'disk.js'), [
    "import fs from 'node:fs';",
    'export function load(file) {',
    '  try {',
    "    return fs.readFileSync(file, 'utf8');",
    '  } catch (e) {',
    '  }',
    '}',
    '',
  ].join('\n'), 'utf8');
  return sample;
}

// 11. Round 2: unreadable SARIF must not zero findings-count
{
  const action = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
  const start = action.indexOf('        FINDINGS_COUNT=');
  const end = action.indexOf('        echo "findings_count=$FINDINGS_COUNT"');
  assert.ok(start >= 0 && end > start, 'action.yml must compute FINDINGS_COUNT before publishing it');
  const countBlock = action.slice(start, end);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-count-fallback-'));
  const emptySarif = path.join(tmpDir, 'empty.sarif');
  const truncatedSarif = path.join(tmpDir, 'truncated.sarif');
  const jsonOut = path.join(tmpDir, 'out.json');
  const githubOut = path.join(tmpDir, 'out.github');
  fs.writeFileSync(emptySarif, '', 'utf8');
  fs.writeFileSync(truncatedSarif, '{"runs":[', 'utf8');

  const jsonScan = spawnSync(process.execPath, [
    CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'json',
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  assert.ok(jsonScan.status === 0 || jsonScan.status === 1, jsonScan.stderr);
  fs.writeFileSync(jsonOut, jsonScan.stdout, 'utf8');
  const jsonFindings = JSON.parse(jsonScan.stdout).findings.length;
  assert.ok(jsonFindings > 0, 'fixture project must produce findings for the count fallback');

  const githubScan = spawnSync(process.execPath, [
    CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'github',
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  assert.ok(githubScan.status === 0 || githubScan.status === 1, githubScan.stderr);
  fs.writeFileSync(githubOut, githubScan.stdout, 'utf8');

  const countWith = (sarifPath, format, outFile) => spawnSync('bash', ['-lc',
    'SARIF_PATH="$1"; OUT_FILE="$2"; INPUT_FORMAT="$3";\n' + countBlock +
    '\nprintf \'%s\' "$FINDINGS_COUNT"',
    'count', sarifPath, outFile, format,
  ], { encoding: 'utf8' });

  for (const [label, sarifPath] of [['empty', emptySarif], ['truncated', truncatedSarif]]) {
    const jsonCount = countWith(sarifPath, 'json', jsonOut);
    assert.equal(jsonCount.status, 0, jsonCount.stderr);
    assert.equal(jsonCount.stdout, String(jsonFindings),
      label + ' SARIF must not zero json findings-count, got ' + JSON.stringify(jsonCount.stdout));

    const githubCount = countWith(sarifPath, 'github', githubOut);
    assert.equal(githubCount.status, 0, githubCount.stderr);
    assert.equal(githubCount.stdout, String(jsonFindings),
      label + ' SARIF must not zero github findings-count, got ' + JSON.stringify(githubCount.stdout));
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('  PASS  unreadable SARIF falls back to json and github findings counts');
}

{
  const helper = path.join(ROOT, 'bin', 'action-summary.mjs');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-summary-fallback-'));
  const emptySarif = path.join(tmpDir, 'empty.sarif');
  const jsonOut = path.join(tmpDir, 'out.json');
  const githubOut = path.join(tmpDir, 'out.github');
  fs.writeFileSync(emptySarif, '', 'utf8');

  const jsonScan = spawnSync(process.execPath, [
    CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'json',
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  fs.writeFileSync(jsonOut, jsonScan.stdout, 'utf8');
  const jsonFindings = JSON.parse(jsonScan.stdout).findings.length;

  const githubScan = spawnSync(process.execPath, [
    CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'github',
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  fs.writeFileSync(githubOut, githubScan.stdout, 'utf8');

  const jsonSummary = path.join(tmpDir, 'json-summary.md');
  const jsonReport = spawnSync(process.execPath, [
    helper, emptySarif, '--exit-code', String(jsonScan.status),
    '--fallback-json', jsonOut, '--summary-only',
  ], {
    cwd: ROOT, encoding: 'utf8', timeout: 15000,
    env: { ...process.env, GITHUB_STEP_SUMMARY: jsonSummary },
  });
  assert.equal(jsonReport.status, 0, jsonReport.stderr);
  const jsonMd = fs.readFileSync(jsonSummary, 'utf8');
  assert.match(jsonMd, new RegExp(jsonFindings + ' finding'));
  assert.equal(/0 findings|No findings/i.test(jsonMd), false,
    'unreadable SARIF must not summarise json findings as zero: ' + jsonMd);

  const githubSummary = path.join(tmpDir, 'github-summary.md');
  const githubReport = spawnSync(process.execPath, [
    helper, emptySarif, '--exit-code', String(githubScan.status),
    '--fallback-github', githubOut,
  ], {
    cwd: ROOT, encoding: 'utf8', timeout: 15000,
    env: { ...process.env, GITHUB_STEP_SUMMARY: githubSummary },
  });
  assert.equal(githubReport.status, 0, githubReport.stderr);
  const githubMd = fs.readFileSync(githubSummary, 'utf8');
  assert.match(githubMd, new RegExp(jsonFindings + ' finding'));
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('  PASS  unreadable SARIF falls back to json and github step summaries');
}

// 12. Empty sarif-file must not leave a temp SARIF behind
{
  const sample = writeActionSample();
  const run = runActionScan({
    INPUT_PATH: sample,
    INPUT_FORMAT: 'json',
    INPUT_SARIF_FILE: '',
    INPUT_ANNOTATIONS: 'false',
    INPUT_RULE: 'swallowed',
  });
  assert.ok(run.r.status === 0 || run.r.status === 1, run.r.stderr + run.r.stdout);
  const leftovers = fs.readdirSync(run.runnerTemp).filter((name) => name.startsWith('looks-clean-sarif.'));
  fs.rmSync(run.tmp, { recursive: true, force: true });
  fs.rmSync(sample, { recursive: true, force: true });
  assert.deepEqual(leftovers, [], 'sarif-file empty must not leave looks-clean-sarif.* in RUNNER_TEMP');
  console.log('  PASS  empty sarif-file removes the temporary SARIF report');
}

{
  const sample = writeActionSample();
  const named = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-named-sarif-'));
  const sarifPath = path.join(named, 'kept.sarif');
  const run = runActionScan({
    INPUT_PATH: sample,
    INPUT_FORMAT: 'sarif',
    INPUT_SARIF_FILE: sarifPath,
    INPUT_ANNOTATIONS: 'false',
    INPUT_RULE: 'swallowed',
  });
  assert.ok(run.r.status === 0 || run.r.status === 1, run.r.stderr + run.r.stdout);
  assert.equal(fs.existsSync(sarifPath), true, 'a user-named sarif-file must be kept');
  assert.equal(readActionOutput(run.outputFile, 'sarif_ready'), 'true',
    'a valid named SARIF file must set sarif_ready=true');
  fs.rmSync(run.tmp, { recursive: true, force: true });
  fs.rmSync(named, { recursive: true, force: true });
  fs.rmSync(sample, { recursive: true, force: true });
  console.log('  PASS  a user-named sarif-file is not deleted after the step');
}

{
  const action = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
  const startReady = action.indexOf('        SARIF_READY=false');
  const startReadable = action.indexOf('        SARIF_READABLE=false');
  const start = [startReady, startReadable].filter((i) => i >= 0).sort((a, b) => a - b)[0];
  const end = action.indexOf('        if [ "$INPUT_ANNOTATIONS"');
  assert.ok(start >= 0 && end > start, 'action.yml must decide sarif_ready before annotations');
  const readyBlock = action.slice(start, end);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-sarif-ready-'));
  const emptySarif = path.join(tmpDir, 'empty.sarif');
  const truncatedSarif = path.join(tmpDir, 'truncated.sarif');
  const validSarif = path.join(tmpDir, 'valid.sarif');
  fs.writeFileSync(emptySarif, '', 'utf8');
  fs.writeFileSync(truncatedSarif, '{"runs":[', 'utf8');
  fs.writeFileSync(validSarif, JSON.stringify({
    version: '2.1.0',
    runs: [{ results: [] }],
  }), 'utf8');

  const readyWith = (sarifPath) => spawnSync('bash', ['-lc',
    'EXIT_CODE=1; INPUT_SARIF_FILE="$1"; SARIF_PATH="$1";\n' + readyBlock +
    '\nprintf \'%s\' "$SARIF_READY"',
    'ready', sarifPath,
  ], { encoding: 'utf8' });

  const emptyReady = readyWith(emptySarif);
  assert.equal(emptyReady.status, 0, emptyReady.stderr);
  assert.equal(emptyReady.stdout, 'false',
    'empty named SARIF must set sarif_ready=false, got ' + JSON.stringify(emptyReady.stdout));

  const truncatedReady = readyWith(truncatedSarif);
  assert.equal(truncatedReady.status, 0, truncatedReady.stderr);
  assert.equal(truncatedReady.stdout, 'false',
    'truncated named SARIF must set sarif_ready=false, got ' + JSON.stringify(truncatedReady.stdout));

  const validReady = readyWith(validSarif);
  assert.equal(validReady.status, 0, validReady.stderr);
  assert.equal(validReady.stdout, 'true',
    'valid named SARIF must set sarif_ready=true, got ' + JSON.stringify(validReady.stdout));

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('  PASS  empty or truncated named SARIF leaves sarif_ready false');
}

// 13. format json stdout stays parseable JSON
{
  const sample = writeActionSample();
  const run = runActionScan({
    INPUT_PATH: sample,
    INPUT_FORMAT: 'json',
    INPUT_ANNOTATIONS: 'true',
    INPUT_RULE: 'swallowed',
  });
  assert.ok(run.r.status === 0 || run.r.status === 1, run.r.stderr + run.r.stdout);
  let parsed;
  try {
    parsed = JSON.parse(run.r.stdout);
  } catch (err) {
    fs.rmSync(run.tmp, { recursive: true, force: true });
    fs.rmSync(sample, { recursive: true, force: true });
    assert.fail('format json Action stdout must parse as JSON: ' + err.message + '\n' + run.r.stdout);
  }
  assert.ok(Array.isArray(parsed.findings), 'json stdout must contain findings');
  assert.ok(parsed.findings.length > 0, 'sample scan must report findings');
  const summary = fs.readFileSync(run.summaryFile, 'utf8');
  fs.rmSync(run.tmp, { recursive: true, force: true });
  fs.rmSync(sample, { recursive: true, force: true });
  assert.match(summary, /\| Rule \| Severity \| Location \| Message \|/);
  console.log('  PASS  Action stdout for format json is pure JSON and still writes the step summary');
}

{
  const helper = path.join(ROOT, 'bin', 'action-summary.mjs');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-summary-only-'));
  const sarifPath = path.join(tmpDir, 'out.sarif');
  const summaryPath = path.join(tmpDir, 'summary.md');
  const scan = spawnSync(process.execPath, [
    CLI, 'scan', FIXTURE_PROJECT, '--config', GOLDEN_CONFIG, '--lang', 'en', '--format', 'sarif', '--sarif', sarifPath,
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  assert.ok(scan.status === 0 || scan.status === 1);
  const quiet = spawnSync(process.execPath, [helper, sarifPath, '--summary-only'], {
    cwd: ROOT, encoding: 'utf8', timeout: 15000,
    env: { ...process.env, GITHUB_STEP_SUMMARY: summaryPath },
  });
  assert.equal(quiet.status, 0, quiet.stderr);
  assert.equal(quiet.stdout, '', 'summary-only must not print the human summary to stdout');
  assert.match(fs.readFileSync(summaryPath, 'utf8'), /\| Rule \| Severity \| Location \| Message \|/);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('  PASS  action-summary --summary-only writes the step summary without stdout');
}

// 14. helpUri anchors
{
  const reference = fs.readFileSync(path.join(ROOT, 'docs', 'reference.md'), 'utf8');
  const expected = {
    swallowed: 'rule-swallowed',
    'default-on-error': 'rule-default-on-error',
    'no-timeout': 'rule-no-timeout',
    'same-answer': 'rule-same-answer',
  };
  for (const [name, anchor] of Object.entries(expected)) {
    const meta = SARIF_RULES[name];
    assert.ok(meta.helpUri.endsWith('#' + anchor), name + ' helpUri must end with #' + anchor);
    assert.match(meta.help.markdown, new RegExp('docs/reference\\.md#' + anchor));
    assert.match(reference, new RegExp('<a id="' + anchor + '"></a>'));
  }
  const doc = buildSarif([
    { rule: 'swallowed', file: 'src/a.js', line: 12, label: 'empty catch', anchor: 'fnA' },
    { rule: 'default-on-error', file: 'src/b.js', line: 45, label: 'returns []', anchor: 'fnB' },
    { rule: 'no-timeout', file: 'src/c.js', line: 8, label: 'fetch without timeout', anchor: 'fnC' },
    { rule: 'same-answer', file: 'src/d.js', line: 3, label: 'same []', anchor: 'fnD' },
  ], { version: '0.6.0', root: ROOT, baseDir: ROOT });
  for (const rule of doc.runs[0].tool.driver.rules) {
    const anchor = rule.helpUri.split('#')[1];
    assert.ok(anchor, rule.id + ' helpUri must carry a fragment');
    assert.match(rule.helpUri, /#/);
    assert.match(reference, new RegExp('<a id="' + anchor + '"></a>'),
      rule.id + ' helpUri anchor must exist in docs/reference.md');
  }
  console.log('  PASS  SARIF helpUri values point at per-rule reference anchors');
}

// 15. workflow Actions are SHA-pinned
{
  const checkout = 'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803';
  const setup = 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38';
  const upload = 'github/codeql-action/upload-sarif@536ab0cf61cdc964bbc218ac93b5274e7c297b2c';
  for (const file of [
    '.github/workflows/ci.yml',
    '.github/workflows/action.yml',
    '.github/workflows/release.yml',
    'README.md',
    'docs/reference.md',
  ]) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    if (text.includes('actions/checkout@'))
      assert.match(text, new RegExp(checkout.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
        file + ' must pin actions/checkout to the v6.1.0 SHA');
    if (text.includes('actions/setup-node@'))
      assert.match(text, new RegExp(setup.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
        file + ' must pin actions/setup-node to the v6.5.0 SHA');
    assert.equal(/actions\/checkout@v\d/.test(text), false, file + ' must not float actions/checkout');
    assert.equal(/actions\/setup-node@v\d/.test(text), false, file + ' must not float actions/setup-node');
  }
  const action = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
  assert.match(action, new RegExp(upload.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(action, /# v4\.39\.7/);
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /uses:\s*wojnarowicz-dev\/looks-clean@main/);
  console.log('  PASS  workflow Actions are pinned to commit SHAs');
}

function writeSevenFindingSample() {
  const sample = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-seven-findings-'));
  for (let i = 0; i < 7; i++) {
    fs.writeFileSync(path.join(sample, 'disk' + i + '.js'), [
      "import fs from 'node:fs';",
      'export function load' + i + '(file) {',
      '  try {',
      "    return fs.readFileSync(file, 'utf8');",
      '  } catch (e) {',
      '  }',
      '}',
      '',
    ].join('\n'), 'utf8');
  }
  return sample;
}

function runActionScanAfterCorruptingSarif(overrides, corruptContents) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-action-corrupt-'));
  const outputFile = path.join(tmp, 'github-output');
  const summaryFile = path.join(tmp, 'step-summary.md');
  const runnerTemp = path.join(tmp, 'runner-temp');
  fs.writeFileSync(outputFile, '');
  fs.writeFileSync(summaryFile, '');
  fs.mkdirSync(runnerTemp);
  let script = actionScanScript();
  assert.match(script, /^EXIT_CODE=\$\?$/m, 'scan script must capture the CLI exit code');
  script = script.replace(
    /^EXIT_CODE=\$\?$/m,
    'EXIT_CODE=$?\nprintf \'%s\' "$CORRUPT_SARIF" > "$SARIF_PATH"',
  );
  const env = {
    ...process.env,
    GITHUB_ACTION_PATH: ROOT,
    GITHUB_OUTPUT: outputFile,
    GITHUB_STEP_SUMMARY: summaryFile,
    RUNNER_TEMP: runnerTemp,
    INPUT_PATH: FIXTURE_PROJECT,
    INPUT_RULE: 'swallowed',
    INPUT_FORMAT: 'sarif',
    INPUT_SARIF_FILE: path.join(tmp, 'looks-clean.sarif'),
    INPUT_FAIL_ON_FINDINGS: 'false',
    INPUT_ANNOTATIONS: 'false',
    CORRUPT_SARIF: corruptContents,
    ...overrides,
  };
  const r = spawnSync('bash', ['-c', script], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
    env,
  });
  return { r, tmp, outputFile, summaryFile, runnerTemp, env };
}

// 16. Default sarif/text formats must not zero the count when SARIF is unreadable
{
  const sample = writeSevenFindingSample();
  const jsonScan = spawnSync(process.execPath, [
    CLI, 'scan', sample, '--lang', 'en', '--format', 'json', '--rule', 'swallowed',
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  assert.ok(jsonScan.status === 0 || jsonScan.status === 1, jsonScan.stderr);
  const expected = JSON.parse(jsonScan.stdout).findings.length;
  assert.equal(expected, 7, 'seven swallowed handlers must produce 7 findings, got ' + expected);

  const cases = [
    ['empty', ''],
    ['truncated', '{"runs":['],
    ['corrupt', 'not-json'],
  ];
  for (const format of ['sarif', 'text']) {
    for (const [label, contents] of cases) {
      const run = runActionScanAfterCorruptingSarif({
        INPUT_PATH: sample,
        INPUT_FORMAT: format,
        INPUT_RULE: 'swallowed',
      }, contents);
      const count = readActionOutput(run.outputFile, 'findings_count');
      const ready = readActionOutput(run.outputFile, 'sarif_ready');
      const summary = fs.readFileSync(run.summaryFile, 'utf8');
      const leftovers = fs.readdirSync(run.runnerTemp);
      const stdout = run.r.stdout;
      fs.rmSync(run.tmp, { recursive: true, force: true });
      assert.ok(run.r.status === 0 || run.r.status === 1,
        format + ' ' + label + ' SARIF run failed: ' + run.r.stderr + stdout);
      assert.equal(count, '7',
        format + ' format with ' + label + ' SARIF must keep findings_count=7, got ' + JSON.stringify(count));
      assert.equal(ready, 'false',
        format + ' format with ' + label + ' SARIF must leave sarif_ready=false, got ' + JSON.stringify(ready));
      assert.match(summary, /7 finding/,
        format + ' format with ' + label + ' SARIF must populate the step summary: ' + summary);
      assert.equal(/0 findings|No findings/i.test(summary), false,
        format + ' format with ' + label + ' SARIF must not summarise findings as zero: ' + summary);
      assert.deepEqual(leftovers, [],
        format + ' format with ' + label + ' SARIF must leave RUNNER_TEMP empty, got ' + leftovers.join(', '));
      assert.equal(stdout.includes('"findings"'), false,
        format + ' format fallback must not print JSON findings to stdout: ' + stdout);
    }
  }

  fs.rmSync(sample, { recursive: true, force: true });
  console.log('  PASS  unreadable SARIF falls back to json counts for sarif and text formats');
}

{
  const sample = writeSevenFindingSample();
  for (const format of ['sarif', 'text']) {
    const run = runActionScan({
      INPUT_PATH: sample,
      INPUT_FORMAT: format,
      INPUT_RULE: 'swallowed',
      INPUT_SARIF_FILE: os.tmpdir(),
      INPUT_ANNOTATIONS: 'false',
      INPUT_FAIL_ON_FINDINGS: 'false',
    });
    const count = readActionOutput(run.outputFile, 'findings_count');
    const ready = readActionOutput(run.outputFile, 'sarif_ready');
    const summary = fs.readFileSync(run.summaryFile, 'utf8');
    const leftovers = fs.readdirSync(run.runnerTemp);
    const stdout = run.r.stdout;
    fs.rmSync(run.tmp, { recursive: true, force: true });
    assert.equal(run.r.status, 2,
      format + ' format must keep exit 2 when the SARIF write fails, got ' + run.r.status);
    assert.equal(count, '7',
      format + ' format must keep findings_count=7 after a SARIF write failure, got ' + JSON.stringify(count));
    assert.equal(ready, 'false',
      format + ' format must leave sarif_ready=false after a SARIF write failure, got ' + JSON.stringify(ready));
    assert.match(summary, /7 finding/,
      format + ' format must populate the step summary after a SARIF write failure: ' + summary);
    assert.match(summary, /could not look \(exit 2\)/,
      format + ' format summary must still say the scan could not look: ' + summary);
    assert.deepEqual(leftovers, [],
      format + ' format must leave RUNNER_TEMP empty after a SARIF write failure, got ' + leftovers.join(', '));
    assert.equal(stdout.includes('"findings"'), false,
      format + ' format fallback must not print JSON findings to stdout: ' + stdout);
  }
  fs.rmSync(sample, { recursive: true, force: true });
  console.log('  PASS  SARIF write failure still counts findings for sarif and text formats');
}
