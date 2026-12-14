import { describe, expect, it } from 'vitest';
import { CSRF_HEADER, CSRF_HEADER_VALUE, csrfHeaders } from './csrf';

describe('csrfHeaders', () => {
  it('sends the custom CSRF header used by mutating API fetches', () => {
    expect(csrfHeaders()).toEqual({ [CSRF_HEADER]: CSRF_HEADER_VALUE });
    expect(CSRF_HEADER).toBe('x-daggah-csrf');
    expect(CSRF_HEADER_VALUE).toBe('1');
  });
});
