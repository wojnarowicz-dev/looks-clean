// looks-clean — the run snapshot, and the difference between runs.
//
// WHY. Without this, every run makes you read the same findings from scratch
// and you cannot see what was added. The question is not "what is wrong" but
// "what is wrong SINCE LAST TIME".
//
// THE FINGERPRINT CARRIES NO LINE NUMBER. That is the one decision here that
// really matters. Line numbers shift on every unrelated edit — if they entered
// the fingerprint, adding an import at the top of a file would wipe out every
// old finding and re-issue it as NEW. The fingerprint rests on semantic
// identity: rule + file + anchor (the function, the read, the handler). The
// line number travels alongside, as information.
//
// FILE PATH != IMMUTABLE FINGERPRINT. Moving a module changes the path, and the
// finding shows up as NEW + GONE. That is a deliberate trade-off: without the
// path, two different sites sharing an anchor name merge into one.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { t } from './lang.mjs';
import { summaryOf } from './summary.mjs';
import { valueOf, hasFlag } from './args.mjs';
import { errorCode, errorMessage, parseJson, isRecord, errorWithCode } from './errors.mjs';

/** @typedef {import('./types.mjs').Finding} Finding */
/** @typedef {import('./types.mjs').ScanResult} ScanResult */
/** @typedef {import('./types.mjs').ScanCounts} ScanCounts */
/** @typedef {import('./types.mjs').LoadedConfig} LoadedConfig */
/** @typedef {import('./types.mjs').SnapshotDiff} SnapshotDiff */
/** @typedef {import('./types.mjs').PreparedRun} PreparedRun */

export const SNAPSHOT_VERSION = 1;

/**
 * @param {{ detector?: string, rule?: string, file?: string, anchor?: string }} f
 * @returns {string}
 */
export function fingerprint(f) {
  const key = [f.detector, f.rule, f.file, f.anchor].join(String.fromCharCode(0));
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
}

// The snapshot path is not a threshold. If it stayed in `args`, every run
// written to a different file would look like a run with different settings and
// the diff would warn about it on EVERY comparison.
/**
 * @param {string[] | undefined} args
 * @returns {string[]}
 */
function stripSnapshotFlags(args) {
  /** @type {string[]} */
  const out = [];
  const list = args || [];
  for (let i = 0; i < list.length; i++) {
    const token = list[i];
    if (token === '--json' || token === '--sarif' || token === '--format') { i++; continue; }
    if (token !== undefined) out.push(token);
  }
  return out;
}

// COLLISIONS. A semantic anchor is not enough: two `.catch(() => [])` handlers
// on the same call in the same file have an identical anchor. They are told
// apart by the ordinal of their occurrence IN DOCUMENT ORDER (`~2`, `~3`). Not
// a perfect identifier — inserting a new matching site BEFORE an existing one
// shifts the numbering and shows up as NEW + GONE — but line numbers shift on
// every edit, and these do not.
/**
 * @param {{ detector: string, root: string | undefined, args: string[], counts: ScanCounts, findings: Finding[], cfg?: LoadedConfig | null }} payload
 * @returns {ScanResult}
 */
export function buildSnapshot({ detector, root, args, counts, findings, cfg }) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  let withIds = findings.map(f => {
    const base = { detector, ...f };
    const fp = fingerprint(base);
    const n = (seen.get(fp) || 0) + 1;
    seen.set(fp, n);
    return { id: n === 1 ? fp : fp + '~' + n, ...base };
  });

  // MUTES ARE APPLIED HERE, not while reading files. The place was read and
  // counted towards the population — it only disappeared from the report. A
  // mute that worked like an exclusion would weaken the very rule that caught
  // it.
  //
  // UNIT IDENTIFIER. One site often breaks several rules at once — a handler
  // that swallows AND returns []. Muting by `id` would need two entries for one
  // decision, which is a sign the wrong thing is being muted: the decision is
  // about the SITE, not the rule.
  /** @type {Map<string, number>} */
  const unitSeen = new Map();
  /** @type {Map<string, string>} */
  const unitIds = new Map();
  for (const f of withIds) {
    const ukey = [detector, f.file, (f.meta && f.meta.unit) || f.anchor].join('|');
    if (!unitIds.has(ukey)) {
      const base = fingerprint({ detector, rule: '', file: f.file, anchor: (f.meta && f.meta.unit) || f.anchor });
      const n = (unitSeen.get(base) || 0) + 1;
      unitSeen.set(base, n);
      unitIds.set(ukey, n === 1 ? base : base + '~' + n);
    }
    f.unitId = unitIds.get(ukey);
  }

  let mutedCount = 0;
  if (cfg && cfg.mute && cfg.mute.size) {
    const before = withIds.length;
    withIds = withIds.filter(f => !cfg.isMuted(f.id) && !cfg.isMuted(f.unitId));
    mutedCount = before - withIds.length;
  }

  return {
    mutedCount,
    // COMMENT MUTES ARE COUNTED LATER, AND THE RECORD SAYS SO ANYWAY. They
    // cannot be applied here, because a mute is a comment on a line and the
    // line is only known once the finding exists. Declared here regardless,
    // so the written key order does not depend on how far a run got, and
    // filled in by runSnapshot below.
    mutedByCommentCount: 0,
    // Filled in by runSnapshot, once the mutes are applied and the finding
    // count is the one a reader would act on. Declared here for the key order.
    summary: null,
    version: SNAPSHOT_VERSION,
    tool: 'looks-clean',
    detector,
    root,
    args: stripSnapshotFlags(args),
    createdAt: new Date().toISOString(),
    counts: counts || {},
    findings: withIds,
  };
}

// A FAILED WRITE IS A USAGE ERROR, NOT A CRASH.
//
// THE WRITE IS IN TWO PHASES. A single writeFileSync onto the snapshot means an
// interrupted run — Ctrl+C, a full disk, a killed terminal — leaves a half
// written file where the baseline used to be. The next run cannot read it.
// Writing beside the target and renaming into place makes the swap atomic:
// after any interruption the file on disk is either the whole previous snapshot
// or the whole new one, never a prefix of either. Rename is only atomic within
// one directory, so the temporary file is a sibling, never in the system temp
// folder.
/**
 * @param {string} file
 * @param {ScanResult} snap
 * @returns {string | null}
 */
export function writeSnapshot(file, snap) {
  const target = path.resolve(file);
  const dir = path.dirname(target);
  const tmp = path.join(dir, '.' + path.basename(target) + '.tmp-' + process.pid);
  try {
    fs.mkdirSync(dir, { recursive: true });
    // Checked before writing anything: renaming ONTO a directory fails with a
    // platform-dependent code, and the hint below has to stay accurate.
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
      throw errorWithCode('cannot write over a directory', 'EISDIR');
    }
    fs.writeFileSync(tmp, JSON.stringify(snap, null, 2) + '\n');
    fs.renameSync(tmp, target);
  } catch (e) {
    // looks-clean: ok — the failure that matters is reported two lines below; a leftover temp file is not a second one
    try { fs.rmSync(tmp, { force: true }); } catch { /* nothing else to do */ }
    console.error('');
    console.error(t('snapshotWriteFailed', file, errorCode(e)));
    if (errorCode(e) === 'EISDIR') console.error(t('snapshotWriteHintDir'));
    // NOT process.exit(2). By this point the tree-sitter wasm module is loaded
    // and holds async handles; exiting from under them aborts the process on
    // Windows and replaces a clean exit 2 with a crash code. Setting the exit
    // code and letting the run finish reaches the same status without the abort.
    process.exitCode = 2;
    return null;
  }
  return file;
}

/**
 * @param {string} file
 * @returns {ScanResult}
 */
export function readSnapshot(file) {
  const parsed = parseJson(fs.readFileSync(file, 'utf8'));
  if (!isRecord(parsed)) throw new Error(t('snapshotBadVersion', parsed, SNAPSHOT_VERSION));
  if (parsed.version !== SNAPSHOT_VERSION)
    throw new Error(t('snapshotBadVersion', parsed.version, SNAPSHOT_VERSION));
  return /** @type {ScanResult} */ (parsed);
}

// What counts as a CHANGE at the same fingerprint: the strength of the evidence
// or the state. A shifted line number alone is not a change.
const CHANGED_FIELDS = ['kind', 'peers', 'guarded', 'odd', 'conf', 'value'];

/**
 * @param {ScanResult | null | undefined} oldSnap
 * @param {ScanResult} newSnap
 * @returns {SnapshotDiff}
 */
export function diffSnapshots(oldSnap, newSnap) {
  const before = new Map((oldSnap ? oldSnap.findings : []).map(f => [f.id, f]));
  const after = new Map(newSnap.findings.map(f => [f.id, f]));

  /** @type {Finding[]} */
  const added = [];
  /** @type {Finding[]} */
  const gone = [];
  /** @type {Finding[]} */
  const changed = [];
  /** @type {Finding[]} */
  const unchanged = [];
  for (const [id, f] of after) {
    const b = before.get(id);
    if (!b) { added.push(f); continue; }
    /** @type {string[]} */
    const changes = [];
    for (const k of CHANGED_FIELDS) {
      const key = /** @type {keyof import('./types.mjs').FindingMeta} */ (k);
      const ov = b.meta ? b.meta[key] : undefined;
      const nv = f.meta ? f.meta[key] : undefined;
      if (ov !== undefined || nv !== undefined) {
        const os = Array.isArray(ov) ? ov.length : ov;
        const ns = Array.isArray(nv) ? nv.length : nv;
        if (String(os) !== String(ns)) changes.push(k + ': ' + os + ' -> ' + ns);
      }
    }
    if (changes.length) changed.push({ ...f, changes, wasLine: b.line });
    else unchanged.push(f);
  }
  for (const [id, f] of before) if (!after.has(id)) gone.push(f);

  return { added, gone, changed, unchanged };
}

/**
 * @param {ScanResult} oldSnap
 * @param {ScanResult} newSnap
 * @param {{ showUnchanged?: boolean }} [opts]
 * @returns {SnapshotDiff}
 */
export function printDiff(oldSnap, newSnap, { showUnchanged = false } = {}) {
  const d = diffSnapshots(oldSnap, newSnap);

  // A DATE THAT IS NOT A DATE USED TO END THE COMMAND. `new Date(x).toISOString()`
  // throws RangeError on anything it cannot parse, and nothing caught it: a
  // snapshot with a damaged `createdAt` — truncated, hand-edited, written by
  // something else — produced a stack trace instead of a comparison, and the
  // reader lost the diff over a decorative field.
  //
  // THE COMPARISON IS NOT AFFECTED BY THIS FIELD. The findings are intact and
  // mean exactly what they meant, so the right answer is to do the diff and
  // say the timestamp is unknown. Refusing the whole comparison would be the
  // opposite mistake, and printing a silent dash would be this tool's own
  // subject: an unreadable value looking like an absent one.
  /** @type {string[]} */
  const unreadable = [];
  /**
   * @param {ScanResult | null | undefined} s
   * @param {string} which
   * @returns {string}
   */
  const when = (s, which) => {
    if (!s) return '—';
    const d2 = new Date(s.createdAt);
    if (Number.isNaN(d2.getTime())) { unreadable.push(which); return '—'; }
    return d2.toISOString().replace('T', ' ').slice(0, 19);
  };

  const before = when(oldSnap, t('diffWhichPrevious'));
  const now = when(newSnap, t('diffWhichCurrent'));

  console.log(t('diffTitle'));
  console.log(t('diffDetector', newSnap.detector, newSnap.root));
  console.log(t('diffWhen', before, now));
  for (const which of unreadable) console.log(t('diffWhenUnreadable', which));
  if (oldSnap && oldSnap.detector !== newSnap.detector)
    console.log(t('diffWarnDetectors', oldSnap.detector, newSnap.detector));
  if (oldSnap && JSON.stringify(oldSnap.args) !== JSON.stringify(newSnap.args))
    console.log(t('diffWarnThresholds', (oldSnap.args || []).join(' '), (newSnap.args || []).join(' ')));
  console.log('');
  console.log(t('diffCounts', d.added.length, d.gone.length, d.changed.length, d.unchanged.length));
  console.log('');

  /** @param {Finding} f */
  const line = f => '   ' + f.file + (f.line ? ':' + f.line : '') + '   [' + f.rule + ']  ' + f.label;

  if (d.added.length) {
    console.log(t('diffSecNew'));
    for (const f of d.added) console.log(line(f));
    console.log('');
  }
  if (d.gone.length) {
    console.log(t('diffSecGone'));
    console.log(t('diffSecGoneHint'));
    for (const f of d.gone) console.log(line(f));
    console.log('');
  }
  if (d.changed.length) {
    console.log(t('diffSecChanged'));
    for (const f of d.changed) {
      console.log(line(f));
      console.log('      ' + (f.changes ?? []).join(', '));
    }
    console.log('');
  }
  if (showUnchanged && d.unchanged.length) {
    console.log(t('diffSecUnchanged'));
    for (const f of d.unchanged) console.log(line(f));
    console.log('');
  }
  if (!d.added.length && !d.gone.length && !d.changed.length)
    console.log(t('diffNoChange'));

  return d;
}

// THE RESULT CODE MUST NOT OVERWRITE AN INPUT ERROR. A detector finishes with
// "1 if there are new findings, else 0", and that assignment ran after a failed
// --json write had already set 2 — the run reported the problem and then exited
// 1, which reads as an ordinary result. 2 wins once it is set.
/**
 * @param {number} code
 */
export function resultExit(code) {
  if (process.exitCode === 2) return;
  process.exitCode = code;
}

/**
 * Shared preparation of a run: mutes, the diff against the previous run, and
 * the decision about what to show at all.
 *
 * WHY THE DIFF IS THE DEFAULT. By the third run a person is scrolling past the
 * same findings and stops running the tool. If `--json` points at a file that
 * already exists, we show only what is NEW relative to it. `--all` restores the
 * full list.
 */
/**
 * @param {string[]} argv
 * @param {{ detector: string, root: string | undefined, args: string[], counts: ScanCounts, findings: Finding[], cfg?: LoadedConfig | null }} payload
 * @returns {PreparedRun}
 */
export function prepare(argv, payload) {
  const cfg = payload.cfg;
  const jsonPath = valueOf(argv, 'json');
  const file = typeof jsonPath === 'string' ? jsonPath : null;
  const showAll = hasFlag(argv, 'all');

  const snap = buildSnapshot(payload);

  // comment mutes — applied after building, because only here is the line known
  /** @type {Finding[]} */
  const mutedByCommentList = [];
  if (cfg && cfg.mutedByComment) {
    snap.findings = snap.findings.filter(f => {
      let abs = null;
      try {
        abs = path.resolve(payload.root ?? process.cwd(), f.file);
        if (!fs.existsSync(abs)) abs = fs.existsSync(f.file) ? f.file : null;
        // looks-clean: ok — this fails towards showing the finding, never towards hiding it: no path, no mute
      } catch { abs = null; }
      const why = abs ? cfg.mutedByComment(abs, f.line) : null;
      if (why) { mutedByCommentList.push({ ...f, reason: why }); return false; }
      return true;
    });
  }

  let previous = null;
  if (file) {
    // AN UNREADABLE PREVIOUS RUN IS SAID OUT LOUD. Swallowing it leaves one
    // trace only: the ABSENCE of the "diff vs previous run" line. The full list
    // comes back as if this were the first run ever, and the damaged file is
    // then overwritten. Losing the baseline showed up as one missing line of
    // output, which nobody notices.
    try {
      if (fs.existsSync(file)) previous = readSnapshot(file);
    } catch (e) {
      previous = null;
      console.error('');
      console.error(t('snapshotUnreadable', file, errorCode(e) || errorMessage(e)));
      console.error(t('snapshotUnreadableHint'));
    }
  }

  // THE RUN PRINTED THIS NUMBER AND DID NOT RECORD IT. `muted by comment: 7`
  // went to the terminal and nowhere else, so the snapshot — which is the
  // record of the run — could not account for findings that had been removed
  // from it. Anything checking the number had to read the printout and was
  // therefore tied to the wording of a message rather than to the run.
  //
  // SNAPSHOT_VERSION IS NOT BUMPED. readSnapshot refuses a version it does
  // not know, so a bump would make every baseline on every user's disk
  // unreadable and turn their next diff into a full re-report. An added field
  // costs a reader of an older snapshot an `undefined`, which is what its
  // absence means; a bump costs them their history.
  snap.mutedByCommentCount = mutedByCommentList.length;

  // AFTER THE MUTES, DELIBERATELY. A muted finding is explained, not
  // actionable, so the two counts must be taken from a snapshot that has
  // already had them removed.
  snap.summary = summaryOf(snap);

  const diff = previous ? diffSnapshots(previous, snap) : null;
  const toShow = (!diff || showAll) ? snap.findings : [...diff.added, ...diff.changed];

  if (file) writeSnapshot(file, snap);

  return {
    snap, toShow, diff, mutedByCommentList, file, showAll,
    newCount: diff ? diff.added.length : snap.findings.length,
  };
}

/** One header about mutes and the diff. */
/**
 * @param {PreparedRun} w
 */
export function diffHeader(w) {
  if (w.mutedByCommentList.length) {
    console.log(t('mutedByComment', w.mutedByCommentList.length));
    for (const f of w.mutedByCommentList.slice(0, 5))
      console.log('   ' + f.file + ':' + f.line + '  — ' + f.reason);
  }
  if (w.snap.mutedCount) console.log(t('mutedByConfig', w.snap.mutedCount));
  if (w.diff) {
    const d = w.diff;
    console.log(t('diffVsPrevious', d.added.length, d.gone.length, d.changed.length, d.unchanged.length));
  }
  if (w.file) console.log(t('savedRun', w.file, w.snap.findings.length));
}
