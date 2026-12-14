/**
 * CSRF defense for state-changing API routes.
 *
 * Auth is header-based (session / guest secret / Cursor identity), not cookies.
 * Defense in depth still matters: Origin + Sec-Fetch-Site checks, plus a custom
 * header that simple cross-site form posts cannot set. SameSite cookie helpers
 * are here for any future Set-Cookie — never Lax/None without an explicit reason.
 */

export const CSRF_HEADER = 'x-daggah-csrf';
export const CSRF_HEADER_VALUE = '1';

/** Production app host (public Cursor publish). */
export const APP_HOST = 'daggah.apps.grok.bot';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const ALLOWED_FETCH_SITES = new Set(['same-origin', 'same-site', 'none']);

export type CsrfFailure = {
  error: 'csrf';
  reason: 'missing_header' | 'cross_site' | 'bad_origin';
  hint: string;
};

const NO_STORE = { 'cache-control': 'private, no-store' } as const;

function csrfResponse(reason: CsrfFailure['reason']): Response {
  const hints: Record<CsrfFailure['reason'], string> = {
    missing_header: 'State-changing requests need the x-daggah-csrf header.',
    cross_site: 'Cross-site requests are not allowed.',
    bad_origin: 'Request Origin is not allowed for this API.',
  };
  const body: CsrfFailure = { error: 'csrf', reason, hint: hints[reason] };
  return Response.json(body, { status: 403, headers: NO_STORE });
}

/** Hostnames allowed in addition to the request's own host. */
export function allowedAppHosts(): Set<string> {
  const hosts = new Set<string>([APP_HOST, 'localhost', '127.0.0.1']);
  const extra = typeof process !== 'undefined' ? process.env.DAGGAH_ALLOWED_ORIGINS : undefined;
  if (extra) {
    for (const part of extra.split(',')) {
      const raw = part.trim();
      if (!raw) continue;
      try {
        const host = raw.includes('://') ? new URL(raw).host : raw;
        if (host) hosts.add(host.toLowerCase());
      } catch {
        /* ignore malformed */
      }
    }
  }
  return hosts;
}

export function originHost(origin: string): string | null {
  try {
    return new URL(origin).host.toLowerCase();
  } catch {
    return null;
  }
}

export function requestHost(request: Request): string | null {
  try {
    return new URL(request.url).host.toLowerCase();
  } catch {
    return null;
  }
}

export function isAllowedOrigin(origin: string, request: Request): boolean {
  const host = originHost(origin);
  if (!host) return false;
  const reqHost = requestHost(request);
  if (reqHost && host === reqHost) return true;
  return allowedAppHosts().has(host);
}

/**
 * Attributes for any Set-Cookie this API may emit later.
 * Auth today uses headers; keep cookies SameSite=Strict + Secure + HttpOnly.
 */
export function sameSiteCookieAttributes(opts?: {
  maxAgeSec?: number;
  path?: string;
  name: string;
  value: string;
}): string {
  const path = opts?.path ?? '/';
  const parts = [
    `${opts!.name}=${opts!.value}`,
    `Path=${path}`,
    'HttpOnly',
    'Secure',
    'SameSite=Strict',
  ];
  if (opts?.maxAgeSec != null && Number.isFinite(opts.maxAgeSec)) {
    parts.push(`Max-Age=${Math.max(0, Math.floor(opts.maxAgeSec))}`);
  }
  return parts.join('; ');
}

/** Headers the browser client must send on POST/PUT/PATCH/DELETE. */
export function csrfRequestHeaders(): Record<string, string> {
  return { [CSRF_HEADER]: CSRF_HEADER_VALUE };
}

/**
 * Reject cross-site state changes. Returns a 403 Response, or null when OK.
 * Safe methods (GET/HEAD/OPTIONS) always pass.
 */
export function assertCsrf(request: Request): Response | null {
  const method = request.method.toUpperCase();
  if (SAFE_METHODS.has(method)) return null;

  const header = request.headers.get(CSRF_HEADER);
  if (header !== CSRF_HEADER_VALUE) return csrfResponse('missing_header');

  const site = (request.headers.get('sec-fetch-site') ?? '').toLowerCase();
  if (site === 'cross-site') return csrfResponse('cross_site');
  if (site && !ALLOWED_FETCH_SITES.has(site)) return csrfResponse('cross_site');

  const origin = request.headers.get('origin');
  if (origin) {
    if (!isAllowedOrigin(origin, request)) return csrfResponse('bad_origin');
  }

  return null;
}
