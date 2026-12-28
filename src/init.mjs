// looks-clean — optional `init`: write a least-privilege GitHub Actions workflow.
//
// NOTHING HERE RUNS ON INSTALL. The command inspects the target directory
// read-only, prints or writes `.github/workflows/looks-clean.yml`, and stops.
// `--dry-run` prints the YAML and touches no file. An existing workflow is
// kept unless `--force` is given.
import fs from 'node:fs';
import path from 'node:path';
import { t } from './lang.mjs';
import { firstPositional, hasFlag, isFlagToken } from './args.mjs';
import { requireDirectory } from './input.mjs';
import { LANGUAGES, PAGE_EXTENSIONS, languagesJoined } from './languages.mjs';
import { errorCode, hasErrorCode } from './errors.mjs';

export const WORKFLOW_REL = path.join('.github', 'workflows', 'looks-clean.yml');

// Exact pins already used by this repository's own workflows.
export const CHECKOUT_SHA = 'd23441a48e516b6c34aea4fa41551a30e30af803';
export const SETUP_NODE_SHA = '249970729cb0ef3589644e2896645e5dc5ba9c38';

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage',
  '.next', '.nuxt', 'vendor', 'generated',
]);

const INIT_FLAGS = new Set(['dry-run', 'force', 'lang']);
const INIT_VALUE_FLAGS = new Set(['lang']);

const MARKERS = [
  ['package.json', 'JavaScript'],
  ['tsconfig.json', 'TypeScript'],
  ['jsconfig.json', 'JavaScript'],
  ['pom.xml', 'Java'],
  ['build.gradle', 'Java'],
  ['build.gradle.kts', 'Java'],
  ['pubspec.yaml', 'Dart'],
];

const EXT_TO_LANG = new Map();
for (const lang of LANGUAGES)
  for (const ext of lang.extensions) EXT_TO_LANG.set(ext, lang.name);
for (const ext of PAGE_EXTENSIONS) EXT_TO_LANG.set(ext, 'JavaScript');

/** Hardened workflow: deny by default, then contents: read, actions pinned to SHAs. */
export function workflowYaml() {
  return [
    'name: looks-clean',
    'on:',
    '  push:',
    '  pull_request:',
    '',
    'permissions: {}',
    '',
    'jobs:',
    '  looks-clean:',
    '    runs-on: ubuntu-24.04',
    '    permissions: { contents: read }',
    '    steps:',
    '      - uses: actions/checkout@' + CHECKOUT_SHA + ' # v6.1.0',
    '        with:',
    '          persist-credentials: false',
    '      - uses: actions/setup-node@' + SETUP_NODE_SHA + ' # v6.5.0',
    '        with:',
    '          node-version: 22',
    '      - run: npx looks-clean scan .',
    '',
  ].join('\n');
}

/**
 * @param {string[]} argv
 * @returns {string[]}
 */
function unknownFlags(argv) {
  /** @type {string[]} */
  const bad = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === undefined) continue;
    if (!isFlagToken(a) || a === '-q') {
      if (a === '-q') bad.push(a);
      continue;
    }
    const name = a.slice(2);
    if (INIT_VALUE_FLAGS.has(name)) {
      i++;
      continue;
    }
    if (!INIT_FLAGS.has(name)) bad.push(a);
  }
  return bad;
}

/**
 * Read-only layout detection. Marker files at the root, then a bounded walk
 * for source extensions this build already reads. Nothing is written.
 */
/**
 * @param {string} root
 */
export function inspectLayout(root) {
  /** @type {string[]} */
  const markers = [];
  /** @type {Set<string>} */
  const languages = new Set();

  for (const row of MARKERS) {
    const file = row[0];
    const lang = row[1];
    if (!file || !lang) continue;
    const p = path.join(root, file);
    try {
      if (fs.statSync(p).isFile()) {
        markers.push(file);
        languages.add(lang);
      }
    } catch (e) {
      if (!hasErrorCode(e, 'ENOENT')) throw e;
    }
  }

  const pub = path.join(root, 'pubspec.yaml');
  try {
    if (/^\s*flutter\s*:/m.test(fs.readFileSync(pub, 'utf8')))
      markers.push('flutter');
  } catch (e) {
    if (!hasErrorCode(e, 'ENOENT')) throw e;
  }

  /** @type {string[]} */
  const stack = [root];
  let seen = 0;
  const CAP = 400;
  while (stack.length && seen < CAP) {
    const dir = stack.pop();
    if (dir === undefined) break;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      if (hasErrorCode(e, 'ENOENT') || hasErrorCode(e, 'EACCES') || hasErrorCode(e, 'EPERM')) continue;
      throw e;
    }
    for (const e of entries) {
      if (seen >= CAP) break;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) stack.push(full);
        continue;
      }
      if (!e.isFile()) continue;
      seen++;
      const ext = path.extname(e.name).slice(1).toLowerCase();
      const lang = EXT_TO_LANG.get(ext);
      if (lang) languages.add(lang);
    }
  }

  return { markers, languages: [...languages] };
}

/**
 * @param {string} dest
 * @param {string} yaml
 */
function writeWorkflow(dest, yaml) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, yaml, { encoding: 'utf8' });
}

/** Run `init`. Exits the process: 0 on success, 2 when the command cannot proceed. */
/**
 * @param {string[]} argv
 */
export function runInit(argv) {
  const unknown = unknownFlags(argv);
  if (unknown.length) {
    console.error(t('initUnknownFlag', unknown[0]));
    process.exit(2);
  }

  const dryRun = hasFlag(argv, 'dry-run');
  const force = hasFlag(argv, 'force');
  const dirArg = firstPositional(argv, INIT_VALUE_FLAGS) || '.';
  const root = path.resolve(requireDirectory(dirArg, '[dir]'));
  const dest = path.join(root, WORKFLOW_REL);
  const yaml = workflowYaml();
  const layout = inspectLayout(root);

  const detected = layout.languages.length
    ? layout.languages.join(', ')
    : t('initNoSupportedSources', languagesJoined(t('listConjunction')));
  const markerNote = layout.markers.length ? layout.markers.join(', ') : t('initNoMarkers');

  if (dryRun) {
    console.error(t('initDetected', detected));
    console.error(t('initMarkers', markerNote));
    process.stdout.write(yaml);
    process.exit(0);
  }

  const existed = fs.existsSync(dest);
  if (existed && !force) {
    console.error(t('initExists', dest));
    console.error(t('initExistsHint'));
    process.exit(2);
  }

  try {
    writeWorkflow(dest, yaml);
  } catch (e) {
    console.error(t('initWriteFailed', dest, errorCode(e)));
    process.exit(2);
  }

  console.log(t('initDetected', detected));
  console.log(t('initMarkers', markerNote));
  console.log(t(existed ? 'initOverwrote' : 'initWrote', dest));
  process.exit(0);
}
