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
const INIT_COMMAND = path.join(ROOT, 'commands', 'looks-clean-init.md');
const SKILL = path.join(ROOT, 'skills', 'looks-clean', 'SKILL.md');
const MARKETPLACE = path.join(ROOT, '.claude-plugin', 'marketplace.json');
const BIN = 'bin/looks-clean.mjs';
const BUNDLED = 'node "${CLAUDE_PLUGIN_ROOT}/' + BIN + '"';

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
  check('description is the Claude Code directory listing line',
    plugin.description === 'Detect dead code, broken imports, and leftover AI stubs before commit.',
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
  check('the command tells Claude Code to run the bundled CLI',
    body.includes(BUNDLED), BUNDLED);
  check('commands/looks-clean.md does not invoke npx',
    !body.includes('npx '), body.includes('npx ') ? 'found npx' : 'no npx');
  check('the command YAML description is a single string',
    /^---\n(?:.*\n)*?description: [^\n]+\n/m.test(body) &&
      !/^description:\s*[\[|>]/m.test(body),
    '');
  check('the command tells Claude Code to read the exit code',
    /exit code/i.test(body), '');
  check('the command forbids silencing checks',
    /without silencing|do not mute|do not silence|never mute/i.test(body), '');
}

check('commands/looks-clean-init.md exists', fs.existsSync(INIT_COMMAND), INIT_COMMAND);
if (fs.existsSync(INIT_COMMAND)) {
  const body = fs.readFileSync(INIT_COMMAND, 'utf8');
  check('commands/looks-clean-init.md is non-empty', body.trim().length > 0, body.trim().length + ' chars');
  check('the init command runs the bundled CLI with --dry-run',
    body.includes(BUNDLED + ' init --dry-run'), BUNDLED + ' init --dry-run');
  check('commands/looks-clean-init.md does not invoke npx',
    !/\bnpx\b/.test(body), /\bnpx\b/.test(body) ? 'found npx' : 'no npx');
  check('the init command YAML description is a single string',
    /^---\n(?:.*\n)*?description: [^\n]+\n/m.test(body) &&
      !/^description:\s*[\[|>]/m.test(body),
    '');
  check('the init command writes the workflow only after confirmation',
    /confirm/i.test(body) && body.includes('.github/workflows/looks-clean.yml'), '');
  const write = body.split('## Write')[1] || '';
  check('the init command passes the same directory on write',
    /\$ARGUMENTS/.test(write) && /same path after `init`/.test(write), '');
}

check('skills/looks-clean/SKILL.md exists', fs.existsSync(SKILL), SKILL);
if (fs.existsSync(SKILL)) {
  const skill = fs.readFileSync(SKILL, 'utf8');
  check('the skill tells Claude Code to run the bundled CLI',
    skill.includes(BUNDLED), BUNDLED);
  check('skills/looks-clean/SKILL.md does not invoke npx',
    !skill.includes('npx '), skill.includes('npx ') ? 'found npx' : 'no npx');
  check('the skill YAML description is a single string',
    /^---\n(?:.*\n)*?description: [^\n]+\n/m.test(skill) &&
      !/^description:\s*[\[|>]/m.test(skill),
    '');
}

check('package.json bin entry is the bundled CLI',
  pkg.bin && pkg.bin['looks-clean'] === BIN, String(pkg.bin && pkg.bin['looks-clean']));
check('the bundled CLI file exists', fs.existsSync(path.join(ROOT, BIN)), BIN);

check('LICENSE is in the repository root', fs.existsSync(path.join(ROOT, 'LICENSE')), 'LICENSE');
{
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const prose = readme.replace(/```[\s\S]*?```/g, '');
  const words = prose.match(/[A-Za-z0-9][A-Za-z0-9'+.-]*/g) || [];
  check('README.md has at least 40 words outside code blocks',
    words.length >= 40, words.length + ' words');
  const examples = [...readme.matchAll(/\bnpx looks-clean\b/g)];
  check('README.md shows at least 3 working examples',
    examples.length >= 3, examples.length + ' examples');
  check('README.md shows the Marketplace Action pin',
    readme.includes('uses: wojnarowicz-dev/looks-clean@v0'), '');
}
{
  const action = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
  check('action.yml uses composite or node24',
    /using:\s*['"]?(composite|node24)['"]?/.test(action) && !/using:\s*['"]?node20['"]?/.test(action),
    (action.match(/using:\s*.+/) || ['missing'])[0]);
  const name = (action.match(/^name:\s*['"]?([^'"\n]+)['"]?\s*$/m) || [])[1];
  check('action.yml name is unique looks-clean', name === 'looks-clean', String(name || 'missing'));
  const desc = (action.match(/^description:\s*['"]([^'"]+)['"]/m) || [])[1] || '';
  check('action.yml description is at most 125 characters',
    desc.length > 0 && desc.length <= 125, desc.length + ' chars');
  check('action.yml branding is check-circle green',
    /branding:\s*\n\s*icon:\s*['"]check-circle['"]\s*\n\s*color:\s*['"]green['"]/.test(action), '');
}
{
  const hooksPath = path.join(ROOT, '.pre-commit-hooks.yaml');
  check('.pre-commit-hooks.yaml exists', fs.existsSync(hooksPath), hooksPath);
  if (fs.existsSync(hooksPath)) {
    const hooks = fs.readFileSync(hooksPath, 'utf8');
    check('.pre-commit-hooks.yaml names the looks-clean hook',
      /id:\s*looks-clean/.test(hooks) && /entry:\s*looks-clean scan/.test(hooks), '');
  }
}
{
  const required = ['cli', 'static-analysis', 'code-quality', 'github-action', 'claude-code',
    'developer-tools', 'mit', 'dead-code', 'linter', 'ai-code-review', 'ci'];
  const missing = required.filter(k => !(pkg.keywords || []).includes(k));
  check('package.json keywords include the Marketplace set', missing.length === 0,
    missing.length ? 'missing: ' + missing.join(', ') : required.length + ' required');
}
{
  const attrs = fs.existsSync(path.join(ROOT, '.gitattributes'))
    ? fs.readFileSync(path.join(ROOT, '.gitattributes'), 'utf8')
    : '';
  check('.gitattributes has no export-ignore or filter',
    !/\bexport-ignore\b|\bexport-subst\b|\bfilter\b/.test(attrs),
    attrs ? 'checked' : 'no .gitattributes');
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
