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
import { errorMessage, isRecord, parseJson } from '../src/errors.mjs';

/** @typedef {import('../src/types.mjs').SarifDocument} SarifDocument */

const args = process.argv.slice(2);
const annotationsOnly = args.includes('--annotations');
const summaryOnly = args.includes('--summary-only') || args.includes('--quiet-stdout');
const rest = args.filter((arg) => arg !== '--annotations' && arg !== '--summary-only' && arg !== '--quiet-stdout');
/** @type {number | undefined} */
let exitCode;
const exitFlag = rest.indexOf('--exit-code');
if (exitFlag >= 0) {
  exitCode = Number(rest[exitFlag + 1]);
  rest.splice(exitFlag, 2);
}
/** @type {string | undefined} */
let fallbackJson;
const jsonFlag = rest.indexOf('--fallback-json');
if (jsonFlag >= 0) {
  fallbackJson = rest[jsonFlag + 1];
  rest.splice(jsonFlag, 2);
}
/** @type {string | undefined} */
let fallbackGithub;
const githubFlag = rest.indexOf('--fallback-github');
if (githubFlag >= 0) {
  fallbackGithub = rest[githubFlag + 1];
  rest.splice(githubFlag, 2);
}
const file = rest[0];

/** @param {number} code */
function finish(code) {
  // Set the code and let stdout drain. An immediate exit can truncate a pipe.
  process.exitCode = code;
}

/** @param {unknown} value */
function unescapeWorkflow(value) {
  return String(value ?? '')
    .replace(/%0A/g, '\n')
    .replace(/%0D/g, '\r')
    .replace(/%3A/g, ':')
    .replace(/%2C/g, ',')
    .replace(/%25/g, '%');
}

/**
 * @param {unknown} ruleId
 * @param {unknown} filePath
 * @param {unknown} line
 * @param {unknown} level
 * @param {unknown} message
 */
function resultOf(ruleId, filePath, line, level, message) {
  return {
    ruleId: String(ruleId || 'looks-clean/finding'),
    level: level === 'error' ? 'error' : 'warning',
    message: { text: String(message || ruleId || '') },
    locations: [{
      physicalLocation: {
        artifactLocation: { uri: String(filePath || '') },
        region: { startLine: Math.max(1, Number(line) || 1) },
      },
    }],
  };
}

/**
 * @param {string} jsonPath
 * @returns {SarifDocument}
 */
function docFromJsonFile(jsonPath) {
  const data = parseJson(fs.readFileSync(jsonPath, 'utf8'));
  const findings = isRecord(data) && Array.isArray(data.findings) ? data.findings : [];
  return {
    runs: [{
      results: findings.map((finding) => {
        const rec = isRecord(finding) ? finding : {};
        return resultOf(
          rec.ruleId || (rec.rule ? 'looks-clean/' + rec.rule : ''),
          rec.file,
          rec.line,
          rec.level,
          rec.label || rec.message || rec.rule,
        );
      }),
    }],
  };
}

/**
 * @param {string} githubPath
 * @returns {SarifDocument}
 */
function docFromGithubFile(githubPath) {
  const text = fs.readFileSync(githubPath, 'utf8');
  /** @type {ReturnType<typeof resultOf>[]} */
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

/** @returns {SarifDocument | null} */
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

/** @param {SarifDocument} doc */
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
  /** @type {SarifDocument | null} */
  let doc = null;
  try {
    const parsed = parseJson(fs.readFileSync(file, 'utf8'));
    if (!isRecord(parsed) || !Array.isArray(parsed.runs) || !isRecord(parsed.runs[0]) || !Array.isArray(parsed.runs[0].results))
      throw new Error('SARIF results missing');
    doc = /** @type {SarifDocument} */ (parsed);
  } catch (err) {
    const fallback = loadFallbackDoc();
    if (fallback) {
      emitDoc(fallback);
      doc = null;
    } else if (Number(exitCode) === 2) emitCouldNotLook();
    else {
      console.error(t('actionSummaryUnreadable', file, errorMessage(err)));
      finish(2);
    }
    doc = null;
  }

  if (doc) emitDoc(doc);
}
