#!/usr/bin/env node
// looks-clean — bootstrap only.
//
// STATIC ESM IMPORTS RUN BEFORE ANY try/catch IN THIS FILE. A missing
// `web-tree-sitter` used to escape as Node's own crash: exit 1 and a stack
// trace. Exit 1 is this tool's code for findings, so a clone that skipped
// `npm ci` looked like a scan that had found something. This file therefore
// imports only `node:*` modules at the top level, and loads the real CLI
// inside one try/catch. The stack prints only when DEBUG=1 or --debug.
// The refusal is one ASCII line so Windows PowerShell 5.1 can print it.
try {
  await import('../src/cli.mjs');
} catch (err) {
  const debug = process.env.DEBUG === '1' || process.argv.includes('--debug');
  const rec = err && typeof err === 'object' ? err : null;
  const code = rec && 'code' in rec ? String(rec.code) : '';
  const message = err instanceof Error ? err.message : String(err);
  const missing = code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND' ||
    /Cannot find package ['"][^'"]+['"]/.test(message) ||
    /Cannot find module ['"][^'"]+['"]/.test(message);
  if (missing) {
    const named = message.match(/Cannot find package ['"]([^'"]+)['"]/) ||
      message.match(/Cannot find module ['"]([^'"]+)['"]/);
    let name = named && named[1] ? named[1] : 'web-tree-sitter';
    name = String(name).replace(/\\/g, '/');
    const fromModules = name.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
    if (fromModules && fromModules[1]) name = fromModules[1];
    if (name.includes('web-tree-sitter')) name = 'web-tree-sitter';
    console.error('looks-clean: missing dependency "' + name + '". Run "npm ci" first.');
  } else {
    console.error('looks-clean: internal error: ' + message);
  }
  if (debug && err instanceof Error && err.stack) console.error(err.stack);
  process.exitCode = 2;
}
