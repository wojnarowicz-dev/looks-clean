#!/usr/bin/env node
// looks-clean — print a human scan summary and, in Actions, a job summary table.
import fs from 'node:fs';
import { t } from '../src/lang.mjs';
import { annotationsFromSarif, humanSummary, writeStepSummary } from '../src/github.mjs';

const args = process.argv.slice(2);
const annotationsOnly = args[0] === '--annotations';
const file = annotationsOnly ? args[1] : args[0];
if (!file) {
  console.error(t('actionSummaryNeedsPath'));
  process.exit(2);
}

let doc;
try {
  doc = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (err) {
  console.error(t('actionSummaryUnreadable', file, err && err.message ? err.message : String(err)));
  process.exit(2);
}

if (annotationsOnly) {
  process.stdout.write(annotationsFromSarif(doc));
  process.exit(0);
}

process.stdout.write(humanSummary(doc));
if (process.env.GITHUB_STEP_SUMMARY)
  writeStepSummary(doc, process.env.GITHUB_STEP_SUMMARY);
