#!/usr/bin/env node
// looks-clean — print a human scan summary and, in Actions, a job summary table.
import fs from 'node:fs';
import { t } from '../src/lang.mjs';
import {
  annotationsFromSarif,
  humanSummary,
  scanCouldNotLook,
  writeStepSummary,
} from '../src/github.mjs';

const args = process.argv.slice(2);
const annotationsOnly = args.includes('--annotations');
const summaryOnly = args.includes('--summary-only') || args.includes('--quiet-stdout');
const rest = args.filter((arg) => arg !== '--annotations' && arg !== '--summary-only' && arg !== '--quiet-stdout');
let exitCode;
const exitFlag = rest.indexOf('--exit-code');
if (exitFlag >= 0) {
  exitCode = Number(rest[exitFlag + 1]);
  rest.splice(exitFlag, 2);
}
let fallbackJson;
const jsonFlag = rest.indexOf('--fallback-json');
if (jsonFlag >= 0) {
  fallbackJson = rest[jsonFlag + 1];
  rest.splice(jsonFlag, 2);
}
let fallbackGithub;
const githubFlag = rest.indexOf('--fallback-github');
if (githubFlag >= 0) {
  fallbackGithub = rest[githubFlag + 1];
  rest.splice(githubFlag, 2);
}
const file = rest[0];

function finish(code) {
  // Set the code and let stdout drain. An immediate exit can truncate a pipe.
  process.exitCode = code;
}

function unescapeWorkflow(value) {
  return String(value ?? '')
    .replace(/%0A/g, '\n')
    .replace(/%0D/g, '\r')
    .replace(/%3A/g, ':')
    .replace(/%2C/g, ',')
    .replace(/%25/g, '%');
}

function resultOf(ruleId, filePath, line, level, message) {
  return {
    ruleId: ruleId || 'looks-clean/finding',
    level: level === 'error' ? 'error' : 'warning',
    message: { text: message || ruleId || '' },
    locations: [{
      physicalLocation: {
        artifactLocation: { uri: filePath || '' },
        region: { startLine: Math.max(1, Number(line) || 1) },
      },
    }],
  };
}

function docFromJsonFile(jsonPath) {
  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const findings = Array.isArray(data.findings) ? data.findings : [];
  return {
    runs: [{
      results: findings.map((finding) => resultOf(
        finding.ruleId || (finding.rule ? 'looks-clean/' + finding.rule : ''),
        finding.file,
        finding.line,
        finding.level,
        finding.label || finding.message || finding.rule,
      )),
    }],
  };
}

function docFromGithubFile(githubPath) {
  const text = fs.readFileSync(githubPath, 'utf8');
  const results = [];
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^::(warning|error) file=([^,]*),line=(\d+),title=([^:]*)::(.*)$/);
    if (!match) continue;
    results.push(resultOf(
      unescapeWorkflow(match[4]),
      unescapeWorkflow(match[2]),
      match[3],
      match[1],
      unescapeWorkflow(match[5]),
    ));
  }
  return { runs: [{ results }] };
}

function loadFallbackDoc() {
  if (fallbackJson) {
    try {
      return docFromJsonFile(fallbackJson);
    } catch {
      return null;
    }
  }
  if (fallbackGithub) {
    try {
      return docFromGithubFile(fallbackGithub);
    } catch {
      return null;
    }
  }
  return null;
}

function emitCouldNotLook() {
  const doc = { runs: [{ results: [], invocations: [{ executionSuccessful: false, exitCode: 2 }] }] };
  if (annotationsOnly) {
    process.stdout.write(annotationsFromSarif(doc, 2));
    finish(2);
    return;
  }
  if (!summaryOnly) process.stdout.write(humanSummary(doc, 2));
  if (process.env.GITHUB_STEP_SUMMARY)
    writeStepSummary(doc, process.env.GITHUB_STEP_SUMMARY, 2);
  finish(2);
}

function emitDoc(doc) {
  const failed = scanCouldNotLook(doc, exitCode);
  if (annotationsOnly) {
    process.stdout.write(annotationsFromSarif(doc, exitCode));
    finish(failed ? 2 : 0);
    return;
  }
  if (!summaryOnly) process.stdout.write(humanSummary(doc, exitCode));
  if (process.env.GITHUB_STEP_SUMMARY)
    writeStepSummary(doc, process.env.GITHUB_STEP_SUMMARY, exitCode);
  finish(failed ? 2 : 0);
}

if (!file) {
  if (Number(exitCode) === 2) emitCouldNotLook();
  else {
    const fallback = loadFallbackDoc();
    if (fallback) emitDoc(fallback);
    else {
      console.error(t('actionSummaryNeedsPath'));
      finish(2);
    }
  }
} else {
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!doc.runs || !doc.runs[0] || !Array.isArray(doc.runs[0].results))
      throw new Error('SARIF results missing');
  } catch (err) {
    const fallback = loadFallbackDoc();
    if (fallback) {
      emitDoc(fallback);
      doc = null;
    } else if (Number(exitCode) === 2) emitCouldNotLook();
    else {
      console.error(t('actionSummaryUnreadable', file, err && err.message ? err.message : String(err)));
      finish(2);
    }
    doc = null;
  }

  if (doc) emitDoc(doc);
}
