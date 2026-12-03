/**
 * Season clan cosmetics — exclusive Clanforged crest / parchment banner
 * for clans that finish a season in the top 3 (cosmetic only).
 */
import type { ClanLeaderboardEntry } from './clan';

export const CLANFORGED_BANNER_ID = 'clanforged' as const;
export type ClanBannerId = typeof CLANFORGED_BANNER_ID;

export const CLANFORGED_BANNER_LABEL = 'Clanforged Crest';
export const CLANFORGED_BANNER_BLURB =
  'Season top-3 exclusive parchment crest — cosmetic only.';

/** Rank cutoff for the season Clanforged banner. */
export const CLANFORGED_TOP_RANK = 3;

export interface ClanCosmeticState {
  /** Permanent banners earned by this save (survive season reset). */
  ownedBanners: ClanBannerId[];
  /** Clan invite codes that earned Clanforged (player or living AI). */
  clanforgedCodes: string[];
}

export function defaultClanCosmetics(): ClanCosmeticState {
  return { ownedBanners: [], clanforgedCodes: [] };
}

export function sanitizeClanCosmetics(raw: unknown): ClanCosmeticState {
  const fresh = defaultClanCosmetics();
  if (!raw || typeof raw !== 'object') return fresh;
  const o = raw as Partial<ClanCosmeticState>;
  const owned = Array.isArray(o.ownedBanners)
    ? o.ownedBanners.filter((id): id is ClanBannerId => id === CLANFORGED_BANNER_ID)
    : [];
  const codes = Array.isArray(o.clanforgedCodes)
    ? [
        ...new Set(
          o.clanforgedCodes
            .filter((c): c is string => typeof c === 'string' && !!c.trim())
            .map((c) => c.trim().toUpperCase()),
        ),
      ]
    : [];
  return { ownedBanners: owned, clanforgedCodes: codes };
}

/** Relative path under `assets/` for {@link asset}. */
export function clanBannerAssetPath(hasClanforged: boolean): string {
  return hasClanforged ? 'ui/clanforged-banner.webp' : 'ui/clan-hall.webp';
}

/**
 * Show Clanforged when permanently owned by this code/save, or when the clan
 * currently sits in season top 3 (elite preview during the season).
 */
export function clanShowsClanforged(opts: {
  code?: string | null;
  rank?: number | null;
  cosmetics: ClanCosmeticState;
  /** Player save owns the banner regardless of current clan code. */
  playerOwns?: boolean;
  isPlayer?: boolean;
}): boolean {
  const code = (opts.code ?? '').trim().toUpperCase();
  if (opts.isPlayer && (opts.playerOwns || opts.cosmetics.ownedBanners.includes(CLANFORGED_BANNER_ID))) {
    return true;
  }
  if (code && opts.cosmetics.clanforgedCodes.includes(code)) return true;
  const rank = opts.rank ?? 0;
  return rank >= 1 && rank <= CLANFORGED_TOP_RANK;
}

/**
 * Grant Clanforged to every top-3 board entry. Player save also gets
 * `ownedBanners` when their clan finishes in the cut.
 */
export function grantTop3Clanforged(
  board: ClanLeaderboardEntry[],
  cosmetics: ClanCosmeticState,
): { cosmetics: ClanCosmeticState; grantedNames: string[] } {
  const next = sanitizeClanCosmetics(cosmetics);
  const codes = new Set(next.clanforgedCodes);
  const grantedNames: string[] = [];
  let playerOwned = next.ownedBanners.includes(CLANFORGED_BANNER_ID);

  for (const row of board) {
    if (row.rank < 1 || row.rank > CLANFORGED_TOP_RANK) continue;
    const code = (row.code ?? '').trim().toUpperCase();
    if (code && !codes.has(code)) {
      codes.add(code);
      grantedNames.push(row.name);
    } else if (!code) {
      grantedNames.push(row.name);
    }
    if (row.isPlayer) playerOwned = true;
  }

  const ownedBanners: ClanBannerId[] = playerOwned
    ? [CLANFORGED_BANNER_ID]
    : next.ownedBanners.filter((id) => id === CLANFORGED_BANNER_ID);

  return {
    cosmetics: {
      ownedBanners,
      clanforgedCodes: [...codes],
    },
    grantedNames: [...new Set(grantedNames)],
  };
}
