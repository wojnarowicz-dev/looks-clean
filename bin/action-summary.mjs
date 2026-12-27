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
const annotationsOnly = args[0] === '--annotations';
const rest = annotationsOnly ? args.slice(1) : args.slice();
let exitCode;
const exitFlag = rest.indexOf('--exit-code');
if (exitFlag >= 0) {
  exitCode = Number(rest[exitFlag + 1]);
  rest.splice(exitFlag, 2);
}
const file = rest[0];

function finish(code) {
  // Set the code and let stdout drain. An immediate exit can truncate a pipe.
  process.exitCode = code;
}

function emitCouldNotLook() {
  const doc = { runs: [{ results: [], invocations: [{ executionSuccessful: false, exitCode: 2 }] }] };
  if (annotationsOnly) {
    process.stdout.write(annotationsFromSarif(doc, 2));
    finish(2);
    return;
  }
  process.stdout.write(humanSummary(doc, 2));
  if (process.env.GITHUB_STEP_SUMMARY)
    writeStepSummary(doc, process.env.GITHUB_STEP_SUMMARY, 2);
  finish(2);
}

if (!file) {
  if (Number(exitCode) === 2) emitCouldNotLook();
  else {
    console.error(t('actionSummaryNeedsPath'));
    finish(2);
  }
} else {
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (Number(exitCode) === 2) emitCouldNotLook();
    else {
      console.error(t('actionSummaryUnreadable', file, err && err.message ? err.message : String(err)));
      finish(2);
    }
    doc = null;
  }

  if (doc) {
    const failed = scanCouldNotLook(doc, exitCode);
    if (annotationsOnly) {
      process.stdout.write(annotationsFromSarif(doc, exitCode));
      finish(failed ? 2 : 0);
    } else {
      process.stdout.write(humanSummary(doc, exitCode));
      if (process.env.GITHUB_STEP_SUMMARY)
        writeStepSummary(doc, process.env.GITHUB_STEP_SUMMARY, exitCode);
      finish(failed ? 2 : 0);
    }
  }
}
