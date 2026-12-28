// looks-clean — one pass over a parsed file, producing the sites the rules read.
//
// THE RULES DO NOT WALK TREES. They read the four lists this module produces —
// functions, handlers, reads, returns — and compare members of those lists with
// each other. Keeping the walk in one place is not tidiness: a rule that walked
// its own tree would define "a read" or "an error handler" slightly differently
// from its neighbours, and the populations the rules compare against would stop
// being the same population. The comparison is the product here; the definitions
// underneath it have to be shared or it means nothing.
//
// LINE OFFSETS. Inline <script> in an HTML page is parsed as its own document,
// so every row here is shifted by the block's offset before it leaves this
// module. Reporting a line number that points into an excerpt nobody can open
// is a small lie that costs a lot of trust.
import { classify, normaliseText, unwrap } from './values.mjs';
import { familyOf, timeoutMarker } from './reads.mjs';

/** @typedef {import('./types.mjs').TsNode} TsNode */
/** @typedef {import('./types.mjs').TsTree} TsTree */
/** @typedef {import('./types.mjs').Syntax} Syntax */
/** @typedef {import('./types.mjs').FunctionSite} FunctionSite */
/** @typedef {import('./types.mjs').HandlerSite} HandlerSite */
/** @typedef {import('./types.mjs').ReadSite} ReadSite */
/** @typedef {import('./types.mjs').ReturnSite} ReturnSite */
/** @typedef {import('./types.mjs').HandlerEffects} HandlerEffects */
/** @typedef {import('./types.mjs').HandlerAnswer} HandlerAnswer */
/** @typedef {import('./types.mjs').HandlerKind} HandlerKind */
/** @typedef {import('./types.mjs').AnalyseResult} AnalyseResult */

// WHICH NODE IS WHAT — this lived here and has moved to src/syntax/.
// This module asks the questions ("is this a call", "what does this clause
// handle"); one language's vocabulary answers them. While the answers were
// written in here, every one of them was spelled in JavaScript's node types,
// and another language got "no" to all of them — silently, as an empty result.

// A call that leaves a trace someone can find afterwards.
const TRACE_HEAD = /console\.|logger|Sentry|rollbar|bugsnag|datadog|winston|pino/i;
const TRACE_TAIL = /^(log|warn|error|info|debug|trace|logError|logWarn|report|reportError|capture|captureException|captureError|captureMessage|track|trackError|notify|toast|alert|showError|showMessage|showToast|displayError|emitError|onError|record|assert|fail)$/i;
const TRACE_SETTER = /^set[A-Z]?\w*(Error|Err|Failed|Failure|Problem|Warning|Status|Message)/;
const ERROR_NAME = /(^|_|\b)(err|error|exception|failure|failed)|((Err|Error|Exception|Failure)$)/i;

// Cleanup after a failed operation is not a silent swallow. The list is
// narrow on purpose: `close` / `abort` / `destroy` / `unlink` are the calls
// that release a resource the try block opened. An excuse in a comment is
// not on this list.
const CLEANUP_TAIL = /^(?:close|abort|destroy|unlink|unlinkSync|closeSync)$/;

/**
 * @param {TsNode} node
 * @param {number} off
 * @returns {number}
 */
const rowOf = (node, off) => node.startPosition.row + 1 + off;

/** Strips the parentheses an `if` condition carries in both grammars. */
/**
 * @param {string} text
 * @returns {string}
 */
function unparenthesise(text) {
  let t = text;
  /** @param {string} s */
  const balanced = s => {
    let d = 0;
    for (const c of s) { if (c === '(') d++; else if (c === ')') d--; if (d < 0) return false; }
    return d === 0;
  };
  while (t.startsWith('(') && t.endsWith(')') && balanced(t.slice(1, -1))) t = t.slice(1, -1);
  return t;
}

/**
 * @param {TsNode} node
 * @param {(n: TsNode) => void} fn
 */
function walk(node, fn) {
  fn(node);
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    if (child) walk(child, fn);
  }
}

/** The nearest enclosing statement, so a read can be judged with its context. */
/**
 * @param {TsNode} node
 * @param {Syntax} syn
 * @returns {TsNode}
 */
function enclosingStatement(node, syn) {
  /** @type {TsNode | null} */
  let n = node;
  while (n && !syn.STATEMENT_TYPES.has(n.type)) n = n.parent;
  return n || node;
}

const MEMBER_ACCESS_TYPES = new Set([
  'member_expression', 'field_access',
  'unconditional_assignable_selector', 'conditional_assignable_selector',
]);

const PARAM_PARENT_TYPES = new Set([
  'formal_parameters', 'formal_parameter', 'formal_parameter_list',
  'required_parameter', 'optional_parameter',
  'catch_parameters', 'catch_formal_parameter',
  'inferred_parameters',
]);

const PATTERN_TYPES = new Set(['array_pattern', 'object_pattern', 'rest_pattern']);
const PATTERN_DEFAULT_TYPES = new Set(['assignment_pattern', 'object_assignment_pattern']);

/** `result?.error` and `result.error` are the same read. */
/**
 * @param {TsNode | null | undefined} node
 * @returns {string | null}
 */
function memberAccessPath(node) {
  if (!node || !MEMBER_ACCESS_TYPES.has(node.type)) return null;
  return normaliseText(node.text).replace(/\?\./g, '.');
}

/** The property half of `result.error`, not a binding named `error`. */
/**
 * @param {TsNode} node
 * @returns {boolean}
 */
function isMemberPropertyName(node) {
  const p = node.parent;
  if (!p) return false;
  if (p.type === 'member_expression') {
    const prop = p.childForFieldName('property');
    return !!(prop && prop.id === node.id);
  }
  if (p.type === 'field_access') {
    const obj = p.childForFieldName('object');
    return !(obj && obj.id === node.id);
  }
  if (p.type === 'unconditional_assignable_selector' ||
    p.type === 'conditional_assignable_selector') {
    const first = p.namedChild(0);
    return !(first && first.id === node.id);
  }
  return false;
}

/**
 * @param {TsNode | null | undefined} outer
 * @param {TsNode | null | undefined} inner
 * @returns {boolean}
 */
function containsNode(outer, inner) {
  return !!(outer && inner &&
    inner.startIndex >= outer.startIndex && inner.endIndex <= outer.endIndex);
}

/**
 * A name written as a declaration, a parameter, a label or an object key is
 * not a read of the failure. `const error = 'x'` and `show(error: 'oops')`
 * spell the same identifier a use would, and counting them hid swallowers.
 * A default value is a read: `function f(x = error)` uses the failure.
 */
/**
 * @param {TsNode} node
 * @returns {boolean}
 */
function isNonReadBindingSite(node) {
  if (node.type === 'property_identifier') return true;
  /** @type {TsNode} */
  let n = node;
  while (n.parent) {
    const p = n.parent;
    if (p.type === 'label') return true;
    if (PARAM_PARENT_TYPES.has(p.type)) {
      const value = p.childForFieldName && p.childForFieldName('value');
      if (value && containsNode(value, node)) return false;
      return true;
    }
    // Dart writes `[x = error]` with the default as a sibling identifier,
    // not as a `value` field of the parameter.
    if (p.type === 'optional_formal_parameters')
      return !(n.type === 'identifier' && n.parent === p);
    if (p.type === 'catch_clause') {
      const param = p.childForFieldName('parameter');
      if (param && param.id === node.id) return true;
    }
    if (p.type === 'arrow_function') {
      const param = p.childForFieldName('parameter');
      if (param && param.id === node.id) return true;
    }
    if (p.type === 'lambda_expression') {
      const params = p.childForFieldName('parameters');
      if (params && (params.id === node.id || containsNode(params, node))) return true;
    }
    if (PATTERN_DEFAULT_TYPES.has(p.type)) {
      const right = p.childForFieldName('right');
      if (right && containsNode(right, node)) return false;
      n = p;
      continue;
    }
    if (p.type === 'pair_pattern') {
      n = p;
      continue;
    }
    if (PATTERN_TYPES.has(p.type)) return true;
    if (p.type === 'for_in_statement') {
      const left = p.childForFieldName('left');
      return !!(left && (left.id === node.id || containsNode(left, node)));
    }
    // `final saved = error, other = 1` — the first named child is the
    // declared name; later children are the initializer and are reads.
    if (p.type === 'initialized_identifier') {
      const declared = p.namedChild(0);
      return !!(declared && declared.id === node.id);
    }
    if (p.childForFieldName) {
      const name = p.childForFieldName('name');
      if (name && name.id === node.id) return true;
      const key = p.childForFieldName('key');
      if (key && key.id === node.id) return true;
    }
    return false;
  }
  return false;
}

/** True when `stmt` names `name` as its own identifier, not as a substring. */
/**
 * @param {string} stmt
 * @param {string} name
 * @returns {boolean}
 */
function sourceMentionsName(stmt, name) {
  if (!name) return false;
  const hay = stmt.replace(/\?\./g, '.');
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|[^\\w$])' + escaped + '(?:$|[^\\w$])').test(hay);
}

const ERROR_IDENT = '(?:[\\w$]+\\.)*(?:err|error|exception|failure|failed)';

/**
 * True when the `if` takes the success path and therefore drops the error:
 * `if (!error)`, `if (!(error))`, `if (ready && !error)`, `if (error == null)`,
 * `if (ready && (error == null))`, `if (!(error != null))`.
 * `if (!error.ok)`, `if (!error?.ok)`, `if (!error['ok'])`,
 * `if (!(error == null))`, and `if (!res.ok)` are failure tests and are not
 * this shape.
 */
/**
 * @param {TsNode | null | undefined} cond
 * @returns {boolean}
 */
function conditionDropsError(cond) {
  if (!cond) return false;
  const text = normaliseText(unparenthesise(cond.text));
  const absent = '(?:null|undefined|false)(?:as[A-Za-z_$][\\w$]*)?\\b';
  const absentAtom = '\\(?' + absent + '\\)?';
  const bound = '(?:^|&&|\\|\\||\\()';
  if (new RegExp('!\\(?' + ERROR_IDENT + '\\b===?' + absentAtom, 'i').test(text))
    return false;
  if (new RegExp('!\\(?' + absentAtom + '===?' + ERROR_IDENT + '\\b\\)?', 'i').test(text))
    return false;
  if (new RegExp('!\\(?' + ERROR_IDENT + '\\b!==?' + absentAtom, 'i').test(text))
    return true;
  if (new RegExp('!\\(?' + absentAtom + '!==?' + ERROR_IDENT + '\\b\\)?', 'i').test(text))
    return true;
  if (new RegExp(bound + '!\\(?' + ERROR_IDENT + '\\b\\)?(?!\\.|\\?\\.|\\[|===?|!==?)', 'i').test(text))
    return true;
  if (new RegExp(bound + '\\(?' + ERROR_IDENT + '\\b===?' + absentAtom, 'i').test(text))
    return true;
  if (new RegExp(bound + '\\(?' + absentAtom + '===?' + ERROR_IDENT + '\\b\\)?', 'i').test(text))
    return true;
  return false;
}

/**
 * @param {unknown} callee
 * @returns {string}
 */
function responseCallee(callee) {
  let text = String(callee || '').replace(/\?\./g, '.').replace(/!/g, '');
  let prev;
  do {
    prev = text;
    text = text.replace(/\([^()]*\)/g, '');
  } while (text !== prev);
  return text;
}

/**
 * @param {unknown} callee
 * @returns {boolean}
 */
function isHttpResponseCall(callee) {
  const text = responseCallee(callee);
  const tail = text.split('.').pop() ?? '';
  if (/^(redirect|redirectTo)$/i.test(tail)) return true;
  if (!/^(json|send|sendStatus)$/i.test(tail)) return false;
  if (/^(Response|NextResponse)\.json$/i.test(text)) return true;
  return /(?:^|\.)(?:res|response|reply|ctx)(?:\.[A-Za-z_$][\w$]*)*\.(?:json|send|sendStatus)$/i.test(text);
}

/**
 * @param {TsNode | null | undefined} root
 * @param {Syntax} syn
 * @param {(n: TsNode) => void} fn
 */
function walkHandlerBody(root, syn, fn) {
  if (!root) return;
  fn(root);
  for (let i = 0; i < root.childCount; i++) {
    const ch = root.child(i);
    if (!ch) continue;
    if (syn.FUNCTION_TYPES.has(ch.type)) continue;
    if (ch.type === 'catch_clause' || syn.isHandlerBody(ch)) continue;
    walkHandlerBody(ch, syn, fn);
  }
}

/**
 * An `if (error)` body that returns, redirects, throws, or writes a response
 * has handled the failure even when it never names the error binding.
 * Nested functions and nested handlers do not count: a return inside a
 * callback is not the outer branch answering the failure.
 */
/**
 * @param {TsNode | null | undefined} body
 * @param {Syntax} syn
 * @returns {boolean}
 */
function errorBranchSignalsFailure(body, syn) {
  if (!body) return false;
  let found = false;
  walkHandlerBody(body, syn, (n) => {
    if (found) return;
    if (n.type === 'return_statement' || syn.RETHROW_TYPES.has(n.type)) found = true;
    if (syn.isCall(n) && isHttpResponseCall(syn.calleeText(n))) found = true;
  });
  return found;
}

/** The names an `if` condition tests for failure, or null when it tests nothing of the sort. */
/**
 * @param {TsNode | null | undefined} cond
 * @param {Syntax} syn
 * @returns {string[] | null}
 */
function errorNamesInCondition(cond, syn) {
  if (!cond) return null;
  /** @type {string[]} */
  const names = [];
  let sawNegatedOk = false;
  walk(cond, n => {
    const path = memberAccessPath(n);
    if (path) {
      const prop = path.split('.').pop() ?? '';
      if (ERROR_NAME.test(prop)) names.push(path);
      return;
    }
    if (isMemberPropertyName(n)) return;
    if (syn.IDENT_TYPES.has(n.type) && ERROR_NAME.test(n.text)) names.push(n.text);
  });
  const text = normaliseText(cond.text);
  if (/^!(\w+\.)*ok$|[!(]res(ponse)?\.ok|![\w.]*\.ok\b/.test(text) ||
    /\.status(Code)?[><]=?\s*\d/.test(text) || /!\w*\.?(success|succeeded)\b/.test(text))
    sawNegatedOk = true;
  if (!names.length && !sawNegatedOk) return null;
  return names.length ? [...new Set(names)] : ['<not ok>'];
}

/**
 * Everything the rules need out of one parsed document.
 *
 * @param tree   a tree-sitter tree
 * @param file   the path reported to the reader (already relative)
 * @param off    line offset, non-zero only for inline <script>
 * @param syn    the node vocabulary of this file's language, from src/syntax/
 *
 * `syn` HAS NO DEFAULT. A default would be one language chosen by silence, and
 * the whole of the previous commit's measurement was what that produces: a file
 * read through the wrong vocabulary parses, answers "no" to every question and
 * contributes nothing, which is indistinguishable from a file with nothing in it.
 */
/**
 * @param {TsTree} tree
 * @param {string} file
 * @param {number} off
 * @param {Syntax} syn
 * @returns {AnalyseResult}
 */
export function analyse(tree, file, off = 0, syn) {
  if (!syn) throw new Error('analyse: no node vocabulary for ' + file);
  const root = tree.rootNode;
  /** @type {FunctionSite[]} */
  const functions = [];
  /** @type {HandlerSite[]} */
  const handlers = [];
  /** @type {ReadSite[]} */
  const reads = [];
  /** @type {Map<number, FunctionSite>} */
  const byNode = new Map();          // function node id -> record

  // ------------------------------------------------------------ functions
  let nextId = 0;
  /** @type {FunctionSite[]} */
  const fnStack = [];
  const enclosingFn = () => (fnStack.length ? fnStack[fnStack.length - 1] ?? null : null);

  /** @param {TsNode} node */
  const descend = (node) => {
    let pushed = false;
    if (syn.FUNCTION_TYPES.has(node.type)) {
      const rec = {
        id: file + '#' + (nextId++),
        file,
        name: syn.functionNameOf(node),
        type: node.type,
        line: rowOf(node, off),
        endLine: node.endPosition.row + 1 + off,
        startIndex: node.startIndex,
        endIndex: node.endIndex,
        parent: enclosingFn()?.id ?? null,
        lang: syn.name,
        node,
        returns: /** @type {ReturnSite[]} */ ([]),
      };
      functions.push(rec);
      byNode.set(node.id, rec);
      fnStack.push(rec);
      pushed = true;
    }

    collectSite(node);

    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      if (child) descend(child);
    }
    if (pushed) fnStack.pop();
  };

  // ------------------------------------------------------------ one node
  /** @param {TsNode} node */
  function collectSite(node) {
    const fn = enclosingFn();

    // ---- reads
    if (syn.isCall(node) && !(syn.isTypeOnlyCall && syn.isTypeOnlyCall(node))) {
      // Type-only `import("...")` is a call_expression in this grammar and
      // used to join the dynamic-import population. It cannot hang.
      const callee = syn.calleeText(node);
      const fam = familyOf(callee, syn.chainHead(node), syn.name);
      if (fam) {
        const stmt = enclosingStatement(node, syn);
        reads.push({
          file,
          lang: syn.name,
          line: rowOf(node, off),
          callee,
          family: fam,
          fn: fn ? fn.id : null,
          fnName: fn ? fn.name : '<top level>',
          guard: timeoutMarker(stmt.text),
          startIndex: node.startIndex,
          endIndex: node.endIndex,
          stmtStart: stmt.startIndex,
          stmtEnd: stmt.endIndex,
          discarded: valueDiscarded(node, stmt),
        });
      }
    }

    // ---- catch clause
    {
      const site = syn.catchSiteOf(node);
      if (site) handlers.push(makeHandler({ kind: 'catch', node, fn, opNode: null, ...site }));
    }

    // ---- .catch(callback)
    {
      const site = syn.promiseCatchOf(node);
      if (site) handlers.push(makeHandler({ kind: 'promise-catch', node, fn, ...site }));
    }

    // ---- if (error) { ... }
    if (node.type === 'if_statement') {
      const cond = syn.conditionOf(node);
      const names = errorNamesInCondition(cond, syn);
      if (names) {
        const cons = node.childForFieldName('consequence');
        if (cons) {
          handlers.push(makeHandler({
            kind: 'error-branch',
            node, body: cons, param: null, fn,
            guardedFrom: null, guardedTo: null,
            opNode: null,
            errorNames: names,
            condition: cond,
          }));
        }
      }
    }

    // ---- returns
    if (fn && node.type === 'return_statement') {
      const value = node.namedChildCount ? node.namedChild(0) : null;
      fn.returns.push(makeReturn(node, value, fn));
    }
  }

  // ------------------------------------------------------------ handlers
  /**
   * @param {{ kind: HandlerKind, node: TsNode, body?: TsNode | null, param?: TsNode | null, fn: FunctionSite | null, guardedFrom?: number | null, guardedTo?: number | null, opNode?: TsNode | null, errorNames?: string[], condition?: TsNode | null }} spec
   * @returns {HandlerSite}
   */
  function makeHandler({ kind, node, body, param, fn, guardedFrom, guardedTo, opNode, errorNames, condition }) {
    const binding = param ? syn.bindingText(param) : null;
    const bindings = binding ? [binding] : (errorNames || []).filter(n => n !== '<not ok>');
    const effects = handlerEffects(body, bindings);
    effects.explicitFallback = kind === 'catch' && hasExplicitCatchFallback(node, body);
    effects.handlesFailure = kind === 'error-branch' &&
      !conditionDropsError(condition) &&
      errorBranchSignalsFailure(body, syn);
    return {
      file,
      lang: syn.name,
      kind,
      line: rowOf(node, off),
      bodyLine: body ? rowOf(body, off) : rowOf(node, off),
      fn: fn ? fn.id : null,
      fnName: fn ? fn.name : '<top level>',
      binding,
      errorNames: errorNames || (binding ? [binding] : []),
      effects,
      answer: handlerAnswer(body, off),
      startIndex: node.startIndex,
      endIndex: node.endIndex,
      guardedFrom: guardedFrom ?? null,
      guardedTo: guardedTo ?? null,
      opText: opNode ? normaliseText(opNode.text).slice(0, 120) : null,
      snippet: snippetOf(body || node),
      family: null,       // filled in below, once every read is known
      opLabel: null,
      opDiscarded: false,
    };
  }

  /**
   * WHAT COUNTS AS LEAVING A TRACE.
   *
   * Not "does it contain a console.log". The criterion that survived contact
   * with real code is: DOES THE HANDLER USE THE FAILURE AT ALL. A handler that
   * never touches its own error binding, throws nothing, logs nothing and
   * assigns to nothing error-shaped has, by construction, discarded the only
   * evidence that anything went wrong.
   *
   * The alternative — a list of approved logging calls — was tried first and
   * was wrong in both directions on the first real file it met. It called a
   * handler that recorded the reason into a local variable a swallower, because
   * the variable was not named `error`; and it would have passed any handler
   * that logged and then returned the ambiguous value anyway.
   */
  /**
   * @param {TsNode | null | undefined} body
   * @param {string[]} bindings
   * @returns {HandlerEffects}
   */
  function handlerEffects(body, bindings) {
    /** @type {HandlerEffects} */
    const e = {
      usesBinding: false, logs: false, rethrows: false,
      assignsErrorTarget: false, handlesFailure: false, statements: 0, empty: true,
      cleanup: false,
    };
    if (!body) return e;

    walk(body, n => {
      if (n.type === 'comment') return;
      if (syn.STATEMENT_TYPES.has(n.type)) { e.statements++; e.empty = false; }
      if (syn.BINDING_REF_TYPES.has(n.type) && !isNonReadBindingSite(n) &&
        bindings.includes(n.text)) e.usesBinding = true;
      const path = memberAccessPath(n);
      if (path && bindings.includes(path)) e.usesBinding = true;
      if (syn.RETHROW_TYPES.has(n.type)) e.rethrows = true;
      if (syn.isCall(n)) {
        const c = syn.calleeText(n);
        const tail = c.split('.').pop() ?? '';
        if (TRACE_HEAD.test(c) || TRACE_TAIL.test(tail) || TRACE_SETTER.test(tail) ||
          syn.TRACE_NAMES.has(tail)) e.logs = true;
        if (/^(Promise\.reject|reject)$/.test(c)) e.rethrows = true;
      }
      if (n.type === 'assignment_expression') {
        const l = n.childForFieldName('left');
        if (l && ERROR_NAME.test(normaliseText(l.text))) e.assignsErrorTarget = true;
      }
    });

    // An expression-bodied arrow (`() => []`) has no statement node at all, and
    // counting it as empty would report every one of them under rule 1 — which
    // is rule 2's business, not rule 1's.
    if (e.statements === 0 && !syn.isBlock(body)) e.empty = false;
    e.cleanup = isCleanupOnly(body);
    return e;
  }

  /**
   * True when every statement in this handler is a cleanup call.
   * Nested handlers and nested functions do not count: `handle.close()`
   * inside an inner try is not the outer catch cleaning up.
   *
   * @param {TsNode} body
   * @returns {boolean}
   */
  function isCleanupOnly(body) {
    if (!syn.isBlock(body)) return false;
    let sawCleanup = false;
    for (let i = 0; i < body.namedChildCount; i++) {
      const st = body.namedChild(i);
      if (!st || st.type === 'comment') continue;
      if (st.type === 'expression_statement') {
        const expr = st.namedChild(0) || st.childForFieldName('expression');
        if (expr && syn.isCall(expr)) {
          const tail = (syn.calleeText(expr).split('.').pop() ?? '');
          if (CLEANUP_TAIL.test(tail)) { sawCleanup = true; continue; }
        }
      }
      return false;
    }
    return sawCleanup;
  }

  const LOOP_TYPES = new Set([
    'for_statement', 'for_in_statement', 'while_statement', 'do_statement',
    'enhanced_for_statement',
  ]);

  /**
   * @param {TsNode | null | undefined} root
   * @param {Set<string> | null} skipTypes
   * @param {(n: TsNode) => void} fn
   */
  function walkOwn(root, skipTypes, fn) {
    if (!root) return;
    fn(root);
    for (let i = 0; i < root.childCount; i++) {
      const ch = root.child(i);
      if (!ch) continue;
      if (syn.FUNCTION_TYPES.has(ch.type)) continue;
      // Nested handlers own their own fallbacks. A return, assignment, or
      // continue inside a nested catch is not the outer catch's action.
      // catch_clause covers JS/TS/Java/Dart; isHandlerBody also covers Dart
      // `on Type { }` handlers, whose body is a sibling block of the clause.
      if (ch.type === 'catch_clause' || syn.isHandlerBody(ch)) continue;
      if (skipTypes && skipTypes.has(ch.type)) continue;
      walkOwn(ch, skipTypes, fn);
    }
  }

  /**
   * @param {TsNode | null | undefined} catchNode
   * @returns {TsNode | null}
   */
  function tryBodyOf(catchNode) {
    const tryStmt = catchNode && catchNode.parent;
    if (!tryStmt) return null;
    const byField = tryStmt.childForFieldName && tryStmt.childForFieldName('body');
    if (byField) return byField;
    for (let i = 0; i < tryStmt.namedChildCount; i++) {
      const ch = tryStmt.namedChild(i);
      if (!ch) continue;
      if (ch.id === catchNode.id) break;
      if (syn.isBlock(ch)) return ch;
    }
    return null;
  }

  /**
   * True when a catch block itself performs an explicit fallback:
   *   1. returns a value (not a bare `return;`),
   *   2. assigns to a target also assigned inside its `try` block, or
   *   3. continues an enclosing loop.
   */
  /**
   * @param {TsNode} catchNode
   * @param {TsNode | null | undefined} body
   * @returns {boolean}
   */
  function hasExplicitCatchFallback(catchNode, body) {
    if (!body) return false;
    let found = false;

    walkOwn(body, null, n => {
      if (found) return;
      if (n.type === 'return_statement' && n.namedChildCount > 0) {
        const v = n.namedChild(0);
        if (classify(v, syn).kind !== 'ambiguous') found = true;
      }
    });
    if (found) return true;

    walkOwn(body, LOOP_TYPES, n => {
      if (found) return;
      if (n.type === 'continue_statement') found = true;
    });
    if (found) return true;

    const tryBody = tryBodyOf(catchNode);
    if (!tryBody) return false;
    /** @type {Set<string>} */
    const tryTargets = new Set();
    walkOwn(tryBody, null, n => {
      if (n.type === 'assignment_expression') {
        const l = n.childForFieldName('left');
        if (l) tryTargets.add(normaliseText(l.text));
      }
    });
    if (tryTargets.size === 0) return false;

    walkOwn(body, null, n => {
      if (found) return;
      if (n.type === 'assignment_expression') {
        const l = n.childForFieldName('left');
        const r = n.childForFieldName('right');
        if (l && r && tryTargets.has(normaliseText(l.text)) && classify(r, syn).kind !== 'ambiguous') {
          found = true;
        }
      }
    });
    return found;
  }

  /** What the handler hands back: the value, and whether it names its own outcome. */
  /**
   * @param {TsNode | null | undefined} body
   * @param {number} offset
   * @returns {HandlerAnswer | null}
   */
  function handlerAnswer(body, offset) {
    if (!body) return null;
    if (!syn.isBlock(body)) {
      const c = classify(body, syn);
      const unwrapped = unwrap(body, syn);
      return { ...c, line: rowOf(body, offset), text: normaliseText(unwrapped ? unwrapped.text : body.text).slice(0, 80) };
    }
    /** @type {HandlerAnswer | null} */
    let found = null;
    walk(body, n => {
      if (found) return;
      if (n.type === 'return_statement') {
        const v = n.namedChildCount ? n.namedChild(0) : null;
        const c = classify(v, syn);
        const unwrapped = v ? unwrap(v, syn) : null;
        found = { ...c, line: rowOf(n, offset), text: unwrapped ? normaliseText(unwrapped.text).slice(0, 80) : 'undefined' };
      }
    });
    if (found) return found;
    // No return at all: look for an assignment of an ambiguous value, which is
    // the same collapse written as a statement instead of an answer.
    walk(body, n => {
      if (found) return;
      if (n.type === 'assignment_expression') {
        const r = n.childForFieldName('right');
        const c = classify(r, syn);
        if (c.kind === 'ambiguous') {
          const l = n.childForFieldName('left');
          found = {
            ...c, line: rowOf(n, offset),
            text: (l ? normaliseText(l.text) + ' = ' : '') + c.value,
            assigned: true,
          };
        }
      }
    });
    return found;
  }

  /**
   * @param {TsNode} node
   * @returns {string}
   */
  function snippetOf(node) {
    return String(node.text).replace(/\s+/g, ' ').trim().slice(0, 100);
  }

  // ------------------------------------------------------------ returns
  /**
   * A return is on the FAILURE path when it sits inside a catch clause, inside
   * the taken branch of an error test, or inside a `.catch()` callback. It is on
   * the NORMAL path otherwise.
   *
   * `potentialEmpty` is the second half of rule 4 and the reason it works on
   * real code. The normal path rarely writes `return []`; it writes
   * `return data ?? []`. Those are the same answer whenever the query came back
   * empty, and refusing to see that would leave the rule firing only on code
   * simple enough not to need it.
   */
  /**
   * A RETURN THAT ANSWERS A MALFORMED QUESTION, not an empty result.
   *
   * `if (mediaSourcesTxt == null) return null` has not looked at anything yet,
   * so it cannot be the path where this function looked and found nothing. Rule
   * 4 collided it with a catch answering the same null and reported a collapse
   * in methods whose javadoc documented the deliberate split it was accusing
   * them of losing. Five of the six false alarms in the first sample of
   * test/precision.json are this one shape.
   *
   * THE CONDITION MUST MENTION NOTHING BUT PARAMETERS, and that half is what
   * does the work. `if (resumePath == null)` on a local read out of a config is
   * a statement about what this function found, and stays an empty path.
   */
  /**
   * @param {TsNode} node
   * @param {FunctionSite | null} fn
   * @returns {boolean}
   */
  function isPrecondition(node, fn) {
    if (!fn) return false;
    if (fn.params === undefined) fn.params = syn.parameterNames(fn.node);
    const params = fn.params;
    if (!params || !params.size) return false;

    /** @type {TsNode | null} */
    let n = node.parent;
    /** @type {TsNode | null} */
    let cond = null;
    while (n && n !== fn.node) {
      if (n.type === 'if_statement') {
        const cons = n.childForFieldName('consequence');
        if (cons && node.startIndex >= cons.startIndex && node.endIndex <= cons.endIndex) {
          cond = syn.conditionOf(n);
          break;
        }
      }
      n = n.parent;
    }
    if (!cond) return false;

    let onlyParams = true;
    walk(cond, x => {
      if (!onlyParams || !syn.IDENT_TYPES.has(x.type)) return;
      if (!params.has(x.text) && !syn.PRECONDITION_NAMES.has(x.text)) onlyParams = false;
    });
    if (!onlyParams) return false;

    return unparenthesise(normaliseText(cond.text)).split('||')
      .every(operand => syn.ABSENCE_TESTS.some(([, re]) => re.test(operand)));
  }

  /**
   * @param {TsNode} node
   * @param {TsNode | null} value
   * @param {FunctionSite} fn
   * @returns {ReturnSite}
   */
  function makeReturn(node, value, fn) {
    const c = classify(value, syn);
    return {
      line: rowOf(node, off),
      path: pathOf(node, fn),
      guard: isPrecondition(node, fn),
      kind: c.kind,
      value: c.value,
      potential: potentialEmpty(value),
      literal: !!value && syn.LITERAL_TYPES.has(unwrap(value, syn)?.type ?? ''),
      text: value ? normaliseText(unwrap(value, syn)?.text ?? value.text).slice(0, 80) : 'undefined',
    };
  }

  /**
   * DID THIS OPERATION'S VALUE GO ANYWHERE. A write standing alone as a
   * statement answers nothing; a read whose value is assigned, returned or
   * tested answers something. That is the difference between a command and a
   * query, and it is the only honest way to tell them apart — a table of
   * write-sounding method names would be the same mistake as a table of read
   * families fitted to one application.
   */
  /**
   * @param {TsNode} callNode
   * @param {TsNode} stmt
   * @returns {boolean}
   */
  function valueDiscarded(callNode, stmt) {
    if (stmt.type !== syn.EXPRESSION_STATEMENT_TYPE) return false;
    /** @type {TsNode | null} */
    let e = stmt.namedChildCount ? stmt.namedChild(0) : null;
    while (e && syn.STATEMENT_WRAPPER_TYPES.has(e.type) && e.namedChildCount) e = e.namedChild(0);
    // THE WHOLE CHAIN IS THE OPERATION. `supabase.from(t).update(v).eq(i, x);`
    // records its read at `update`, while the statement ends at `eq` — so the
    // test is containment, not equality. An expression statement ending in a
    // call uses its value for nothing; one ending in an assignment does, and
    // an assignment is not a call.
    if (!e || !syn.isCall(e)) return false;
    return callNode.startIndex >= e.startIndex && callNode.endIndex <= e.endIndex;
  }

  /**
   * @param {TsNode} node
   * @param {FunctionSite | null} fn
   * @returns {'failure' | 'normal'}
   */
  function pathOf(node, fn) {
    /** @type {TsNode | null} */
    let n = node.parent;
    const stop = fn ? fn.node : root;
    while (n && n !== stop) {
      if (n.type === 'catch_clause') return 'failure';
      // ASKED OF THE LANGUAGE, because one of the three cannot be asked by node
      // type: a Dart handler body is a sibling of its clause, so the walk above
      // never reaches a catch_clause and every return inside a Dart catch read
      // as a normal one. See isHandlerBody in each syntax module.
      if (syn.isHandlerBody(n)) return 'failure';
      if (n.type === 'if_statement') {
        const cons = n.childForFieldName('consequence');
        if (cons && node.startIndex >= cons.startIndex && node.endIndex <= cons.endIndex &&
          errorNamesInCondition(syn.conditionOf(n), syn)) return 'failure';
      }
      n = n.parent;
    }
    // A `.catch()` callback has no normal path at all: everything it returns is
    // an answer to a failure.
    if (fn && syn.isFailureOnlyCallback(fn.node)) return 'failure';
    return 'normal';
  }

  /**
   * @param {TsNode | null | undefined} value
   * @returns {string | null}
   */
  function potentialEmpty(value) {
    if (!value) return 'undefined';
    const n = unwrap(value, syn);
    if (!n) return null;
    const c = classify(n, syn);
    if (c.kind === 'ambiguous') return c.value;
    if (n.type === 'binary_expression') {
      const op = n.childForFieldName('operator');
      const opText = op ? op.text : (n.child(1)?.text ?? '');
      if (opText === '??' || opText === '||') {
        const right = n.childForFieldName('right');
        return right ? potentialEmpty(right) : null;
      }
    }
    if (n.type === 'ternary_expression') {
      const a = n.childForFieldName('consequence');
      const b = n.childForFieldName('alternative');
      return (a ? potentialEmpty(a) : null) || (b ? potentialEmpty(b) : null);
    }
    return null;
  }

  descend(root);

  // ------------------------------------------------------------ arrow bodies
  // An expression-bodied arrow returns without a return_statement. Adding it
  // here rather than in the walk keeps `descend` about structure only.
  for (const fn of functions) {
    const body = syn.expressionBody(fn.node);
    if (!body) continue;
    fn.returns.push(makeReturn(body, body, fn));
  }

  // A FUNCTION THAT ANSWERS NOTHING CANNOT ANSWER THE SAME THING TWICE. Every
  // return of a void method is `undefined`, so its failure path and its empty
  // path are identical by construction and saying so is vacuous. Rule 4
  // reported two of them; one really is a defect, and rule 1 is the rule that
  // can say so.
  for (const fn of functions)
    fn.answerless = fn.returns.length > 0 && fn.returns.every(r => r.text === 'undefined');

  // A FUNCTION THAT HANDS BACK NO DATA HAS NO EMPTY ANSWER TO BE MISTAKEN FOR.
  // Rule 2 asks whether a caller can tell a failure answer apart from the
  // empty result. Under a COMMAND there is no empty result: a write either
  // happened or it did not, and the flag reports which. The operation's own
  // value never reaches the answer, so every return is written into the source
  // rather than computed, and a constant cannot collide with data that was
  // never handed back.
  //
  // Measured 2026-09-21 on a closed-source Flutter application. `giveConsent`
  // and `hasGivenConsent` sit four hundred lines apart in one file and are
  // identical in everything a handler can see — same family, same `false`, same
  // empty binding. The first discards the write's result and answers `true`;
  // the second returns the read itself, which can legitimately be `false`. Only
  // the second collapses two states into one, and only it is a defect.
  //
  // THE TEST IS NOT `path === 'failure'`, deliberately. In Dart the catch body
  // is a sibling of the clause rather than a child, so a return inside a catch
  // is labelled `normal` there while JS and Java label it `failure`. A
  // correction resting on that field would have been right in two languages and
  // silently wrong in the third. Every return is asked instead, and the
  // handler's own answer is a literal in the cases this is about anyway.
  for (const fn of functions)
    fn.constantAnswers = fn.returns.length > 0 && fn.returns.every(r => r.literal);

  // ------------------------------------------------------------ handler families
  // Which read was this handler handling? Answered from the read list rather
  // than by re-walking, so a handler and a read can never disagree about what
  // family an operation belongs to.
  //
  // A READ UNDER ITS OWN HANDLER DOES NOT REACH THIS ONE. The failure of a call
  // wrapped in a nested try never arrives at the outer catch, so it is not the
  // operation the outer catch is standing over — and because it is nested it is
  // also the LAST read in source order, so it won the label every time.
  //
  // Measured on the defect this was found with. A method opens a directory
  // stream in a try-with-resources and, inside the stream, reads each entry's
  // attributes in a try of its own. The report named the handler after the
  // inner read, whose IOException it never sees, and told the reader to go and
  // look at the wrong call. Both are `fs`, so nothing moved except the sentence
  // the reader is asked to act on — which is the part of a finding that has to
  // be true before any of the rest is worth anything.
  //
  // Containment is STRICT, because Java writes two catch clauses over one try
  // and neither of them shields the other.
  const shields = handlers.filter(x => x.guardedFrom !== null && x.guardedTo !== null);
  /**
   * @param {HandlerSite} h
   * @param {ReadSite} r
   */
  const shielded = (h, r) => shields.some(s =>
    s !== h &&
    s.guardedFrom !== null && s.guardedTo !== null &&
    h.guardedFrom !== null && h.guardedTo !== null &&
    s.guardedFrom >= h.guardedFrom && s.guardedTo <= h.guardedTo &&
    (s.guardedFrom > h.guardedFrom || s.guardedTo < h.guardedTo) &&
    r.startIndex >= s.guardedFrom && r.endIndex <= s.guardedTo);

  for (const h of handlers) {
    /** @type {ReadSite[]} */
    let candidates = [];
    if (h.guardedFrom !== null && h.guardedTo !== null) {
      const from = h.guardedFrom;
      const to = h.guardedTo;
      candidates = reads.filter(r =>
        r.startIndex >= from && r.endIndex <= to && !shielded(h, r));
    } else if (h.kind === 'error-branch' && h.fn) {
      // The error name was destructured out of a read a few lines above. Find
      // the read whose own statement introduced it.
      candidates = reads.filter(r =>
        r.fn === h.fn && r.startIndex < h.startIndex &&
        h.errorNames.some(nm => {
          if (nm === '<not ok>') return false;
          const stmt = sourceBetween(r.stmtStart, r.stmtEnd);
          if (sourceMentionsName(stmt, nm)) return true;
          // `const result = await read(); if (result.error)` — the read
          // introduced `result`, not the property spelling `result.error`.
          // The root must be a whole identifier: `results` is not `result`,
          // and an empty root from a path that starts with `.` matches nothing.
          const rootName = nm.includes('.') ? (nm.split('.')[0] ?? '') : '';
          return sourceMentionsName(stmt, rootName);
        }));
      candidates = candidates.slice(-1);
    }
    if (candidates.length) {
      const last = candidates[candidates.length - 1];
      if (last) {
        h.family = last.family;
        h.opLabel = last.callee;
        h.opDiscarded = last.discarded === true;
      }
    }
  }

  /**
   * @param {number} a
   * @param {number} b
   * @returns {string}
   */
  function sourceBetween(a, b) {
    return root.text.slice(a - root.startIndex, b - root.startIndex);
  }

  return {
    file,
    functions,
    handlers,
    reads,
    hasParseError: root.hasError,
  };
}
