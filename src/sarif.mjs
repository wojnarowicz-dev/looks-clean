// looks-clean — SARIF 2.1.0 output builder (zero external dependencies).
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PKG = /** @type {{ name: string, version: string }} */ (require('../package.json'));

/** @typedef {import('./types.mjs').Finding} Finding */
/** @typedef {import('./types.mjs').SarifBuildOptions} SarifBuildOptions */
/** @typedef {import('./types.mjs').SarifRule} SarifRule */

export const SARIF_SCHEMA = 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/main/sarif-2.1/schema/sarif-schema-2.1.0.json';
export const INFO_URI = 'https://github.com/wojnarowicz-dev/looks-clean';
export const HELP_URI = 'https://github.com/wojnarowicz-dev/looks-clean/blob/main/docs/reference.md';

/**
 * @param {string} anchor
 * @returns {string}
 */
function ruleHelpUri(anchor) {
  return HELP_URI + '#' + anchor;
}

export const SARIF_RULES = {
  swallowed: {
    id: 'looks-clean/swallowed',
    name: 'SwallowedError',
    level: 'warning',
    short: 'Error handler catches a failure without rethrowing, logging, or signalling failure.',
    full: 'A catch or error handler absorbs an exception without propagating, reporting, or '
      + 'distinguishing failure from normal completion, while sibling handlers in the same '
      + 'codebase handle errors explicitly.',
    helpUri: ruleHelpUri('rule-swallowed'),
    help: {
      text: 'Leave one trace of the failure: log it, rethrow it, or record it where the caller can see it. '
        + 'A handler that absorbs the error with no trace makes an outage look like a normal completion.',
      markdown: 'Leave one trace of the failure: log it, rethrow it, or record it where the caller can see it.\n\n'
        + 'A handler that absorbs the error with no trace makes an outage look like a normal completion. '
        + 'See the [looks-clean reference](' + ruleHelpUri('rule-swallowed') + ').',
    },
    properties: {
      'security-severity': '6.0',
      tags: ['security', 'reliability', 'error-handling', 'swallowed'],
      precision: 'high',
    },
  },
  'default-on-error': {
    id: 'looks-clean/default-on-error',
    name: 'DefaultOnError',
    level: 'warning',
    short: 'Error handler returns an empty/default value indistinguishable from valid empty data.',
    full: 'On failure, the handler returns an empty collection, null, or default sentinel that '
      + 'downstream callers cannot tell apart from a successful empty read.',
    helpUri: ruleHelpUri('rule-default-on-error'),
    help: {
      text: 'Return a value that distinguishes failure from a successful empty read, matching the neighbouring handlers. '
        + 'An empty collection or null on failure is also what a healthy read returns when there is nothing there.',
      markdown: 'Return a value that distinguishes failure from a successful empty read, matching the neighbouring handlers.\n\n'
        + 'An empty collection or null on failure is also what a healthy read returns when there is nothing there. '
        + 'See the [looks-clean reference](' + ruleHelpUri('rule-default-on-error') + ').',
    },
    properties: {
      'security-severity': '6.5',
      tags: ['security', 'reliability', 'error-handling', 'default-on-error'],
      precision: 'high',
    },
  },
  'no-timeout': {
    id: 'looks-clean/no-timeout',
    name: 'NoTimeout',
    level: 'warning',
    short: 'I/O or network call omits a timeout guard that sibling calls use.',
    full: 'A network or external call runs without an abort signal or timeout where neighbouring '
      + 'calls in the same family enforce a timeout guard.',
    helpUri: ruleHelpUri('rule-no-timeout'),
    help: {
      text: 'Give the call the same timeout or abort signal that neighbouring calls already use. '
        + 'A read that never returns is not an error anywhere: no catch runs, nothing is logged, and the caller waits.',
      markdown: 'Give the call the same timeout or abort signal that neighbouring calls already use.\n\n'
        + 'A read that never returns is not an error anywhere: no catch runs, nothing is logged, and the caller waits. '
        + 'See the [looks-clean reference](' + ruleHelpUri('rule-no-timeout') + ').',
    },
    properties: {
      'security-severity': '5.5',
      tags: ['security', 'reliability', 'timeout', 'no-timeout'],
      precision: 'high',
    },
  },
  'same-answer': {
    id: 'looks-clean/same-answer',
    name: 'SameAnswerOnFailureAndEmpty',
    level: 'warning',
    short: 'Failure path and empty-result path return the exact same value.',
    full: 'A function returns the same value when a read fails as when it succeeds with no data, '
      + 'making outages indistinguishable from empty state.',
    helpUri: ruleHelpUri('rule-same-answer'),
    help: {
      text: 'Make the failure path and the empty-result path return different values, throw, or use a tagged result. '
        + 'When both paths return the same expression, callers cannot tell an outage from empty state.',
      markdown: 'Make the failure path and the empty-result path return different values, throw, or use a tagged result.\n\n'
        + 'When both paths return the same expression, callers cannot tell an outage from empty state. '
        + 'See the [looks-clean reference](' + ruleHelpUri('rule-same-answer') + ').',
    },
    properties: {
      'security-severity': '7.0',
      tags: ['security', 'reliability', 'error-handling', 'same-answer'],
      precision: 'high',
    },
  },
};

/**
 * @param {string} ruleName
 * @returns {SarifRule}
 */
function ruleMeta(ruleName) {
  return SARIF_RULES[/** @type {keyof typeof SARIF_RULES} */ (ruleName)] || {
    id: 'looks-clean/' + ruleName,
    name: ruleName,
    level: 'warning',
    short: 'looks-clean finding: ' + ruleName,
    full: 'Failure-handling anomaly detected by looks-clean rule ' + ruleName + '.',
    helpUri: ruleHelpUri('rule-' + ruleName),
    help: {
      text: 'Review the finding against neighbouring sites in the same layer and make failure distinguishable from an empty result.',
      markdown: 'Review the finding against neighbouring sites in the same layer and make failure distinguishable from an empty result.\n\n'
        + 'See the [looks-clean reference](' + ruleHelpUri('rule-' + ruleName) + ').',
    },
    properties: {
      'security-severity': '5.0',
      tags: ['security', 'reliability', ruleName],
      precision: 'high',
    },
  };
}

/**
 * @param {Finding | null | undefined} finding
 * @param {string} ruleId
 * @param {string} file
 * @returns {string}
 */
function fingerprintOf(finding, ruleId, file) {
  // THE LINE NUMBER IS NOT PART OF THE IDENTITY. Snapshot ids already follow
  // that rule: an unrelated edit above a finding moves the line and must not
  // close the old Code Scanning alert and open a new one. Prefer the snapshot
  // id when the scan produced one; otherwise hash the same semantic keys.
  if (finding && finding.id) return String(finding.id);
  return crypto.createHash('sha256')
    .update([ruleId, file, (finding && finding.anchor) || ''].join('\x1f'))
    .digest('hex')
    .slice(0, 16);
}

/**
 * @param {string} filePath
 * @param {string | undefined} rootDir
 * @param {string | undefined} baseDir
 * @returns {string}
 */
function toRelativeUri(filePath, rootDir, baseDir) {
  const abs = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(rootDir || process.cwd(), filePath);
  const rel = path.relative(baseDir || process.cwd(), abs);
  return rel.split(path.sep).join('/');
}

/**
 * @param {SarifRule} r
 */
function ruleDescriptor(r) {
  return {
    id: r.id,
    name: r.name,
    shortDescription: { text: r.short },
    fullDescription: { text: r.full },
    helpUri: r.helpUri,
    help: { text: r.help.text, markdown: r.help.markdown },
    defaultConfiguration: { level: r.level },
    properties: {
      'security-severity': r.properties['security-severity'],
      tags: r.properties.tags,
      precision: r.properties.precision,
    },
  };
}

/**
 * @param {Finding[]} [findings]
 * @param {SarifBuildOptions} [opts]
 */
export function buildSarif(findings = [], opts = {}) {
  const version = opts.version || PKG.version;
  const rootDir = opts.root ? path.resolve(opts.root) : process.cwd();
  const baseDir = opts.baseDir ? path.resolve(opts.baseDir) : process.cwd();
  const executionSuccessful = opts.executionSuccessful !== false;
  const exitCode = typeof opts.exitCode === 'number' ? opts.exitCode : (executionSuccessful ? 0 : 2);

  /** @type {SarifRule[]} */
  const usedRules = [];
  /** @type {Map<string, number>} */
  const ruleIndexById = new Map();

  const results = findings.map((f) => {
    const meta = ruleMeta(f.rule);
    if (!ruleIndexById.has(meta.id)) {
      ruleIndexById.set(meta.id, usedRules.length);
      usedRules.push(meta);
    }
    const line = Math.max(1, Number(f.line) || 1);
    const uri = toRelativeUri(f.file || '', rootDir, baseDir);
    const msg = f.label ? (f.rule + ': ' + f.label) : meta.short;
    return {
      ruleId: meta.id,
      ruleIndex: ruleIndexById.get(meta.id) ?? 0,
      level: meta.level,
      message: { text: msg },
      partialFingerprints: {
        looksCleanKey: fingerprintOf(f, meta.id, uri),
      },
      locations: [{
        physicalLocation: {
          artifactLocation: { uri },
          region: { startLine: line },
        },
      }],
    };
  });

  return {
    $schema: SARIF_SCHEMA,
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'looks-clean',
          version,
          informationUri: INFO_URI,
          rules: usedRules.map(ruleDescriptor),
        },
      },
      results,
      invocations: [{
        executionSuccessful,
        exitCode,
        ...(opts.notification ? {
          toolExecutionNotifications: [{
            level: executionSuccessful ? 'warning' : 'error',
            message: { text: String(opts.notification) },
          }],
        } : {}),
      }],
    }],
  };
}
