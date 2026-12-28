// looks-clean — `init` writes a GitHub Actions workflow, and only when asked.
//
// The command is optional: nothing on install may create the file. `--dry-run`
// prints the YAML and leaves the tree untouched. An existing workflow is kept
// unless `--force` is given. Paths go through `path.join`, so the same checks
// hold on Linux and on Windows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const CLI = path.join(ROOT, 'bin', 'looks-clean.mjs');
const WORKFLOW_REL = path.join('.github', 'workflows', 'looks-clean.yml');
const COMMAND = path.join(ROOT, 'commands', 'looks-clean-init.md');
const CHECKOUT_SHA = 'd23441a48e516b6c34aea4fa41551a30e30af803';
const SETUP_NODE_SHA = '249970729cb0ef3589644e2896645e5dc5ba9c38';
const BUNDLED_DRY_RUN = 'node "${CLAUDE_PLUGIN_ROOT}/bin/looks-clean.mjs" init --dry-run';

let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log('  ' + (ok ? 'ok    ' : 'FAIL  ') + name.padEnd(52) + (detail || ''));
};

const run = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], {
  cwd,
  encoding: 'utf8',
  maxBuffer: 1e9,
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-init-'));
const cleanup = () => {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* a temp dir left behind harms nothing */ }
};

const workflowPath = (dir) => path.join(dir, WORKFLOW_REL);

function freshProject(name, files) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, body] of Object.entries(files || {})) {
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, body);
  }
  return dir;
}

console.log('looks-clean — init writes a workflow, and only when asked\n');

// ---------------------------------------------------------------- pinned SHAs
{
  const ci = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  check('this repo pins actions/checkout to the expected SHA',
    ci.includes('actions/checkout@' + CHECKOUT_SHA), CHECKOUT_SHA);
  check('this repo pins actions/setup-node to the expected SHA',
    ci.includes('actions/setup-node@' + SETUP_NODE_SHA), SETUP_NODE_SHA);
}

// ---------------------------------------------------------------- --dry-run
{
  const dir = freshProject('dry-run', {
    'package.json': '{"name":"sample-web-app","private":true}\n',
    'src/app.js': 'export const n = 1;\n',
  });
  const before = fs.readdirSync(dir).sort().join(',');
  const r = run(['init', dir, '--dry-run', '--lang', 'en'], ROOT);
  const out = (r.stdout || '') + (r.stderr || '');
  check('--dry-run exits 0', r.status === 0, 'exit ' + r.status);
  check('--dry-run writes no workflow file', !fs.existsSync(workflowPath(dir)),
    fs.existsSync(workflowPath(dir)) ? 'file exists' : 'absent');
  check('--dry-run creates no .github directory',
    !fs.existsSync(path.join(dir, '.github')), '');
  check('--dry-run leaves the project listing unchanged',
    fs.readdirSync(dir).sort().join(',') === before, fs.readdirSync(dir).join(','));
  check('--dry-run stdout contains permissions:',
    (r.stdout || '').includes('permissions:'), '');
  check('--dry-run stdout contains contents: read',
    /contents:\s*read/.test(r.stdout || ''), '');
  check('--dry-run stdout contains the pinned checkout SHA',
    (r.stdout || '').includes(CHECKOUT_SHA), '');
  check('--dry-run stdout contains the pinned setup-node SHA',
    (r.stdout || '').includes(SETUP_NODE_SHA), '');
  check('--dry-run prints no ASCII art banner',
    !/[╔╗╚╝║═]/.test(out) && !/^#{3,}\s/m.test(r.stdout || ''), '');
}

// ---------------------------------------------------------------- fresh write
{
  const dir = freshProject('fresh', {
    'pubspec.yaml': 'name: sample_dart_app\n',
    'lib/main.dart': 'void main() {}\n',
  });
  const r = run(['init', dir, '--lang', 'en'], ROOT);
  const dest = workflowPath(dir);
  const body = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : '';
  check('fresh init exits 0', r.status === 0, 'exit ' + r.status + ' ' +
    String(r.stderr || r.stdout).trim().split(/\r?\n/).slice(-1)[0].slice(0, 50));
  check('fresh init writes .github/workflows/looks-clean.yml',
    fs.existsSync(dest), dest);
  check('written workflow contains permissions:',
    body.includes('permissions:'), '');
  check('written workflow grants contents: read',
    /contents:\s*read/.test(body), '');
  check('written workflow pins checkout to a 40-char SHA',
    body.includes('actions/checkout@' + CHECKOUT_SHA), '');
  check('written workflow pins setup-node to a 40-char SHA',
    body.includes('actions/setup-node@' + SETUP_NODE_SHA), '');
  check('written workflow uses LF line endings',
    body.length > 0 && !body.includes('\r'), body.includes('\r') ? 'CRLF' : 'LF');
}

// ---------------------------------------------------------------- refuse overwrite
{
  const dir = freshProject('refuse', {
    'package.json': '{"name":"sample-web-app"}\n',
  });
  const dest = workflowPath(dir);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const sentinel = '# sentinel — do not overwrite\n';
  fs.writeFileSync(dest, sentinel);
  const r = run(['init', dir, '--lang', 'en'], ROOT);
  const kept = fs.readFileSync(dest, 'utf8');
  const err = String(r.stderr || '') + String(r.stdout || '');
  check('init without --force refuses to overwrite', r.status !== 0, 'exit ' + r.status);
  check('refused overwrite leaves the existing file unchanged',
    kept === sentinel, kept.slice(0, 40));
  check('refusal message names the existing workflow',
    /looks-clean\.yml/.test(err) && /--force/.test(err),
    err.trim().split(/\r?\n/).slice(-1)[0].slice(0, 60));
}

// ---------------------------------------------------------------- --force
{
  const dir = freshProject('force', {
    'pom.xml': '<project></project>\n',
    'src/Main.java': 'class Main {}\n',
  });
  const dest = workflowPath(dir);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, '# old workflow\n');
  const r = run(['init', dir, '--force', '--lang', 'en'], ROOT);
  const body = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : '';
  check('--force exits 0', r.status === 0, 'exit ' + r.status);
  check('--force replaces the existing workflow',
    body.includes(CHECKOUT_SHA) && !body.includes('# old workflow'), '');
}

// ---------------------------------------------------------------- default directory
{
  const dir = freshProject('cwd-default', {
    'package.json': '{"name":"sample-web-app"}\n',
  });
  const r = run(['init', '--dry-run', '--lang', 'en'], dir);
  check('init without a path argument uses the current directory',
    r.status === 0 && (r.stdout || '').includes(CHECKOUT_SHA), 'exit ' + r.status);
  check('init without a path still writes nothing on --dry-run',
    !fs.existsSync(workflowPath(dir)), '');
}

// ---------------------------------------------------------------- Windows-style relative path
{
  const dir = freshProject('rel-path', {
    'package.json': '{"name":"sample-web-app"}\n',
  });
  const nested = path.join(dir, 'nested');
  fs.mkdirSync(nested);
  const r = run(['init', nested, '--dry-run', '--lang', 'en'], ROOT);
  check('init accepts a nested directory path',
    r.status === 0 && (r.stdout || '').includes('permissions:'), 'exit ' + r.status);
}

// ---------------------------------------------------------------- unknown flags
{
  const dir = freshProject('unknown-flag', {
    'package.json': '{"name":"sample-web-app"}\n',
  });
  const nested = path.join(dir, 'app');
  fs.mkdirSync(nested);
  fs.writeFileSync(path.join(nested, 'package.json'), '{"name":"nested-app"}\n');
  const r = run(['init', '--json', 'out.json', nested, '--dry-run', '--lang', 'en'], dir);
  const err = String(r.stderr || '') + String(r.stdout || '');
  check('init rejects a scan flag such as --json', r.status !== 0, 'exit ' + r.status);
  check('rejected --json names the unknown flag',
    /--json/.test(err), err.trim().split(/\r?\n/).slice(-1)[0].slice(0, 60));
  check('rejected --json writes no workflow in the current directory',
    !fs.existsSync(workflowPath(dir)), '');
  check('rejected --json writes no workflow in the named directory',
    !fs.existsSync(workflowPath(nested)), '');
}

// ---------------------------------------------------------------- plugin command
{
  check('commands/looks-clean-init.md exists', fs.existsSync(COMMAND), COMMAND);
  if (fs.existsSync(COMMAND)) {
    const body = fs.readFileSync(COMMAND, 'utf8');
    check('looks-clean-init.md invokes the bundled CLI dry-run',
      body.includes(BUNDLED_DRY_RUN), BUNDLED_DRY_RUN);
    check('looks-clean-init.md contains zero npx',
      !/\bnpx\b/.test(body), /\bnpx\b/.test(body) ? 'found npx' : 'no npx');
    check('looks-clean-init.md writes only after the user confirms',
      /confirm/i.test(body) && body.includes('.github/workflows/looks-clean.yml'), '');
    const write = body.split('## Write')[1] || '';
    check('looks-clean-init.md passes the same directory on write',
      /\$ARGUMENTS/.test(write) && /same path after `init`/.test(write), '');
  }
}

// ---------------------------------------------------------------- never on install
{
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const scripts = pkg.scripts || {};
  const installHooks = ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish']
    .filter(name => scripts[name]);
  check('package.json has no install hook that could run init',
    installHooks.length === 0, installHooks.join(', ') || 'none');
}

cleanup();

console.log('\n  ' + (failed ? failed + ' failed' : 'init writes a workflow only when asked'));
process.exit(failed ? 1 : 0);
