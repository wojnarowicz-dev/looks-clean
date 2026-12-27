#!/usr/bin/env node
// looks-clean — print a human scan summary and, in Actions, a job summary table.
import fs from 'node:fs';
import { t } from '../src/lang.mjs';
import { humanSummary, writeStepSummary } from '../src/github.mjs';

const file = process.argv[2];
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

process.stdout.write(humanSummary(doc));
if (process.env.GITHUB_STEP_SUMMARY)
  writeStepSummary(doc, process.env.GITHUB_STEP_SUMMARY);
