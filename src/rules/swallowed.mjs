// Rule 1 — a handler that swallows the failure and leaves no trace.
//
// THIS IS THE WEAKEST OF THE FOUR, DELIBERATELY, AND IT IS NOT THE HEADLINE.
// eslint (no-empty), the Dart analyzer (empty_catches) and the C# analyzer
// (AL0115) already report an empty catch, and they report it without needing to
// read the rest of the project. Anything this rule finds on its own, a linter
// the reader already runs finds too.
//
// It earns its place here for two reasons and no others:
//
//   1. WHEN THERE ARE NEIGHBOURS, it stops being a rule and becomes a
//      comparison: "9 of the 11 handlers in this file record what happened;
//      these 2 do not". That sentence is not in any linter's vocabulary,
//      because a linter has no population.
//   2. It supplies the OTHER rules' evidence. A handler that swallows AND
//      answers `[]` is one site breaking two rules, and the ranking merges them
//      into one decision rather than two lines of noise.
//
// WHAT COUNTS AS A TRACE is defined in ir.mjs, and the definition matters more
// than the rule: a handler leaves a trace when it USES THE FAILURE at all —
// touches its own error binding, rethrows, logs, or writes to something
// error-shaped. A list of approved logging calls was tried first and was wrong
// in both directions on the first real file it met.
import { t } from '../lang.mjs';
import { groupPeers, layerLabel } from '../layer.mjs';

/** @typedef {import('../types.mjs').HandlerSite} HandlerSite */
/** @typedef {import('../types.mjs').IrProject} IrProject */
/** @typedef {import('../types.mjs').RuleContext} RuleContext */
/** @typedef {import('../types.mjs').Finding} Finding */
/** @typedef {import('../types.mjs').SkippedSite} SkippedSite */

export const id = 'swallowed';
export const needsPopulation = false;

// A TAGGED ANSWER IS A TRACE IN THE INTERFACE, and leaving it out was wrong.
// A handler shaped `.catch(() => ({ known: false, value: null }))` logs nothing
// and never touches its binding, so the first version of this rule reported
// every well-behaved handler in the project as a swallower — including the very
// neighbours rule 2 quotes back to the reader as the convention. The rule is
// "no log AND no trace in the interface"; handing the outcome to the caller is
// that trace, and it is the better one.
/** @param {HandlerSite} h */
const leavesTrace = h =>
  h.effects.usesBinding || h.effects.logs || h.effects.rethrows ||
  h.effects.assignsErrorTarget || (h.answer && h.answer.kind === 'tagged') ||
  h.effects.handlesFailure || Boolean(h.effects.cleanup);

// Node's existsSync contract is "false when the path cannot be read". The
// shim is recognised only when BOTH are true: the function is existsSync
// (including exports.existsSync / module.exports.existsSync), and the
// guarded call is accessSync/statSync/lstatSync. A catch that returns
// false anywhere else is still a swallowed failure.
/** @param {HandlerSite} h */
const isExistsSyncShim = h => {
  if (h.kind !== 'catch' || !h.answer) return false;
  const answeredFalse = h.answer.value === 'false' || h.answer.text === 'false';
  if (!answeredFalse) return false;
  const fn = String(h.fnName || '');
  const op = String(h.opLabel || '');
  return /(?:^|\.)existsSync$/i.test(fn) &&
    /(?:^|\.)(?:accessSync|statSync|lstatSync)$/.test(op);
};

// An explicit fallback inside a catch block (returning a value, assigning the
// same target written in try, or continuing an enclosing loop) is handled
// separately from a silent swallow; ambiguous returns remain rule 2's business.
/** @param {HandlerSite} h */
const isExplicitFallback = h =>
  !leavesTrace(h) && h.kind === 'catch' && Boolean(h.effects && h.effects.explicitFallback);

/**
 * @param {IrProject} ir
 * @param {RuleContext} ctx
 */
export function run(ir, ctx) {
  // Only handlers standing over something that can fail for reasons outside
  // this program, plus genuinely empty ones. A swallowed failure of the
  // program's own arithmetic is a linter's business; a swallowed failure of the
  // network is this tool's.
  const candidates = ir.handlers.filter(h =>
    (h.family !== null || h.effects.empty) && !isExplicitFallback(h) &&
    !isExistsSyncShim(h));

  const { peersOf } = groupPeers(candidates, {
    // Grouped by family, the same way rules 2, 3 and 4 group. A file-wide
    // group of 'all handlers' is coarser evidence about any one site, and a
    // coarser group is a larger population, which the score would read as a
    // STRONGER claim. Same notion of 'the same kind of work' everywhere.
    keyOf: h => h.lang + ' ' + (h.family || 'none'),
    minpop: ctx.minpop,
    mode: ctx.layerMode,
    // A layer where nobody records anything cannot show this handler deviating
    // from its neighbours, so the ladder looks one rung further out before
    // settling for a plain observation.
    hasConvention: members => members.some(leavesTrace),
  });

  /** @type {Finding[]} */
  const findings = [];
  /** @type {SkippedSite[]} */
  const skipped = [];

  for (const h of candidates) {
    if (leavesTrace(h)) continue;

    const peers = peersOf(h);
    const speaking = peers ? peers.members.filter(leavesTrace) : [];
    const silent = peers ? peers.members.filter(m => !leavesTrace(m)) : [];

    // A population exists only when somebody in the layer does it the other way.
    // Without that, this is a plain observation and is scored as one.
    const hasPopulation = peers && !peers.tooFew && speaking.length > 0;

    const where = h.opLabel ? h.opLabel : h.fnName;
    const anchor = [h.fnName, h.kind, h.opLabel || ''].join('/');

    findings.push({
      rule: id,
      file: h.file,
      line: h.line,
      anchor,
      label: t('r1Label', where),
      meta: {
        unit: h.fnName + '@' + (h.family || 'none'),
        peers: hasPopulation ? peers.members.length : 0,
        safe: hasPopulation ? speaking.length : 0,
        odd: hasPopulation ? silent.length : 1,
        conf: hasPopulation ? speaking.length / peers.members.length : undefined,
        layer: hasPopulation ? peers.name : null,
        layerKind: hasPopulation ? peers.kind : null,
        family: h.family,
        handler: h.kind,
      },
      detail: {
        snippet: h.snippet,
        alone: !hasPopulation,
        layerText: hasPopulation ? layerLabel(peers, t) : null,
        neighbours: hasPopulation
          ? speaking.slice(0, 3).map(m => ({
            file: m.file, line: m.line,
            note: (m.opLabel || m.fnName) + ' — ' +
              (m.effects.rethrows ? t('nbRethrows') : m.effects.logs ? t('nbLogs') : t('nbUsesError')),
          }))
          : [],
      },
    });
  }

  return { findings, skipped };
}
