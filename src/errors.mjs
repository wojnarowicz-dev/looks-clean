// looks-clean — narrowing for thrown values and JSON text.

/**
 * @param {unknown} err
 * @returns {string}
 */
export function errorCode(err) {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = err.code;
    if (typeof code === 'string' || typeof code === 'number') return String(code);
  }
  return errorMessage(err);
}

/**
 * @param {unknown} err
 * @returns {string}
 */
export function errorMessage(err) {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string')
    return err.message;
  return String(err);
}

/**
 * @param {unknown} err
 * @param {string} code
 * @returns {boolean}
 */
export function hasErrorCode(err, code) {
  return Boolean(err && typeof err === 'object' && 'code' in err && err.code === code);
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {string} text
 * @returns {unknown}
 */
export function parseJson(text) {
  return JSON.parse(text);
}

/**
 * @param {string} message
 * @param {string} code
 * @returns {Error & { code: string }}
 */
export function errorWithCode(message, code) {
  return Object.assign(new Error(message), { code });
}
