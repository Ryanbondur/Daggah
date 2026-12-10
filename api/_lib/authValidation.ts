/** Shared username/password rules (safe for client + server). */
import { isCommonPassword } from './commonPasswords';

export const MIN_PASSWORD_LEN = 10;
export const MAX_PASSWORD_LEN = 128;
export const MIN_USERNAME_LEN = 3;
export const MAX_USERNAME_LEN = 24;

/** Letters, digits, underscore, hyphen — no spaces / HTML / unicode tricks. */
export function normalizeUsername(raw: string): string | null {
  const trimmed = String(raw ?? '').trim();
  if (trimmed.length < MIN_USERNAME_LEN || trimmed.length > MAX_USERNAME_LEN) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Policy for choosing a password (signup and change).
 * Login must use {@link validatePresentedPassword} so existing accounts keep working.
 */
export function validateNewPassword(raw: string, username?: string): string | null {
  if (typeof raw !== 'string') return 'Password required';
  if (!raw.trim()) return 'Password cannot be empty or whitespace-only';
  if (raw.length < MIN_PASSWORD_LEN) {
    return `Password must be at least ${MIN_PASSWORD_LEN} characters`;
  }
  if (raw.length > MAX_PASSWORD_LEN) {
    return `Password must be at most ${MAX_PASSWORD_LEN} characters`;
  }
  if (/^(.)\1+$/.test(raw)) return 'Password is too easy to guess';
  if (username && raw.trim().toLowerCase() === username.trim().toLowerCase()) {
    return 'Password cannot match your username';
  }
  if (isCommonPassword(raw)) {
    return 'Password is too common or has appeared in a breach — choose a different one';
  }
  return null;
}

/**
 * Login only: reject empty or enormous values. Do not apply the new minimum
 * or the denylist — that would lock out accounts created under the old rule.
 */
export function validatePresentedPassword(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length === 0) return 'Password required';
  if (raw.length > MAX_PASSWORD_LEN) {
    return `Password must be at most ${MAX_PASSWORD_LEN} characters`;
  }
  return null;
}

/** Alias for the new-password policy (not used on login). */
export function validatePassword(raw: string): string | null {
  return validateNewPassword(raw);
}
