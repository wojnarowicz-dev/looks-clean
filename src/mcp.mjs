// looks-clean — MCP stdio server (JSON-RPC 2.0, zero external dependencies).
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { RULE_IDS, NEEDS_POPULATION } from './rules/index.mjs';
import { errorMessage, isRecord, parseJson } from './errors.mjs';

const require = createRequire(import.meta.url);
const PKG = /** @type {{ name: string, version: string }} */ (require('../package.json'));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, '..', 'bin', 'looks-clean.mjs');
const PROTOCOL_VERSION = '2024-11-05';

export const TOOLS = [
  {
    name: 'looks_clean_scan',
    description: 'Scan a JavaScript, TypeScript, Java, or Dart codebase for silent-failure patterns (swallowed errors, default-on-error, missing timeouts, same-answer on failure and empty).',
    inputSchema: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Directory to scan (e.g. "./src").',
        },
        rule: {
          type: 'string',
          description: 'Optional comma-separated rules to run (swallowed, default-on-error, no-timeout, same-answer).',
        },
        layer: {
          type: 'string',
          enum: ['file', 'dir', 'root'],
          description: 'Neighbour comparison layer (default: "file").',
        },
        minpop: {
          type: 'number',
          description: 'Minimum neighbour population size (default: 3).',
        },
        format: {
          type: 'string',
          enum: ['json', 'sarif', 'text'],
          description: 'Output format (default: "json").',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'looks_clean_rules',
    description: 'List all silent-failure detection rules supported by looks-clean.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

/**
 * @param {unknown} name
 * @param {Record<string, unknown>} [args]
 */
function handleToolCall(name, args = {}) {
  if (name === 'looks_clean_rules') {
    const rules = RULE_IDS.map((id) => ({ id, needsPopulation: Boolean(NEEDS_POPULATION[id]) }));
    return { content: [{ type: 'text', text: JSON.stringify({ rules }, null, 2) }] };
  }

  if (name === 'looks_clean_scan') {
    const target = args.path;
    if (!target || typeof target !== 'string') {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Missing required argument: path' }],
      };
    }
    const resolved = path.resolve(target);
    if (!fs.existsSync(resolved)) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Target path does not exist: ' + resolved }],
      };
    }
    const format = args.format || 'json';
    if (format !== 'json' && format !== 'sarif' && format !== 'text') {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Invalid format "' + format + '" (supported: json, sarif, text)' }],
      };
    }
    const cliArgs = [CLI, 'scan', resolved, '--lang', 'en', '--format', format];
    if (args.rule) cliArgs.push('--rule', String(args.rule));
    if (args.layer) cliArgs.push('--layer', String(args.layer));
    if (args.minpop !== undefined) cliArgs.push('--minpop', String(args.minpop));

    const res = spawnSync(process.execPath, cliArgs, {
      encoding: 'utf8',
      timeout: 120_000,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (res.error) {
      return {
        isError: true,
        content: [{ type: 'text', text: res.error.message }],
      };
    }
    if (res.signal) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Scan terminated by signal ' + res.signal }],
      };
    }
    if (res.status === 2 || (res.status !== 0 && res.status !== 1) || (!res.stdout && res.stderr)) {
      return {
        isError: true,
        content: [{ type: 'text', text: (res.stderr || res.stdout || 'Scan failed with exit code ' + res.status).trim() }],
      };
    }
    return { content: [{ type: 'text', text: res.stdout || '' }] };
  }

  return {
    isError: true,
    content: [{ type: 'text', text: 'Unknown tool: ' + name }],
  };
}

/**
 * @param {unknown} msg
 */
export function handleMessage(msg) {
  if (!isRecord(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string' || !msg.method) {
    return {
      jsonrpc: '2.0',
      id: isRecord(msg) && msg.id !== undefined ? msg.id : null,
      error: { code: -32600, message: 'Invalid Request' },
    };
  }

  const { id, method, params } = msg;

  // JSON-RPC 2.0 notifications omit id and must not receive a response
  if (id === undefined) {
    return null;
  }

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: PKG.name, version: PKG.version },
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }

  if (method === 'tools/call') {
    const toolName = isRecord(params) ? params.name : undefined;
    const toolArgs = isRecord(params) && isRecord(params.arguments) ? params.arguments : {};
    try {
      const result = handleToolCall(toolName, toolArgs);
      return { jsonrpc: '2.0', id, result };
    } catch (err) {
      return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: errorMessage(err) }] } };
    }
  }

  if (id === undefined) return null;
  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: 'Method not found: ' + method },
  };
}

/**
 * @param {NodeJS.ReadableStream} [input]
 * @param {NodeJS.WritableStream} [output]
 */
export function startMcpServer(input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = parseJson(trimmed);
    } catch (err) {
      process.stderr.write('[looks-clean mcp] parse error: ' + errorMessage(err) + '\n');
      output.write(JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      }) + '\n');
      return;
    }
    const resp = handleMessage(parsed);
    if (resp !== null) {
      output.write(JSON.stringify(resp) + '\n');
    }
  });
  rl.on('error', (err) => {
    process.stderr.write('[looks-clean mcp] stream error: ' + errorMessage(err) + '\n');
  });
  return rl;
}
