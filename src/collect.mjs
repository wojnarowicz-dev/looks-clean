// looks-clean — finding the files, and turning each one into sites.
//
// INLINE <script> IS READ. Pages keep JavaScript inside HTML, and in the
// material this tool was built against that is where most of the error handling
// lives. Skipping it would leave the scanner reporting a small, tidy number of
// findings on a project whose riskiest code it never opened — a clean-looking
// answer produced by not looking, which is the thing this tool is against.
//
// HTML COMMENTS ARE BLANKED FIRST. Without that, the word "<script>" written
// inside a comment — which is how pages get documented — is taken as an opening
// tag and paired with a closing tag a hundred lines later, so CSS and prose
// reach the parser as JavaScript. The comment body is replaced with spaces and
// the NEWLINES ARE KEPT, or every line number in the report drifts.
import fs from 'node:fs';
import path from 'node:path';
import { parserFor, syntaxFor } from './parser.mjs';
import { SOURCE_EXT, PAGE_EXT, isDeclarationFile } from './languages.mjs';
import { tryReadSource } from './input.mjs';
import { analyse } from './ir.mjs';
import { errorCode } from './errors.mjs';

/** @typedef {import('./types.mjs').LoadedConfig} LoadedConfig */
/** @typedef {import('./types.mjs').FileBuckets} FileBuckets */
/** @typedef {import('./types.mjs').IrProject} IrProject */
/** @typedef {import('./types.mjs').FunctionSite} FunctionSite */
/** @typedef {import('./types.mjs').HandlerSite} HandlerSite */
/** @typedef {import('./types.mjs').ReadSite} ReadSite */

// Both matchers are built from src/languages.mjs, so a language cannot be
// readable here and unmentioned in the sentence that lists what is read.
const SCRIPT_EXT = SOURCE_EXT;
const HTML_EXT = PAGE_EXT;

// HOW MUCH WAS NOT READ, AND UNDER WHICH RULE.
//
// This exists because of one measured failure. Pointed at node-red, the tool
// read 11 files of a repository holding 308 JavaScript sources and printed
// `findings: 0`. node-red keeps its source under `packages/node_modules/`, and
// the built-in `**/node_modules/**` exclusion removed the whole project — in
// silence. That is `findings: 0` meaning "I did not look", which is the exact
// defect this tool reports in other people's code, committed by this tool.
//
// A count of skipped DIRECTORIES would not have carried the signal: every
// project skips node_modules, so "1 directory excluded" is the same line on a
// healthy run and on that one. What distinguishes them is how much source was
// behind the exclusion, so the files are counted.
//
// THE COUNT IS BOUNDED. Walking a real node_modules to the last file would cost
// more than the analysis. Each excluded directory is walked until CAP source
// files have been seen and then reported as "at least CAP" — which is honest,
// cheap, and enough: the reader needs to know the order of magnitude of what
// was not looked at, not its exact size.
const NOT_READ_CAP = 500;

// A COUNT THAT COULD NOT BE COMPLETED SAYS SO, and this project's own
// self-check is why. The first version of this function swallowed the failure to
// list a subdirectory — `catch { continue; }`, with a comment arguing that the
// directory was excluded anyway. Rule 1 reported it against the four neighbours
// in this file that do better, and it was right: a number whose whole job is to
// say how much was NOT read must not quietly undercount when part of it could
// not be counted. Both a hit budget and a failed listing make the answer a floor
// rather than a total, and the report prints ">=" for either.
/**
 * @param {string} dir
 * @param {number} budget
 * @returns {{ files: number, partial: boolean }}
 */
function countSourcesUnder(dir, budget) {
  let n = 0;
  let partial = false;
  /** @type {string[]} */
  const stack = [dir];
  while (stack.length && n < budget) {
    const next = stack.pop();
    if (next === undefined) break;
    let entries;
    try {
      entries = fs.readdirSync(next, { withFileTypes: true });
      // looks-clean: ok — `partial` IS the record: the caller prints it as ">=", so the number says it is a floor
    } catch {
      partial = true;
      continue;
    }
    for (const e of entries) {
      if (n >= budget) break;
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) stack.push(path.join(e.parentPath || e.path || next, e.name));
      else if (SCRIPT_EXT.test(e.name) || HTML_EXT.test(e.name)) n++;
    }
  }
  return { files: n, partial: partial || n >= budget };
}

/**
 * @param {string} dir
 * @param {LoadedConfig} cfg
 * @param {FileBuckets | null} [acc]
 * @param {string} [root]
 * @returns {FileBuckets}
 */
export function collectFiles(dir, cfg, acc = null, root = dir) {
  const top = acc === null;
  if (!acc) acc = { script: [], html: [], excludedDirs: [], excludedFiles: 0, unreadableDirs: [] };
  const scanRoot = path.resolve(root);
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    // A directory that cannot be listed is not silently skipped: everything
    // under it drops out of every population, and a smaller population produces
    // fewer findings, which reads as cleaner code.
    acc.unreadableDirs.push({ dir, code: errorCode(e) });
    return acc;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    const p = path.join(dir, e.name);
    // Symlinks are skipped rather than followed. A link can point outside the
    // tree, or back into it, and either one changes the population without
    // changing the files a reader thinks were scanned.
    if (e.isSymbolicLink()) continue;
    // Match exclusions against the path relative to the scan root, never
    // against ancestor directories that happen to be named Test or Build.
    const rel = path.relative(scanRoot, p).replace(/\\/g, '/');
    const pattern = cfg.excludedBy(rel);
    if (pattern) {
      if (e.isDirectory()) {
        const counted = countSourcesUnder(p, NOT_READ_CAP);
        acc.excludedDirs.push({ dir: p, pattern, files: counted.files, capped: counted.partial });
      } else if (SCRIPT_EXT.test(e.name) || HTML_EXT.test(e.name) || isDeclarationFile(e.name)) {
        acc.excludedFiles++;
      }
      continue;
    }
    if (e.isDirectory()) { collectFiles(p, cfg, acc, scanRoot); continue; }
    if (!e.isFile()) continue;
    // Always skip declaration files, even when excludeDefaults is off. They
    // match the TypeScript extension and contain type-only import() nodes
    // that are not runtime reads. The matcher is case-insensitive, so
    // `foo.D.TS` is skipped on Windows the same way `foo.d.ts` is.
    if (isDeclarationFile(e.name)) {
      acc.excludedFiles++;
      continue;
    }
    if (HTML_EXT.test(e.name)) acc.html.push(p);
    else if (SCRIPT_EXT.test(e.name)) acc.script.push(p);
  }
  if (top) {
    const byPath = (/** @type {string} */ a, /** @type {string} */ b) =>
      a.replace(/\\/g, '/').localeCompare(b.replace(/\\/g, '/'));
    acc.script.sort(byPath);
    acc.html.sort(byPath);
  }
  return acc;
}

/**
 * Relative path with forward slashes and no leading `./`.
 *
 * @param {string} root
 * @param {string} file
 * @returns {string}
 */
export function relFromRoot(root, file) {
  let rel = path.relative(root, file).replace(/\\/g, '/');
  if (rel.startsWith('./')) rel = rel.slice(2);
  return rel || path.basename(file).replace(/\\/g, '/');
}

/**
 * The one sentence about what was not read, or null.
 *
 * It is printed on EVERY run that excluded something, not only on suspicious
 * ones. A threshold ("warn when more was skipped than read") would be a number
 * from thin air, and the line is cheap: a reader who can see that 308 files sat
 * behind one exclusion does not need the tool to have an opinion about it.
 */
/**
 * @param {FileBuckets} files
 * @param {(p: string) => string} [rel]
 */
export function notReadSummary(files, rel = (p => p)) {
  const dirs = files.excludedDirs || [];
  const behind = dirs.reduce((a, d) => a + d.files, 0);
  if (!dirs.length && !files.excludedFiles) return null;
  const worst = [...dirs].sort((a, b) => b.files - a.files).slice(0, 3)
    .filter(d => d.files > 0)
    .map(d => rel(d.dir) + '/ (' + (d.capped ? '>=' : '') + d.files + ', ' + d.pattern + ')');
  return {
    dirs: dirs.length,
    files: files.excludedFiles,
    behind,
    capped: dirs.some(d => d.capped),
    worst,
  };
}

// GENERATED AND BUNDLED FILES ARE NOT PART OF ANYBODY'S CONVENTION.
//
// The first real project this was run against shipped `supabase-js-2.112.4.js`
// — a 200 KB bundle on seven lines — beside the seventeen files somebody
// actually wrote. It contributed 105 "functions" and 4 "error handlers" to the
// population, and then supplied the NEIGHBOURS quoted in the report: three
// citations of `supabase-js-2.112.4.js:7`, offered to the reader as evidence
// about their own code. A comparison drawn against a minifier's output is
// worse than no comparison, because it looks like one.
//
// The test is the shape of the file, not its name. `*.min.js` catches some of
// them and misses every bundle that kept its own name — which is most of them.
// A line a thousand characters long was not written by hand.
const GENERATED_LINE = 1000;

/**
 * @param {string} src
 * @returns {string | null}
 */
function looksGenerated(src) {
  if (/\/\/[#@]\s*sourceMappingURL=/.test(src)) return 'source map comment';
  let longest = 0, start = 0;
  for (let i = 0; i <= src.length; i++) {
    if (i === src.length || src[i] === '\n') {
      let end = i;
      if (end > start && src[end - 1] === '\r') end--;
      if (end - start > longest) longest = end - start;
      if (longest >= GENERATED_LINE) return 'line of ' + longest + ' characters';
      start = i + 1;
    }
  }
  return null;
}

/**
 * @param {string} src
 * @returns {string}
 */
function blankOutHtmlComments(src) {
  return src.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' '));
}

/**
 * @param {string} raw
 * @returns {Array<{ content: string, lineOffset: number }>}
 */
export function scriptsFromHtml(raw) {
  const src = blankOutHtmlComments(raw);
  /** @type {Array<{ content: string, lineOffset: number }>} */
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(src)) !== null) {
    const attrs = m[1] || '';
    if (/\bsrc\s*=\s*["']/i.test(attrs)) continue;              // loaded from a file we read separately
    const typeMatch = attrs.match(/\btype\s*=\s*["']([^"']*)["']/i);
    if (typeMatch) {
      const ty = (typeMatch[1] ?? '').toLowerCase();
      if (ty && !/javascript|module|ecmascript/.test(ty)) continue;   // ld+json and friends
    }
    const content = m[2] ?? '';
    const before = src.slice(0, m.index + m[0].indexOf(content));
    out.push({ content, lineOffset: before.split(/\r?\n/).length - 1 });
  }
  return out;
}

/**
 * Reads every file and returns the merged site lists.
 *
 * A file that will not parse is RECORDED, not dropped. Its sites are missing
 * from every population it should have joined, and the report has to be able to
 * say so — otherwise a syntax error in one large file quietly shrinks the
 * evidence behind every finding in its directory.
 */
/**
 * @param {FileBuckets} files
 * @param {string} root
 * @param {{ includeGenerated?: boolean }} [opts]
 * @returns {Promise<IrProject>}
 */
export async function readProject(files, root, { includeGenerated = false } = {}) {
  /** @param {string} f */
  const rel = f => relFromRoot(root, f);
  /** @type {{ functions: FunctionSite[], handlers: HandlerSite[], reads: ReadSite[] }} */
  const all = { functions: [], handlers: [], reads: [] };
  /** @type {string[]} */
  const parseErrors = [];
  /** @type {Array<{ file: string, why: string }>} */
  const generated = [];
  let filesRead = 0;
  let htmlBlocks = 0;

  for (const f of files.script) {
    const src = tryReadSource(f);
    if (src === null) continue;
    if (!includeGenerated) {
      const why = looksGenerated(src);
      if (why) { generated.push({ file: rel(f), why }); continue; }
    }
    filesRead++;
    const parser = await parserFor(f);
    const tree = parser.parse(src);
    if (!tree) { parseErrors.push(rel(f)); continue; }
    const ir = analyse(tree, rel(f), 0, syntaxFor(f));
    if (ir.hasParseError) parseErrors.push(rel(f));
    all.functions.push(...ir.functions);
    all.handlers.push(...ir.handlers);
    all.reads.push(...ir.reads);
  }

  for (const f of files.html) {
    const src = tryReadSource(f);
    if (src === null) continue;
    const blocks = scriptsFromHtml(src);
    if (!blocks.length) continue;
    filesRead++;
    const parser = await parserFor('page.ts');
    const syn = syntaxFor('page.ts');
    for (const b of blocks) {
      htmlBlocks++;
      const tree = parser.parse(b.content);
      if (!tree) {
        if (!parseErrors.includes(rel(f))) parseErrors.push(rel(f));
        continue;
      }
      const ir = analyse(tree, rel(f), b.lineOffset, syn);
      if (ir.hasParseError && !parseErrors.includes(rel(f))) parseErrors.push(rel(f));
      all.functions.push(...ir.functions);
      all.handlers.push(...ir.handlers);
      all.reads.push(...ir.reads);
    }
  }

  return { ...all, filesRead, htmlBlocks, parseErrors, generated, rel };
}
