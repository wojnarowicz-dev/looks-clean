// looks-clean — GitHub Actions annotations and job summaries.
//
// Workflow commands are parsed from stdout. A raw `%`, newline, colon or comma
// in a file path or message would otherwise split the command or drop the
// annotation, so every value is escaped before it is printed.
import fs from 'node:fs';

/** @typedef {import('./types.mjs').GithubFinding} GithubFinding */
/** @typedef {import('./types.mjs').SarifDocument} SarifDocument */
/** @typedef {import('./types.mjs').SarifResult} SarifResult */
/** @typedef {import('./types.mjs').SarifInvocation} SarifInvocation */

/**
 * @param {unknown} value
 * @returns {string}
 */
export function escapeWorkflowData(value) {
  return String(value ?? '')
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function escapeWorkflowProperty(value) {
  return escapeWorkflowData(value)
    .replace(/:/g, '%3A')
    .replace(/,/g, '%2C');
}

/**
 * @param {unknown} level
 * @returns {'error' | 'warning'}
 */
function annotationLevel(level) {
  return level === 'error' ? 'error' : 'warning';
}

/**
 * @param {GithubFinding | null | undefined} finding
 * @returns {string}
 */
function ruleIdOf(finding) {
  if (finding && finding.ruleId) return String(finding.ruleId);
  if (finding && finding.rule) return 'looks-clean/' + finding.rule;
  return 'looks-clean/finding';
}

/**
 * @param {GithubFinding} finding
 * @returns {string}
 */
export function formatGithubAnnotation(finding) {
  const ruleId = ruleIdOf(finding);
  const level = annotationLevel(finding && finding.level);
  const file = escapeWorkflowProperty((finding && finding.file) || '');
  const line = Math.max(1, Number(finding && finding.line) || 1);
  const title = escapeWorkflowProperty(ruleId);
  const message = escapeWorkflowData('[' + ruleId + '] ' + ((finding && finding.message) || ruleId));
  return '::' + level + ' file=' + file + ',line=' + line + ',title=' + title + '::' + message;
}

/**
 * @param {GithubFinding[]} [findings]
 * @returns {string}
 */
export function formatGithubOutput(findings = []) {
  if (!findings.length) return '';
  return findings.map(formatGithubAnnotation).join('\n') + '\n';
}

/**
 * @param {unknown} message
 * @returns {string}
 */
export function formatGithubError(message) {
  return '::error::' + escapeWorkflowData(message || 'looks-clean could not look') + '\n';
}

/**
 * @param {SarifDocument | null | undefined} doc
 * @returns {SarifInvocation | null}
 */
function invocationOf(doc) {
  const run = doc && doc.runs && doc.runs[0];
  return (run && Array.isArray(run.invocations))
    ? run.invocations[0] ?? null
    : null;
}

/**
 * @param {SarifDocument | null | undefined} doc
 * @param {unknown} exitCode
 * @returns {boolean}
 */
export function scanCouldNotLook(doc, exitCode) {
  if (Number(exitCode) === 2) return true;
  const inv = invocationOf(doc);
  if (!inv) return false;
  return inv.executionSuccessful === false || inv.exitCode === 2;
}

const COULD_NOT_LOOK = 'The scan could not look (exit 2). This is not a clean result.';

/**
 * @param {SarifDocument | null | undefined} doc
 * @returns {string}
 */
function notificationOf(doc) {
  const inv = invocationOf(doc);
  const note = inv && Array.isArray(inv.toolExecutionNotifications) && inv.toolExecutionNotifications[0];
  return note && note.message && note.message.text ? note.message.text : '';
}

/**
 * @param {SarifDocument | null | undefined} doc
 * @param {unknown} exitCode
 * @returns {string}
 */
export function annotationsFromSarif(doc, exitCode) {
  const results = resultsOf(doc);
  const findings = results.map((result) => {
    const loc = result && result.locations && result.locations[0] && result.locations[0].physicalLocation;
    return {
      ruleId: result.ruleId,
      file: loc && loc.artifactLocation && loc.artifactLocation.uri ? loc.artifactLocation.uri : '',
      line: loc && loc.region && loc.region.startLine ? loc.region.startLine : 1,
      level: result.level,
      message: result.message && result.message.text ? result.message.text : result.ruleId,
    };
  });
  let out = formatGithubOutput(findings);
  if (scanCouldNotLook(doc, exitCode))
    out += formatGithubError(notificationOf(doc) || COULD_NOT_LOOK);
  return out;
}

/**
 * @param {SarifDocument | null | undefined} doc
 * @returns {SarifResult[]}
 */
function resultsOf(doc) {
  const run = doc && doc.runs && doc.runs[0];
  return (run && Array.isArray(run.results))
    ? run.results
    : [];
}

/**
 * @param {SarifResult} result
 * @returns {string}
 */
function locationOf(result) {
  const loc = result && result.locations && result.locations[0] && result.locations[0].physicalLocation;
  const uri = loc && loc.artifactLocation && loc.artifactLocation.uri ? loc.artifactLocation.uri : '';
  const line = loc && loc.region && loc.region.startLine ? loc.region.startLine : 1;
  return uri ? uri + ':' + line : '';
}

const SUMMARY_ROW_CAP = 50;

/**
 * @param {unknown} value
 * @returns {string}
 */
function cell(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/`/g, '&#96;')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ');
}

/**
 * @param {SarifDocument | null | undefined} doc
 * @param {unknown} exitCode
 * @returns {string}
 */
export function humanSummary(doc, exitCode) {
  const results = resultsOf(doc);
  if (scanCouldNotLook(doc, exitCode) && !results.length) {
    const note = notificationOf(doc);
    return COULD_NOT_LOOK + (note ? '\n' + note : '') + '\n';
  }
  if (!results.length) return 'looks-clean: 0 findings\n';
  const lines = ['looks-clean: ' + results.length + (results.length === 1 ? ' finding' : ' findings')];
  if (scanCouldNotLook(doc, exitCode))
    lines[0] += ' (scan could not look, exit 2)';
  for (const result of results) {
    const rule = result.ruleId || '';
    const severity = result.level || 'warning';
    const location = locationOf(result);
    const message = result.message && result.message.text ? result.message.text : '';
    lines.push(rule + '  ' + severity + '  ' + location + '  ' + message);
  }
  return lines.join('\n') + '\n';
}

/**
 * @param {SarifDocument | null | undefined} doc
 * @param {unknown} exitCode
 * @returns {string}
 */
export function markdownSummary(doc, exitCode) {
  const results = resultsOf(doc);
  const lines = ['## looks-clean', ''];
  if (scanCouldNotLook(doc, exitCode) && !results.length) {
    lines.push(COULD_NOT_LOOK);
    const note = notificationOf(doc);
    if (note) {
      lines.push('');
      lines.push(note);
    }
    lines.push('');
    return lines.join('\n');
  }
  if (!results.length) {
    lines.push('No findings. The scan completed cleanly.');
    lines.push('');
    return lines.join('\n');
  }
  lines.push(results.length + (results.length === 1 ? ' finding.' : ' findings.'));
  if (scanCouldNotLook(doc, exitCode))
    lines.push(COULD_NOT_LOOK);
  lines.push('');
  lines.push('| Rule | Severity | Location | Message |');
  lines.push('| --- | --- | --- | --- |');
  const shown = results.slice(0, SUMMARY_ROW_CAP);
  for (const result of shown) {
    lines.push('| ' + [
      cell(result.ruleId || ''),
      cell(result.level || 'warning'),
      cell(locationOf(result)),
      cell(result.message && result.message.text ? result.message.text : ''),
    ].join(' | ') + ' |');
  }
  if (results.length > SUMMARY_ROW_CAP)
    lines.push('...and ' + (results.length - SUMMARY_ROW_CAP) + ' more findings');
  lines.push('');
  return lines.join('\n');
}

/**
 * @param {SarifDocument | null | undefined} doc
 * @param {string | undefined} summaryPath
 * @param {unknown} exitCode
 */
export function writeStepSummary(doc, summaryPath, exitCode) {
  if (!summaryPath) return;
  fs.appendFileSync(summaryPath, markdownSummary(doc, exitCode), 'utf8');
}
