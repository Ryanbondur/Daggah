/**
 * Client CSRF headers for state-changing API calls.
 * Must match api/_lib/csrf.ts (PR #173) — custom header blocks simple form CSRF.
 */
export const CSRF_HEADER = 'x-daggah-csrf';
export const CSRF_HEADER_VALUE = '1';

/** Merge into fetch headers for POST / PUT / PATCH / DELETE. */
export function csrfHeaders(): Record<string, string> {
  return { [CSRF_HEADER]: CSRF_HEADER_VALUE };
}
