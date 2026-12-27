// looks-clean — GitHub Actions annotations and job summaries.
//
// Workflow commands are parsed from stdout. A raw `%`, newline, colon or comma
// in a file path or message would otherwise split the command or drop the
// annotation, so every value is escaped before it is printed.
import fs from 'node:fs';

export function escapeWorkflowData(value) {
  return String(value ?? '')
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
}

export function escapeWorkflowProperty(value) {
  return escapeWorkflowData(value)
    .replace(/:/g, '%3A')
    .replace(/,/g, '%2C');
}

function annotationLevel(level) {
  return level === 'error' ? 'error' : 'warning';
}

function ruleIdOf(finding) {
  if (finding && finding.ruleId) return String(finding.ruleId);
  if (finding && finding.rule) return 'looks-clean/' + finding.rule;
  return 'looks-clean/finding';
}

/**
 * One GitHub workflow command for a finding.
 *
 * @param {{ rule?: string, ruleId?: string, file?: string, line?: number, level?: string, message?: string }} finding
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

export function formatGithubOutput(findings = []) {
  if (!findings.length) return '';
  return findings.map(formatGithubAnnotation).join('\n') + '\n';
}

function resultsOf(doc) {
  return (doc && doc.runs && doc.runs[0] && Array.isArray(doc.runs[0].results))
    ? doc.runs[0].results
    : [];
}

function locationOf(result) {
  const loc = result && result.locations && result.locations[0] && result.locations[0].physicalLocation;
  const uri = loc && loc.artifactLocation && loc.artifactLocation.uri ? loc.artifactLocation.uri : '';
  const line = loc && loc.region && loc.region.startLine ? loc.region.startLine : 1;
  return uri ? uri + ':' + line : '';
}

function cell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function humanSummary(doc) {
  const results = resultsOf(doc);
  if (!results.length) return 'looks-clean: 0 findings\n';
  const lines = ['looks-clean: ' + results.length + (results.length === 1 ? ' finding' : ' findings')];
  for (const result of results) {
    const rule = result.ruleId || '';
    const severity = result.level || 'warning';
    const location = locationOf(result);
    const message = result.message && result.message.text ? result.message.text : '';
    lines.push(rule + '  ' + severity + '  ' + location + '  ' + message);
  }
  return lines.join('\n') + '\n';
}

export function markdownSummary(doc) {
  const results = resultsOf(doc);
  const lines = ['## looks-clean', ''];
  if (!results.length) {
    lines.push('No findings. The scan completed cleanly.');
    lines.push('');
    return lines.join('\n');
  }
  lines.push(results.length + (results.length === 1 ? ' finding.' : ' findings.'));
  lines.push('');
  lines.push('| Rule | Severity | Location | Message |');
  lines.push('| --- | --- | --- | --- |');
  for (const result of results) {
    lines.push('| ' + [
      cell(result.ruleId || ''),
      cell(result.level || 'warning'),
      cell(locationOf(result)),
      cell(result.message && result.message.text ? result.message.text : ''),
    ].join(' | ') + ' |');
  }
  lines.push('');
  return lines.join('\n');
}

export function writeStepSummary(doc, summaryPath) {
  if (!summaryPath) return;
  fs.appendFileSync(summaryPath, markdownSummary(doc), 'utf8');
}
