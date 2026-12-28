#!/usr/bin/env node
// looks-clean — one entry point.
//
// `scan` is a module that reads process.argv on import, so the dispatcher swaps
// argv and imports it. That keeps the detector runnable on its own
// (`node src/scan.mjs ./src`) as well as through this command, which matters
// when something goes wrong and the layer above is the suspect.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { t } from './lang.mjs';
import { firstPositional, valueOf, VALUE_FLAGS } from './args.mjs';
import { RULE_IDS, NEEDS_POPULATION } from './rules/index.mjs';
import { errorCode } from './errors.mjs';
import { installFatalHandlers, isFatalStop, reportFatal } from './fatal.mjs';
import { help, rules as rulesScreen } from './usage.mjs';

installFatalHandlers();

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = HERE;
/** @param {string} f */
const mod = f => new URL('file://' + path.join(SRC, f).replace(/\\/g, '/')).href;

/** @type {Record<string, { module: string | null, arg: string, descKey: string, options: string | null }>} */
const COMMANDS = {
  init: {
    module: null,
    arg: '[dir]',
    descKey: 'cmdInit',
    options: '--dry-run  --force',
  },
  scan: {
    module: 'scan.mjs',
    // A PLACEHOLDER THAT NAMES LANGUAGES GOES STALE THE DAY ONE IS ADDED, and
    // did: this one still said js-or-ts after 0.2.0 shipped reading Java, one
    // line above a description that named all three. Nothing compares the two,
    // so the page contradicted itself and every gate stayed green. The list of
    // languages is stated once, in the description below, where it is already
    // kept; the argument is just a directory.
    arg: '<dir>',
    descKey: 'cmdScan',
    options: '--rule ' + RULE_IDS.join(',') + '  --layer file|dir|root  --minpop 3  --top 15  --verbose  --quiet, -q  --json <file>  --format text|json|sarif|github  --sarif <file>  --all  --fail-on-state  --debug',
  },
  diff: { module: null, arg: '<previous.json> <current.json>', descKey: 'cmdDiff', options: '--all (also show unchanged findings)' },
  rank: { module: null, arg: '<run.json> [more.json...]', descKey: 'cmdRank', options: '--top 20' },
  rules: { module: null, arg: '', descKey: 'cmdRules', options: null },
};

/** @param {number} [code] @returns {never} */
const usage = (code = 0) => help(COMMANDS, code);

const [cmd, ...rest] = process.argv.slice(2);

const isMcp = cmd === '--mcp' || cmd === 'mcp';
if (isMcp) {
  try {
    const { startMcpServer } = await import(mod('mcp.mjs'));
    await new Promise((resolve) => {
      const rl = startMcpServer(process.stdin, process.stdout);
      rl.on('close', resolve);
    });
    process.exit(0);
  } catch (err) {
    reportFatal(err);
    // Stop here. Falling through would treat `mcp` as an unknown command
    // and could let later dispatch replace exit 2.
  }
} else {
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') usage(0);
  if (cmd === '--version' || cmd === '-v') {
    const { createRequire } = await import('node:module');
    console.log(createRequire(import.meta.url)('../package.json').version);
    process.exit(0);
  }
  const command = COMMANDS[cmd];
  if (!command) {
    console.error(t('unknownCommand', cmd));
    console.error('');
    usage(2);
  }

  if (cmd === 'rules') rulesScreen(RULE_IDS, NEEDS_POPULATION);

  if (cmd === 'init') {
    const { runInit } = await import(mod('init.mjs'));
    runInit(rest);
  }

  if (rest.length === 0) {
    console.error(t('inputMissingArg', cmd + ' ' + command.arg));
    process.exit(2);
  }

  // THE POSITIONAL ARGUMENTS OF `diff` AND `rank` ARE FOUND WITH THE SAME LIST
  // THE SCAN USES, and that is a correction rather than tidiness.
  //
  // Both commands carried their own hand-written set of value-taking flags. Both
  // sets were short: `diff` knew about `--lang`, `rank` about `--top` and
  // `--lang`, and neither knew about `--config`. So `rank run.json --config x.json`
  // put `x.json` on the list of snapshots to read, the read failed, and the
  // command exited 2 — reported by the README gate, which runs every command the
  // documentation shows.
  //
  // One list, in src/args.mjs, and a new value-taking flag has one place to be
  // added rather than three.
  /**
   * @param {string[]} argv
   * @returns {string[]}
   */
  const positionals = (argv) => {
    /** @type {string[]} */
    const out = [];
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === undefined) continue;
      if (a === '-q' || a.startsWith('--')) {
        if (a.startsWith('--') && VALUE_FLAGS.has(a.slice(2))) i++;
        continue;
      }
      out.push(a);
    }
    return out;
  };

  if (cmd === 'diff') {
    const { readSnapshot, printDiff } = await import(mod('snapshot.mjs'));
    const files = positionals(rest);
    if (files.length !== 2) {
      console.error(t('diffNeedsTwo'));
      process.exit(2);
    }
    const prevFile = files[0];
    const currFile = files[1];
    if (prevFile === undefined || currFile === undefined) {
      console.error(t('diffNeedsTwo'));
      process.exit(2);
    }
    const d = printDiff(readSnapshot(prevFile), readSnapshot(currFile),
      { showUnchanged: rest.includes('--all') });
    // The exit code carries information for CI: 1 = there are new findings.
    process.exit(d.added.length ? 1 : 0);
  }

  if (cmd === 'rank') {
    const { readSnapshot } = await import(mod('snapshot.mjs'));
    const { printRanking } = await import(mod('rank.mjs'));
    const files = positionals(rest);
    const top = Number(valueOf(rest, 'top', 20)) || 20;
    if (files.length === 0) {
      console.error(t('rankNeedsOne'));
      process.exit(2);
    }
    /** @type {import('../src/types.mjs').ScanResult[]} */
    const snaps = [];
    for (const f of files) {
      // A SNAPSHOT THAT WILL NOT READ STOPS THE COMMAND. Skipping it and ranking
      // the rest would print a shorter list with no explanation — a smaller
      // number that reads as an improvement.
      try {
        snaps.push(readSnapshot(f));
      } catch (e) {
        const err = /** @type {unknown} */ (e);
        console.error(t('snapshotUnreadable', f, errorCode(err)));
        process.exit(2);
      }
    }
    printRanking(snaps, { top });
    process.exit(0);
  }

  // INPUT VALIDATION — one place, before anything is parsed. Without it a
  // non-existent path produces a raw ENOENT with a stack trace, which reads as
  // "the tool crashed" rather than "you mistyped a path". It is safe to exit here
  // because no wasm grammar has been loaded yet.
  {
    const { requireDirectory } = await import(mod('input.mjs'));
    requireDirectory(firstPositional(rest), command.arg);
  }

  const moduleName = command.module;
  if (!moduleName) {
    usage(2);
  }
  process.argv = [process.argv[0] ?? 'node', path.join(SRC, moduleName), ...rest];
  try {
    await import(mod(moduleName));
  } catch (err) {
    if (!isFatalStop(err)) reportFatal(err);
  }
}
