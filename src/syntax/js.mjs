// looks-clean — the JavaScript/TypeScript node vocabulary.
//
// EVERYTHING HERE USED TO LIVE INLINE IN ir.mjs, and it had to come out before a
// second language could be read at all. Pointed at a Java file, the old ir.mjs
// produced 0 functions, 0 reads and 6 handlers with no family — because every
// one of its questions was spelled in tree-sitter-javascript's node types:
// `call_expression` with a `function` field, `catch_clause` with a `parameter`
// field, `arrow_function` for a callback. Java answers `method_invocation` with
// `object`/`name`, `catch_formal_parameter`, `lambda_expression`, so the tool
// read the file, found nothing, and printed `findings: 0`.
//
// That is this project's own subject matter: a failure indistinguishable from an
// empty result. Splitting the vocabulary out is what makes the failure
// impossible to repeat quietly — a language either has an entry here or it is
// not in `parser.mjs`, and there is no third state where it is read and
// understood by nobody.
//
// WHAT A VOCABULARY OWES THE RULES. ir.mjs asks the questions ("is this a call",
// "what does this clause handle"); a module in this directory answers them for
// one grammar. No rule ever sees a node type.
import { normaliseText } from '../values.mjs';

/** @typedef {import('../types.mjs').TsNode} TsNode */

export const name = 'js';

export const FUNCTION_TYPES = new Set([
  'function_declaration', 'function_expression', 'function',
  'generator_function', 'generator_function_declaration',
  'arrow_function', 'method_definition',
]);

export const STATEMENT_TYPES = new Set([
  'expression_statement', 'lexical_declaration', 'variable_declaration',
  'return_statement', 'if_statement', 'for_statement', 'for_in_statement',
  'while_statement', 'do_statement', 'throw_statement', 'switch_statement',
  'try_statement', 'labeled_statement', 'public_field_definition',
  'break_statement', 'continue_statement',
]);

/** The node types that spell a name, for reading an `if` condition. */
export const IDENT_TYPES = new Set([
  'identifier', 'property_identifier', 'shorthand_property_identifier',
]);

// A SEPARATE, NARROWER SET, AND DELIBERATELY NOT IDENT_TYPES. Asking "does
// this handler touch its error binding" is not the same question as "what
// names appear in this condition". `catch (e) { send({ e: 1 }) }` holds a
// property_identifier spelled `e` that has nothing to do with the binding,
// and counting it would call that handler one that uses the failure.
// `{ error, code }` uses the error as much as `{ error: error, code }` does.
export const BINDING_REF_TYPES = new Set(['identifier', 'shorthand_property_identifier']);

// Calls this language spells as output that the shared trace vocabulary in
// ir.mjs does not already cover. `print` is NOT one of them here: in
// JavaScript it is a page instruction, not a log.
export const TRACE_NAMES = new Set();

// Values written into the source rather than computed from anything. A
// function whose every return is one of these hands back no data — see
// constantAnswers in ir.mjs.

// WHETHER AN OPERATION'S VALUE GOES ANYWHERE. Used only to tell a write from a
// read — see valueDiscarded in ir.mjs. Kept apart from UNWRAP_TYPES on
// purpose: that set feeds classify() and valueKey(), and widening it would
// move numbers in every rule.
export const EXPRESSION_STATEMENT_TYPE = 'expression_statement';
export const STATEMENT_WRAPPER_TYPES = new Set([
  'await_expression', 'parenthesized_expression',
]);

export const LITERAL_TYPES = new Set([
  'true', 'false', 'number', 'string', 'template_string', 'null', 'undefined', 'regex',
]);

/**
 * Is this node the body of a handler — the place a failure lands?
 *
 * DELIBERATELY NARROW HERE, and exactly equivalent to the `catch_clause` test
 * that pathOf already makes while walking up. A promise handler,
 * `.catch(e => ...)`, is a handler too, and widening this to include one would
 * change which returns count as failure paths in every JavaScript project
 * measured so far. That is a separate decision with its own measurement; this
 * hook exists because Dart cannot answer the question by node type at all.
 */
/** @param {TsNode} node */
export const isHandlerBody = node =>
  node.type === 'statement_block' && !!node.parent && node.parent.type === 'catch_clause';

export const BLOCK_TYPE = 'statement_block';

/** Where the condition of an `if` is kept. Dart keeps it by position instead. */
/** @param {TsNode} node */
export const conditionOf = node => node.childForFieldName('condition');

/** How this language spells "hand the failure on". Dart spells it as an expression. */
export const RETHROW_TYPES = new Set(['throw_statement']);
/** @param {TsNode | null | undefined} node */
export const isBlock = node => !!node && node.type === 'statement_block';

/** @param {TsNode} node */
export const isCall = node => node.type === 'call_expression';

// Type positions in the TypeScript grammar. A runtime `import("./x")` is a
// call; the same spelling in `type Foo = import("./x").Foo` is also a
// call_expression, which is why familyOf used to treat declaration files as
// dynamic imports with no time limit.
const TYPE_POSITION_TYPES = new Set([
  'type_annotation', 'type_arguments', 'type_alias_declaration', 'type_query',
  'type_parameter', 'type_parameters', 'generic_type', 'parenthesized_type',
  'intersection_type', 'union_type', 'tuple_type', 'array_type', 'object_type',
  'function_type', 'constructor_type', 'readonly_type', 'literal_type',
  'predefined_type', 'nested_type_identifier', 'lookup_type', 'conditional_type',
  'infer_type', 'template_literal_type', 'mapped_type_clause', 'index_signature',
  'property_signature', 'method_signature', 'call_signature', 'construct_signature',
  'function_signature', 'abstract_method_signature', 'interface_declaration',
  'interface_body', 'ambient_declaration', 'implements_clause',
  'extends_type_clause', 'type_predicate', 'type_predicate_annotation',
  'asserts', 'optional_type', 'flow_maybe_type', 'existential_type',
  'template_type', 'adding_type_annotation', 'opting_type_annotation',
  'omitting_type_annotation', 'import_type',
]);

/**
 * True when this call sits in a TypeScript type, not in a runtime expression.
 * `await import("./x")` is a read. `type T = import("./x").T` is not.
 *
 * @param {TsNode} node
 * @returns {boolean}
 */
export function isTypeOnlyCall(node) {
  /** @type {TsNode | null} */
  let child = node;
  let parent = node.parent;
  while (parent && child) {
    const kind = parent.type;
    if (TYPE_POSITION_TYPES.has(kind) || kind.startsWith('type_') || kind.endsWith('_type'))
      return true;
    if (kind === 'as_expression' || kind === 'satisfies_expression' || kind === 'type_assertion') {
      const typeNode = parent.childForFieldName('type') ||
        parent.namedChild(parent.namedChildCount - 1);
      if (typeNode && child.startIndex >= typeNode.startIndex && child.endIndex <= typeNode.endIndex)
        return true;
    }
    child = parent;
    parent = parent.parent;
  }
  return false;
}

// ------------------------------------------------------------------- values
//
// The spellings of an ambiguous answer. What ambiguity MEANS is in values.mjs;
// this is only how JavaScript writes it.
export const AMBIGUOUS_LITERALS = new Map([
  ['[]', '[]'],
  ['{}', '{}'],
  ['null', 'null'],
  ['undefined', 'undefined'],
  ['0', '0'],
  ['-0', '0'],
  ['false', 'false'],
  ["''", "''"],
  ['""', "''"],
  ['``', "''"],
  ['newMap()', 'new Map()'],
  ['newSet()', 'new Set()'],
  ['newMap([])', 'new Map()'],
  ['newSet([])', 'new Set()'],
  ['Object.freeze([])', '[]'],
  ['Object.freeze({})', '{}'],
]);

export const UNWRAP_TYPES = new Set([
  'parenthesized_expression', 'as_expression', 'satisfies_expression',
  'non_null_expression', 'type_assertion', 'await_expression',
]);

export const OBJECT_LITERAL_TYPE = 'object';
export const CONSTRUCTION_TYPES = new Set(['array', 'new_expression']);

/** See values.mjs: matching the tail would make `logger.error(...)` a tagged answer. */
export const OUTCOME_TAIL = false;

/** @param {TsNode} node */
export const valueKey = node => normaliseText(node.text);

/** Every JavaScript wrapper puts the value it wraps first. */
/** @param {TsNode} node */
export const unwrapChild = node => node.namedChild(0);

// ------------------------------------------------------------- preconditions
//
// A GUARD ON AN ARGUMENT IS NOT AN EMPTY RESULT. `if (x == null) return null`
// answers a caller who asked a malformed question; it is not this function
// looking and finding nothing. Rule 4 collided the two and reported a collapse
// in functions that had carefully avoided one.
//
// Two halves decide it, and the first is the one that does the work: the
// condition may mention NOTHING but the function's own parameters. A test on a
// local or on a method of `this` is a statement about what the function found.

/** The names this function binds as parameters. */
/**
 * @param {TsNode} fnNode
 * @returns {Set<string>}
 */
export function parameterNames(fnNode) {
  const out = new Set();
  const p = fnNode.childForFieldName('parameters') || fnNode.childForFieldName('parameter');
  if (!p) return out;
  if (p.type === 'identifier') { out.add(p.text); return out; }
  /**
   * @param {TsNode} node
   */
  const walk = node => {
    if (node.type === 'identifier' || node.type === 'shorthand_property_identifier_pattern')
      out.add(node.text);
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i);
      if (child) walk(child);
    }
  };
  walk(p);
  return out;
}

/** Names a precondition may mention besides the parameters themselves. */
export const PRECONDITION_NAMES = new Set(['length', 'trim']);

/**
 * Spellings of "this argument is absent", one operand at a time.
 * `x != null` is deliberately not here: that is a test for PRESENCE.
 */
export const ABSENCE_TESTS = [
  ['== null', /^\w+===?null$/],
  ['null ==', /^null===?\w+$/],
  ['== undefined', /^\w+===?undefined$/],
  ['falsy', /^!\w+$/],
  ['empty string', /^\w+===?(''|"")$/],
  ['length 0', /^\w+\.length===?0$/],
  ['no length', /^!\w+\.length$/],
  ['trimmed empty', /^\w+\.trim\(\)===?(''|"")$/],
];

/** `sb.from('x').select('y')` -> `sb.from.select`, with the arguments dropped. */
/**
 * @param {TsNode} callNode
 * @returns {string}
 */
export function calleeText(callNode) {
  const f = callNode.childForFieldName('function');
  if (!f) return '';
  return normaliseText(f.text).replace(/\([^()]*\)/g, '').replace(/\[[^\]]*\]/g, '');
}

/** The head of a call chain: `sb.from('x').select('y')` -> `sb`. */
/**
 * @param {TsNode} callNode
 * @returns {string}
 */
export function chainHead(callNode) {
  /** @type {TsNode | null} */
  let n = callNode;
  for (let i = 0; n && i < 40; i++) {
    if (n.type === 'call_expression') { n = n.childForFieldName('function'); continue; }
    if (n.type === 'member_expression') { n = n.childForFieldName('object'); continue; }
    if (n.type === 'await_expression' || n.type === 'parenthesized_expression' ||
      n.type === 'non_null_expression') { n = n.namedChild(0); continue; }
    break;
  }
  return n ? n.text : '';
}

/**
 * @param {TsNode} fnNode
 * @returns {TsNode | null}
 */
export function bodyOf(fnNode) {
  return fnNode.childForFieldName('body') || fnNode.namedChild(fnNode.namedChildCount - 1);
}

/**
 * @param {TsNode} fnNode
 * @returns {TsNode | null}
 */
export function firstParam(fnNode) {
  const p = fnNode.childForFieldName('parameter') || fnNode.childForFieldName('parameters');
  if (!p) return null;
  if (p.type === 'identifier') return p;
  return p.namedChildCount ? p.namedChild(0) : null;
}

/** The text of an error binding. Strips a TypeScript type annotation. */
/** @param {TsNode} param */
export const bindingText = param => normaliseText(param.text).replace(/:.*$/, '');

/**
 * An expression-bodied arrow (`() => []`) returns without a return statement.
 * @returns the expression, or null when the function has a real block.
 */
/**
 * @param {TsNode} fnNode
 * @returns {TsNode | null}
 */
export function expressionBody(fnNode) {
  if (fnNode.type !== 'arrow_function') return null;
  const body = fnNode.childForFieldName('body');
  if (!body || body.type === 'statement_block') return null;
  return body;
}

/**
 * A readable name for a function, for the report and for the fingerprint.
 * An anonymous callback takes the name of what it was passed to, so
 * `.catch(function () { ... })` is reported as `catch callback of sb.rpc`
 * rather than as `<anonymous>` — which is not an identity anybody can look up.
 */
/**
 * @param {TsNode} node
 * @returns {string}
 */
export function functionNameOf(node) {
  const own = node.childForFieldName ? node.childForFieldName('name') : null;
  if (own) return own.text;
  const p = node.parent;
  if (!p) return '<anonymous>';
  if (p.type === 'variable_declarator') {
    const n = p.childForFieldName('name');
    if (n) return n.text;
  }
  if (p.type === 'pair') {
    const k = p.childForFieldName('key');
    if (k) return k.text.replace(/['"`]/g, '');
  }
  if (p.type === 'assignment_expression') {
    const l = p.childForFieldName('left');
    if (l) return normaliseText(l.text);
  }
  if (p.type === 'arguments' && p.parent && p.parent.type === 'call_expression') {
    return calleeText(p.parent) + '()';
  }
  return '<anonymous>';
}

/**
 * A `catch` clause, or null.
 *
 * `guardedFrom`/`guardedTo` bound the source the handler stands over, so the
 * read it is handling can be found without re-walking the tree.
 */
/**
 * @param {TsNode} node
 */
export function catchSiteOf(node) {
  if (node.type !== 'catch_clause') return null;
  const body = node.childForFieldName('body') || node.namedChild(node.namedChildCount - 1);
  const tryStmt = node.parent;
  const tryBlock = tryStmt && tryStmt.type === 'try_statement'
    ? tryStmt.childForFieldName('body') : null;
  return {
    body,
    param: node.childForFieldName('parameter'),
    guardedFrom: tryBlock ? tryBlock.startIndex : node.startIndex,
    guardedTo: tryBlock ? tryBlock.endIndex : node.startIndex,
  };
}

/** `.catch(callback)`, or null. Not every language has a counterpart to promises. */
/**
 * @param {TsNode} node
 */
export function promiseCatchOf(node) {
  if (node.type !== 'call_expression') return null;
  const f = node.childForFieldName('function');
  if (!f || f.type !== 'member_expression') return null;
  const prop = f.childForFieldName('property');
  if (!prop || prop.text !== 'catch') return null;
  const args = node.childForFieldName('arguments');
  const cb = args && args.namedChildCount ? args.namedChild(0) : null;
  if (!cb || !FUNCTION_TYPES.has(cb.type)) return null;
  const receiver = f.childForFieldName('object');
  return {
    body: bodyOf(cb),
    param: firstParam(cb),
    guardedFrom: receiver ? receiver.startIndex : node.startIndex,
    guardedTo: receiver ? receiver.endIndex : node.startIndex,
    opNode: receiver,
  };
}

/**
 * A function with no normal path at all: everything a `.catch()` callback
 * returns is an answer to a failure.
 */
/**
 * @param {TsNode} fnNode
 * @returns {boolean}
 */
export function isFailureOnlyCallback(fnNode) {
  const p = fnNode.parent;
  return !!(p && p.type === 'arguments' && p.parent && p.parent.type === 'call_expression' &&
    /\.catch$/.test(calleeText(p.parent)));
}
