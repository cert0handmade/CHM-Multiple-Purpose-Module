/**
 * Pure TypeScript implementation of RFC 8785 (JSON Canonicalization Scheme - JCS).
 * Deterministic UTF-8 JSON serialization with lexicographical UTF-16 code-unit key sorting.
 */
export function canonicalizeJcs(value: unknown): string {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number') {
    if (!Number.isFinite(value as number)) {
      throw new Error('RFC 8785 JCS forbids NaN and Infinity.');
    }
    return Object.is(value, -0) ? '0' : JSON.stringify(value);
  }
  if (t === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    const items = value.map((item) => (item === undefined ? 'null' : canonicalizeJcs(item)));
    return `[${items.join(',')}]`;
  }
  if (t === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const pairs = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJcs(obj[k])}`);
    return `{${pairs.join(',')}}`;
  }
  throw new Error(`Unsupported value type in JCS canonicalization: ${t}`);
}
