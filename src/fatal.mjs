// looks-clean — one exit for a run that could not start or could not finish.
//
// A missing runtime dependency and an unexpected throw used to escape as
// Node's own crash: exit 1 and a stack trace. Exit 1 is this tool's code for
// "there are findings", so a clone that skipped `npm ci` looked like a scan
// that found something, and the stack looked like a defect in the project
// under scan. Both are "could not look", which is exit 2, and the sentence
// has to say what to do. The stack stays behind DEBUG=1 or --debug.
//
// The missing-dependency line is ASCII on purpose. Windows PowerShell 5.1
// mangles UTF-8 on stderr, and a refusal the operator cannot read is another
// silent failure.
import { t } from './lang.mjs';
import { errorMessage, hasErrorCode } from './errors.mjs';

export const FATAL_STOP = 'LOOKS_CLEAN_FATAL';

/**
 * @param {string[]} [argv]
 * @returns {boolean}
 */
export function debugEnabled(argv = process.argv) {
  return process.env.DEBUG === '1' || argv.includes('--debug');
}

/**
 * @param {unknown} err
 * @returns {boolean}
 */
export function isMissingDependency(err) {
  if (hasErrorCode(err, 'ERR_MODULE_NOT_FOUND') || hasErrorCode(err, 'MODULE_NOT_FOUND'))
    return true;
  const msg = errorMessage(err);
  return /Cannot find package ['"][^'"]+['"]/.test(msg) ||
    /Cannot find module ['"][^'"]+['"]/.test(msg);
}

/**
 * @param {unknown} err
 * @returns {string}
 */
export function missingDependencyName(err) {
  const msg = errorMessage(err);
  const named = msg.match(/Cannot find package ['"]([^'"]+)['"]/) ||
    msg.match(/Cannot find module ['"]([^'"]+)['"]/);
  let name = named && named[1] ? named[1] : 'web-tree-sitter';
  name = name.replace(/\\/g, '/');
  const fromModules = name.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
  if (fromModules && fromModules[1]) name = fromModules[1];
  if (name.includes('web-tree-sitter')) return 'web-tree-sitter';
  return name;
}

/**
 * Exact ASCII refusal for a missing runtime package.
 *
 * @param {string} name
 * @returns {string}
 */
export function missingDependencyLine(name) {
  return 'looks-clean: missing dependency "' + name + '". Run "npm ci" first.';
}

/**
 * @param {unknown} err
 * @returns {string}
 */
export function fatalMessage(err) {
  if (isMissingDependency(err)) return missingDependencyLine(missingDependencyName(err));
  return t('internalScanError', errorMessage(err));
}

/**
 * True when this throw is the stop signal after a fatal refusal was printed.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function isFatalStop(err) {
  return hasErrorCode(err, FATAL_STOP);
}

/**
 * Print the one-line refusal, and the stack only when debug is on.
 * Sets exit 2. Does not call process.exit: after the parser is loaded that
 * can abort on Windows and replace a clean 2 with a crash code.
 *
 * @param {unknown} err
 */
export function reportFatal(err) {
  console.error(fatalMessage(err));
  if (debugEnabled() && err instanceof Error && err.stack) console.error(err.stack);
  process.exitCode = 2;
}

/**
 * Stop the current module after a fatal refusal without process.exit.
 *
 * @param {unknown} err
 * @returns {never}
 */
export function stopAfterFatal(err) {
  reportFatal(err);
  const stop = new Error('looks-clean-fatal');
  /** @type {Error & { code?: string }} */
  const tagged = stop;
  tagged.code = FATAL_STOP;
  throw tagged;
}

/**
 * Install last-chance handlers so a throw after startup still exits 2.
 */
let fatalHandlersInstalled = false;

export function installFatalHandlers() {
  if (fatalHandlersInstalled) return;
  fatalHandlersInstalled = true;
  process.on('uncaughtException', err => {
    if (isFatalStop(err)) return;
    reportFatal(err);
    // Returning from this handler leaves Node running, and later code can
    // replace exit 2 with 0. Last-chance handlers have to stop the process.
    process.exit(2);
  });
  process.on('unhandledRejection', err => {
    if (isFatalStop(err)) return;
    reportFatal(err);
    process.exit(2);
  });
}
