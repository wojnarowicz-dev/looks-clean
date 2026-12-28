// Rule 3 — a read with no time limit, standing next to reads that have one.
//
// THIS IS THE RULE THE TOOL WAS NAMED FOR. A read that never returns is not an
// error anywhere in the program: no catch runs, no branch is taken, nothing is
// logged, no counter moves. The screen keeps whatever it already had — an empty
// list under a spinner — and stays that way. Every other rule here catches a
// failure that was handled badly; this one catches a failure that was never
// handled because it never arrived.
//
// AND IT IS THE ONE NO LINTER CAN STATE. "Every fetch needs a timeout" is
// either ignored or, worse, obeyed with a number pulled out of the air. The
// sentence worth saying is the comparative one:
//
//     saveOrder has a time limit, saveProfile does not, and they are the same layer.
//
// That claim can only be made by a tool that has read the rest of the project,
// and it comes with its own fix: whatever limit the neighbours use.
//
// WHY GROUPING IS BY FAMILY. `fetch` and `supabase.rpc` are not comparable: a
// project may reasonably put its own deadline on one and rely on the client's
// for the other. Two supabase calls in one file, one with a deadline and one
// without, is a real inconsistency. Grouping by exact callee text instead would
// leave every group with one member, and the rule would find nothing while
// saying nothing — which is the failure this whole tool is named after.
import path from 'node:path';
import { t } from '../lang.mjs';
import { groupPeers, layerLabel } from '../layer.mjs';

/** @typedef {import('../types.mjs').ReadSite} ReadSite */
/** @typedef {import('../types.mjs').IrProject} IrProject */
/** @typedef {import('../types.mjs').RuleContext} RuleContext */
/** @typedef {import('../types.mjs').Finding} Finding */
/** @typedef {import('../types.mjs').SkippedSite} SkippedSite */

export const id = 'no-timeout';
export const needsPopulation = true;

// TEST, CONFORMANCE AND BENCHMARK FILES ARE NOT PRODUCTION LAYERS.
//
// A default run already skips `test/`, `*.test.*` and `*.spec.*` while reading,
// because a test file's shape is dictated by what each test is testing. Protocol
// conformance suites and benchmark scripts often sit outside those names, and a
// scan that turns the defaults off reads test code too. In all three, a fetch
// with no deadline is usually the case under measurement, not a neighbour that
// forgot the convention the rest of the file keeps. Production HTTP calls stay
// in the population and are still reported.
const NON_PRODUCTION_DIR = /^(?:tests?|spec|__tests__|conformance(?:-tests)?|benchmarks?|bench|(?:.*-)?test-suites?)$/i;
const NON_PRODUCTION_FILE = /\.(?:test|spec|bench)\.[^.]+$/i;
const BENCHMARK_SCRIPT = /^(?:benchmark|bench)\.[^.]+$/i;

/**
 * @param {string} file
 * @param {string | undefined} root
 * @returns {boolean}
 */
function isNonProductionPath(file, root) {
  // Reads store `file` relative to the scan root, so a directory named
  // `conformance` is visible only when it sits below that root. Scanning the
  // directory itself, or `scan .` from inside it, leaves the same files as
  // `protocol.js`. The resolved root's own name is the missing segment.
  //
  // Parent segments of the root are not consulted. This repository's planted
  // production fixture lives under `test/fixtures/project`, and a scan of that
  // directory must still report the unguarded fetch in `net.js`.
  if (root) {
    const rootBase = path.basename(path.resolve(String(root)));
    if (NON_PRODUCTION_DIR.test(rootBase)) return true;
  }
  const parts = String(file || '').replace(/\\/g, '/').split('/').filter(Boolean);
  if (!parts.length) return false;
  const base = parts[parts.length - 1] ?? '';
  if (parts.slice(0, -1).some(dir => NON_PRODUCTION_DIR.test(dir))) return true;
  return NON_PRODUCTION_FILE.test(base) || BENCHMARK_SCRIPT.test(base);
}

/**
 * @param {IrProject} ir
 * @param {RuleContext} ctx
 */
export function run(ir, ctx) {
  // `parse` and `storage` are excluded: JSON.parse and localStorage.getItem are
  // synchronous and cannot hang, so a "missing timeout" on them would be a
  // finding about nothing. Keeping them in would inflate every population they
  // touched and weaken the real ones.
  //
  // Non-production paths are excluded for the same reason a default run does
  // not read test directories: they are not a layer this rule can compare.
  const candidates = ir.reads.filter(r =>
    r.family !== 'parse' && r.family !== 'storage' && !isNonProductionPath(r.file, ctx.root));

  const { peersOf } = groupPeers(candidates, {
    keyOf: r => r.lang + ' ' + r.family,
    minpop: ctx.minpop,
    mode: ctx.layerMode,
    hasConvention: members => members.some(m => m.guard),
  });

  /** @type {Finding[]} */
  const findings = [];
  /** @type {SkippedSite[]} */
  const skipped = [];

  for (const r of candidates) {
    if (r.guard) continue;

    const peers = peersOf(r);
    if (!peers || peers.tooFew) {
      skipped.push({
        rule: id, file: r.file, line: r.line,
        label: t('r3Label', r.fnName, r.callee),
        cause: 'too-few-peers',
        reason: t('tooFewPeers', peers ? peers.members.length : 0, ctx.minpop),
      });
      continue;
    }

    const guarded = peers.members.filter(m => m.guard);
    const bare = peers.members.filter(m => !m.guard);
    if (guarded.length === 0) {
      // Nobody in this layer sets a deadline. That is a decision about the
      // layer, not a deviation inside it, and this tool does not have an
      // opinion about it. Counted and shown under --verbose, never as a finding.
      skipped.push({
        rule: id, file: r.file, line: r.line,
        label: t('r3Label', r.fnName, r.callee),
        cause: 'no-convention',
        reason: t('noConvention'),
      });
      continue;
    }

    // THE ODD ONE OUT HAS TO BE ODD. A finding is allowed only when
    // `odd > 0 && safe > 0 && odd < safe`. A 50/50 tie is not an outlier, and
    // a layer with one guarded read and 179 bare ones is a layer whose
    // convention is "no timeout". Flagging the majority as outliers is the
    // opposite of the sentence this rule exists to say.
    const odd = bare.length;
    const safe = guarded.length;
    if (!(odd > 0 && safe > 0 && odd < safe)) {
      skipped.push({
        rule: id, file: r.file, line: r.line,
        label: t('r3Label', r.fnName, r.callee),
        cause: 'not-minority',
        reason: t('notMinority', safe, odd),
      });
      continue;
    }

    // The fix names the mechanism the neighbours already use, not a mechanism
    // in general. The commonest one wins, so the advice matches the file.
    /** @type {Map<string, number>} */
    const tally = new Map();
    for (const g of guarded) {
      if (!g.guard) continue;
      tally.set(g.guard, (tally.get(g.guard) || 0) + 1);
    }
    const preferred = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? '';

    findings.push({
      rule: id,
      file: r.file,
      line: r.line,
      anchor: r.callee + '@' + r.fnName,
      label: t('r3Label', r.fnName, r.callee),
      meta: {
        unit: r.fnName + '@' + r.family,
        peers: peers.members.length,
        safe: guarded.length,
        odd: bare.length,
        conf: guarded.length / peers.members.length,
        layer: peers.name,
        layerKind: peers.kind,
        family: r.family,
        guard: preferred,
      },
      detail: {
        callee: r.callee,
        guard: preferred,
        layerText: layerLabel(peers, t),
        neighbours: guarded.slice(0, 4).map(m => ({
          file: m.file, line: m.line,
          note: m.fnName + ' — ' + m.guard,
        })),
      },
    });
  }

  return { findings, skipped };
}
