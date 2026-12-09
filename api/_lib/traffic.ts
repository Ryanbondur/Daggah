// IP + global fixed-window gates. Call these before auth or save reads so one
// client cannot fan out across many accounts and spend each account's budget.
import { clientIp } from './auth';
import { hitRateLimit, type RateResult } from './rateLimit';

export const TEN_MINUTES_MS = 10 * 60 * 1000;
export const ONE_HOUR_MS = 60 * 60 * 1000;

/** Env override for tests and operators. Out-of-range values fall back. */
export function envLimit(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(10_000_000, Math.max(1, Math.floor(n)));
}

/**
 * Count one hit against this IP and against a shared global key.
 * The global key is only touched after the IP still has budget, so a single
 * abusive address cannot burn the global window by itself past its own cap.
 */
export async function guardIpAndGlobal(
  request: Request,
  scope: string,
  ipLimit: number,
  globalLimit: number,
  windowMs: number,
): Promise<RateResult> {
  const ipHit = await hitRateLimit(`${scope}:ip:${clientIp(request)}`, ipLimit, windowMs);
  if (!ipHit.ok) return ipHit;
  return hitRateLimit(`${scope}:global`, globalLimit, windowMs);
}
