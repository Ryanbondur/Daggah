import { describe, expect, it } from 'vitest';
import {
  generateAccountCode,
  mintGuestSecret,
  normalizeAccountCode,
  parseAccountLink,
} from './accountCode';

describe('account link parsing', () => {
  it('accepts a legacy code and a server-issued code~secret', () => {
    const code = generateAccountCode();
    expect(parseAccountLink(code)).toEqual({ code, secret: null });
    expect(parseAccountLink(`  ${code}  `)?.code).toBe(code);

    const secret = 'a'.repeat(43);
    expect(parseAccountLink(`${code}~${secret}`)).toEqual({ code, secret });
    expect(parseAccountLink(`${code}~short`)).toBeNull();
    expect(parseAccountLink('not-a-code')).toBeNull();
    expect(normalizeAccountCode(code)).toBe(code);
  });

  it('mints a guest secret long enough to store and send', () => {
    const secret = mintGuestSecret();
    expect(secret.length).toBeGreaterThanOrEqual(32);
    expect(/^[A-Za-z0-9_-]+$/.test(secret)).toBe(true);
  });
});
