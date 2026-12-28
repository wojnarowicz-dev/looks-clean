#!/usr/bin/env node
// looks-clean — bootstrap for the Action summary helper.
// Same rule as bin/looks-clean.mjs: only node:* imports at the top level, so a
// missing dependency cannot escape as exit 1 before this try/catch runs.
try {
  await import('../src/action-summary.mjs');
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
