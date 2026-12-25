/**
 * Returns `value` only when it is a safe same-origin relative path to redirect to after
 * auth. Rejects absolute URLs, protocol-relative URLs (`//evil.com`), backslash tricks
 * (`/\evil.com`, which browsers normalise to `//evil.com`), control characters and
 * overly long values.
 */
export function safeNextPath(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  if (value.length > 512) return undefined;
  if (!value.startsWith('/') || value.startsWith('//')) return undefined;
  if (/[\\\u0000-\u001F\u007F]/.test(value)) return undefined;
  return value;
}
