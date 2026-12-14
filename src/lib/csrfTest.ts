/**
 * Shared headers for API unit tests that hit mutating routes.
 * Mirrors a same-origin browser fetch with the CSRF custom header.
 */
import { CSRF_HEADER, CSRF_HEADER_VALUE } from './csrf';

export function csrfTestHeaders(
  extra: Record<string, string> = {},
  opts?: { origin?: string; site?: string },
): Record<string, string> {
  const origin = opts?.origin ?? 'http://localhost';
  const site = opts?.site ?? 'same-origin';
  return {
    [CSRF_HEADER]: CSRF_HEADER_VALUE,
    origin,
    'sec-fetch-site': site,
    ...extra,
  };
}
