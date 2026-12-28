// looks-clean — the parsers, and which vocabulary goes with each.
//
// ONE GRAMMAR FOR JAVASCRIPT AND TYPESCRIPT. TypeScript is a superset of
// JavaScript, so `tree-sitter-typescript` reads .js, .mjs, .cjs, .ts and .mts.
// Only JSX needs the separate tsx grammar: `<Foo />` is a syntax error under the
// plain one, and a file that fails to parse contributes no sites — which would
// show up as a smaller population and no message at all, i.e. exactly the silent
// zero this tool exists to find.
//
// JAVA IS A THIRD GRAMMAR AND A SECOND VOCABULARY. The grammar was the easy
// half: `tree-sitter-java` ships its own .wasm and loads through the same two
// calls. The half that matters is `syntaxFor` — a grammar with no entry in
// src/syntax/ parses the file perfectly and then answers "no" to every question
// the rules ask, which reads as a clean file. The two are returned together
// here so that adding one without the other is not something a caller can do.
//
// THE WASM PATH GOES THROUGH THE MODULE RESOLVER, not through the current
// working directory. Resolving it against cwd works only when the tool is
// started from its own directory — that is, never after `npm i -g`.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as JS from './syntax/js.mjs';
import * as JAVA from './syntax/java.mjs';
import * as DART from './syntax/dart.mjs';
import { errorWithCode } from './errors.mjs';

/** @typedef {import('./types.mjs').Syntax} Syntax */
/** @typedef {import('./types.mjs').TsParser} TsParser */
/** @typedef {'ts' | 'tsx' | 'java' | 'dart'} GrammarKind */

const require = createRequire(import.meta.url);
// THE DART GRAMMAR IS CARRIED, NOT INSTALLED, and that is a decision rather
// than a shortcut. It is published only inside a package whose install script
// compiles a native binding it ships no prebuild for, so `npm i` fails on any
// machine without Python and a C++ toolchain — measured, on Windows. Declaring
// it optional would have installed cleanly and left Dart quietly unavailable,
// which is this tool's own subject matter. The file, its licence, its version
// and its sha256 are in vendor/, and the vocabulary layer refuses to go on if
// the bytes are not the ones recorded there.
/** @param {string} f */
const VENDOR = f => fileURLToPath(new URL('../vendor/' + f, import.meta.url));

/** @type {Record<GrammarKind, string> | null} */
let wasmPaths = null;

/**
 * Resolve grammar files on first use, so a missing package is a thrown error
 * the CLI can turn into exit 2 rather than a crash during module load.
 *
 * @returns {Record<GrammarKind, string>}
 */
function grammarPaths() {
  if (wasmPaths) return wasmPaths;
  try {
    wasmPaths = {
      ts: require.resolve('tree-sitter-typescript/tree-sitter-typescript.wasm'),
      tsx: require.resolve('tree-sitter-typescript/tree-sitter-tsx.wasm'),
      java: require.resolve('tree-sitter-java/tree-sitter-java.wasm'),
      dart: VENDOR('tree-sitter-dart.wasm'),
    };
    return wasmPaths;
  } catch (err) {
    throw errorWithCode(
      err instanceof Error ? err.message : String(err),
      'ERR_MODULE_NOT_FOUND');
  }
}

const SYNTAX = { ts: JS, tsx: JS, java: JAVA, dart: DART };

/** @type {Map<GrammarKind, TsParser>} */
const cache = new Map();

/** @type {typeof import('web-tree-sitter').Parser | null} */
let Parser = null;
/** @type {typeof import('web-tree-sitter').Language | null} */
let Language = null;

/**
 * @returns {Promise<void>}
 */
async function loadTreeSitter() {
  if (Parser && Language) return;
  try {
    const mod = await import('web-tree-sitter');
    Parser = mod.Parser;
    Language = mod.Language;
  } catch (err) {
    throw errorWithCode(
      err instanceof Error ? err.message : String(err),
      'ERR_MODULE_NOT_FOUND');
  }
}

/**
 * @param {GrammarKind} kind
 * @returns {Promise<TsParser>}
 */
async function get(kind) {
  const hit = cache.get(kind);
  if (hit) return hit;
  await loadTreeSitter();
  if (!Parser || !Language) throw errorWithCode('web-tree-sitter failed to load', 'ERR_MODULE_NOT_FOUND');
  await Parser.init();
  const wasm = grammarPaths()[kind];
  if (!wasm) throw errorWithCode('no grammar path for ' + kind, 'ERR_MODULE_NOT_FOUND');
  const lang = await Language.load(wasm);
  const p = new Parser();
  p.setLanguage(lang);
  cache.set(kind, p);
  return p;
}

/**
 * @param {string} file
 * @returns {GrammarKind}
 */
export function grammarFor(file) {
  if (/\.java$/i.test(file)) return 'java';
  if (/\.dart$/i.test(file)) return 'dart';
  return /\.(tsx|jsx)$/i.test(file) ? 'tsx' : 'ts';
}

/**
 * @param {string} file
 * @returns {Syntax}
 */
export function syntaxFor(file) {
  return /** @type {Syntax} */ (SYNTAX[grammarFor(file)]);
}

/**
 * @param {string} file
 * @returns {Promise<TsParser>}
 */
export async function parserFor(file) {
  return get(grammarFor(file));
}

export { grammarPaths as GRAMMAR_PATHS };
