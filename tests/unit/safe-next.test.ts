import { describe, it, expect } from 'vitest';
import { safeNextPath } from '@/lib/safe-next';

describe('safeNextPath', () => {
  it('accepts same-origin relative paths', () => {
    expect(safeNextPath('/')).toBe('/');
    expect(safeNextPath('/group/K7M2QX')).toBe('/group/K7M2QX');
    expect(safeNextPath('/group/K7M2QX?x=1')).toBe('/group/K7M2QX?x=1');
  });

  it('rejects absolute, protocol-relative and backslash redirects', () => {
    expect(safeNextPath('https://evil.example')).toBeUndefined();
    expect(safeNextPath('//evil.example')).toBeUndefined();
    expect(safeNextPath('/\\evil.example')).toBeUndefined();
    expect(safeNextPath('javascript:alert(1)')).toBeUndefined();
    expect(safeNextPath('group/ABC')).toBeUndefined();
  });

  it('rejects control characters, empty values and huge values', () => {
    expect(safeNextPath(undefined)).toBeUndefined();
    expect(safeNextPath('')).toBeUndefined();
    expect(safeNextPath('/ok\nSet-Cookie: x=1')).toBeUndefined();
    expect(safeNextPath('/' + 'a'.repeat(600))).toBeUndefined();
  });
});
