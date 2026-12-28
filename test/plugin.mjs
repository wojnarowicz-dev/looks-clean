// looks-clean — Claude Code plugin manifest and slash command.
//
// `/plugin install wojnarowicz-dev/looks-clean` reads `.claude-plugin/plugin.json`
// and the files it points at. A missing field, a version that drifted from
// package.json, or an empty command file would install a plugin that cannot
// tell Claude Code what to run. This layer checks those facts on disk.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const MANIFEST = path.join(ROOT, '.claude-plugin', 'plugin.json');
const COMMAND = path.join(ROOT, 'commands', 'looks-clean.md');
const MARKETPLACE = path.join(ROOT, '.claude-plugin', 'marketplace.json');

let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log('  ' + (ok ? 'ok    ' : 'FAIL  ') + name.padEnd(52) + (detail || ''));
};

console.log('looks-clean — Claude Code plugin manifest\n');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

check('plugin.json exists', fs.existsSync(MANIFEST), MANIFEST);
let plugin = null;
if (fs.existsSync(MANIFEST)) {
  try {
    plugin = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
    check('plugin.json is valid JSON', plugin !== null && typeof plugin === 'object' && !Array.isArray(plugin),
      typeof plugin);
  } catch (err) {
    check('plugin.json is valid JSON', false, String(err.message || err));
  }
}

if (plugin) {
  check('name is looks-clean', plugin.name === 'looks-clean', String(plugin.name));
  check('version matches package.json', plugin.version === pkg.version,
    'plugin ' + plugin.version + ', package ' + pkg.version);
  check('description is non-empty', typeof plugin.description === 'string' && plugin.description.trim().length > 0,
    plugin.description ? plugin.description.slice(0, 48) : 'missing');
  check('author.name is Aleksander Wojnarowicz',
    plugin.author && plugin.author.name === 'Aleksander Wojnarowicz',
    plugin.author ? String(plugin.author.name) : 'missing');
  check('license is MIT', plugin.license === 'MIT', String(plugin.license));
  const repo = typeof plugin.repository === 'string'
    ? plugin.repository
    : plugin.repository && plugin.repository.url;
  check('repository is non-empty', typeof repo === 'string' && repo.trim().length > 0, String(repo || 'missing'));
  check('repository names this GitHub project',
    typeof repo === 'string' && repo.includes('wojnarowicz-dev/looks-clean'),
    String(repo || 'missing'));
  check('keywords is a non-empty array',
    Array.isArray(plugin.keywords) && plugin.keywords.length > 0 &&
      plugin.keywords.every(k => typeof k === 'string' && k.trim().length > 0),
    Array.isArray(plugin.keywords) ? plugin.keywords.length + ' keywords' : 'missing');
}

check('commands/looks-clean.md exists', fs.existsSync(COMMAND), COMMAND);
if (fs.existsSync(COMMAND)) {
  const body = fs.readFileSync(COMMAND, 'utf8');
  check('commands/looks-clean.md is non-empty', body.trim().length > 0, body.trim().length + ' chars');
  check('the command tells Claude Code to run the CLI',
    /npx looks-clean scan/.test(body) || /looks-clean scan/.test(body),
    '');
  check('the command tells Claude Code to read the exit code',
    /exit code/i.test(body), '');
  check('the command forbids silencing checks',
    /without silencing|do not mute|do not silence|never mute/i.test(body), '');
}

check('marketplace.json exists', fs.existsSync(MARKETPLACE), MARKETPLACE);
if (fs.existsSync(MARKETPLACE)) {
  try {
    const market = JSON.parse(fs.readFileSync(MARKETPLACE, 'utf8'));
    check('marketplace.json is valid JSON', market !== null && typeof market === 'object', '');
    const entry = Array.isArray(market.plugins) ? market.plugins.find(p => p && p.name === 'looks-clean') : null;
    check('marketplace lists the looks-clean plugin', !!entry, entry ? entry.source : 'missing');
  } catch (err) {
    check('marketplace.json is valid JSON', false, String(err.message || err));
  }
}

console.log('\n  ' + (failed ? failed + ' failed' : 'the plugin manifest agrees with the package'));
process.exit(failed ? 1 : 0);
