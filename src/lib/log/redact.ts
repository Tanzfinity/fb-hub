/**
 * Redaction for structured logs. Pure (no server imports) so it can be unit tested.
 *
 * Any key whose normalised name (lower case, without `_`, `-`, `.` or spaces) contains
 * one of SENSITIVE_KEY_PARTS has its value replaced, whatever the value is. Strings are
 * also scrubbed for bearer tokens, JWTs and email addresses, which turn up inside error
 * messages.
 */

export const REDACTED = "[redacted]";

/** Normalised fragments; a key matches when its normalised form contains one. */
export const SENSITIVE_KEY_PARTS = [
  "password",
  "passwd",
  "passcode",
  "token",
  "secret",
  "authorization",
  "cookie",
  "apikey",
  "privatekey",
  "credential",
  // AI Core run keys and the server's run proof (run_key, runKey, serverProof).
  "runkey",
  "serverproof",
  "signature",
  "ninumber",
  "nationalinsurance",
  "dateofbirth",
  "birthdate",
  "dob",
  "health",
  "medical",
  "consultation",
  "allergy",
  "bankaccount",
  "sortcode",
  "iban",
] as const;

const MAX_DEPTH = 6;
const MAX_ARRAY = 50;
const MAX_STRING = 2000;

function normaliseKey(key: string) {
  return key.toLowerCase().replace(/[\s_.-]/g, "");
}

export function isSensitiveKey(key: string): boolean {
  const k = normaliseKey(key);
  return SENSITIVE_KEY_PARTS.some((part) => k.includes(part));
}

const BEARER = /\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function scrubString(value: string): string {
  const scrubbed = value
    .replace(BEARER, (_m, scheme: string) => `${scheme} ${REDACTED}`)
    .replace(JWT, REDACTED)
    .replace(EMAIL, "[email]");
  return scrubbed.length > MAX_STRING ? `${scrubbed.slice(0, MAX_STRING)}…` : scrubbed;
}

/**
 * Errors become plain objects: name, message, code and stack (scrubbed and capped). Other
 * own properties (a database error's `details`, which can quote row values) are dropped.
 */
function serialiseError(error: Error, depth: number, seen: WeakSet<object>) {
  const out: Record<string, unknown> = { name: error.name, message: scrubString(error.message) };
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" || typeof code === "number") out.code = code;
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest === "string") out.digest = digest;
  if (error.stack) out.stack = scrubString(error.stack.split("\n").slice(0, 9).join("\n"));
  if (error.cause !== undefined) out.cause = redactValue(error.cause, depth + 1, seen);
  return out;
}

function redactValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  switch (typeof value) {
    case "string":
      return scrubString(value);
    case "number":
    case "boolean":
      return value;
    case "bigint":
      return value.toString();
    case "function":
    case "symbol":
      return undefined;
  }
  if (depth >= MAX_DEPTH) return "[truncated]";
  const obj = value as object;
  if (seen.has(obj)) return "[circular]";
  seen.add(obj);
  if (value instanceof Error) return serialiseError(value, depth, seen);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ARRAY).map((v) => redactValue(v, depth + 1, seen));
    if (value.length > MAX_ARRAY) items.push(`[+${value.length - MAX_ARRAY} more]`);
    return items;
  }
  if (value instanceof Map) {
    return redactObject(Object.fromEntries(value), depth, seen);
  }
  if (typeof FormData !== "undefined" && value instanceof FormData) {
    // Never log form contents: only which fields were sent.
    return { formDataKeys: [...new Set([...value.keys()])] };
  }
  return redactObject(value as Record<string, unknown>, depth, seen);
}

function redactObject(obj: Record<string, unknown>, depth: number, seen: WeakSet<object>) {
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(obj)) {
    if (isSensitiveKey(key)) {
      out[key] = REDACTED;
      continue;
    }
    const r = redactValue(v, depth + 1, seen);
    if (r !== undefined) out[key] = r;
  }
  return out;
}

/** Returns a JSON-safe, redacted copy of `fields`. Never mutates the input. */
export function redact(fields: Record<string, unknown>): Record<string, unknown> {
  return redactObject(fields, 0, new WeakSet());
}
