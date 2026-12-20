/**
 * Client → POST /api/daggah-raid-duel (live 1v1 + shop Clan chest).
 */
import type { Item } from '../data/types';
import { authHeaders, readAuthSession, type Storage as AuthStorage } from './authSession';
import { csrfHeaders } from './csrf';
import type { Storage } from './state';
import {
  RAID_DUEL_QUEUE_TIMEOUT_S,
  RAID_DUEL_SHOP_CHEST_DAY_CAP,
  RAID_DUEL_SHOP_CHEST_PRICE,
} from './raidDuel';

export const RAID_DUEL_API_PATH = '/api/daggah-raid-duel';

/** Player-facing opponent label. Never echo a match id, user id, or blank name. */
export function raidDuelOpponentLabel(
  name: string | null | undefined,
  forbidden: Array<string | null | undefined> = [],
): string {
  const raw = (name ?? '').trim();
  if (!raw) return 'your opponent';
  if (forbidden.some((id) => !!id && raw === id)) return 'your opponent';
  if (/^rdm_[a-z0-9]+$/i.test(raw)) return 'your opponent';
  if (/^user:/i.test(raw)) return 'your opponent';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
    return 'your opponent';
  }
  return raw;
}

export { RAID_DUEL_SHOP_CHEST_PRICE, RAID_DUEL_SHOP_CHEST_DAY_CAP, RAID_DUEL_QUEUE_TIMEOUT_S };

export type RaidDuelMatchView = {
  matchId: string;
  seed: number;
  status: string;
  bandLabel: string;
  youAreA: boolean;
  opponent: { userId: string; name: string; cp: number; clanCode: string };
  yourEscrow: number;
  opponentEscrow: number;
  sameClan: boolean;
  accepted: { you: boolean; opponent: boolean };
  winnerUserId: string | null;
  yourScore: number | null;
  opponentScore: number | null;
  systemGold: number;
  burnGold: number;
  payoutMul: number;
  forfeitUserId: string | null;
  result: unknown;
  kitOpponent: string;
  kitYou: string;
};

export type RaidDuelResult =
  | { ok: true; status: string; match?: RaidDuelMatchView; [k: string]: unknown }
  | { ok: false; error: string; status: number; hint?: string; fallback?: boolean };

function asAuthStorage(storage?: Storage): AuthStorage | undefined {
  return storage as AuthStorage | undefined;
}

export function canUseRaidDuel(storage?: Storage): boolean {
  return !!readAuthSession(asAuthStorage(storage));
}

function headers(storage?: Storage): HeadersInit {
  return {
    accept: 'application/json',
    'content-type': 'application/json',
    ...csrfHeaders(),
    ...authHeaders(asAuthStorage(storage)),
  };
}

async function post(
  storage: Storage | undefined,
  body: Record<string, unknown>,
): Promise<RaidDuelResult> {
  try {
    const res = await fetch(RAID_DUEL_API_PATH, {
      method: 'POST',
      headers: headers(storage),
      body: JSON.stringify(body),
      credentials: 'same-origin',
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        error: typeof data.error === 'string' ? data.error : 'request_failed',
        status: res.status,
        hint: typeof data.hint === 'string' ? data.hint : undefined,
        fallback: res.status === 503 || res.status === 0,
      };
    }
    return { ok: true, status: String(data.status ?? 'ok'), ...data };
  } catch {
    return { ok: false, error: 'network', status: 0, fallback: true };
  }
}

export async function raidDuelEnqueue(storage?: Storage): Promise<RaidDuelResult> {
  return post(storage, { action: 'enqueue' });
}

export async function raidDuelPoll(storage?: Storage): Promise<RaidDuelResult> {
  return post(storage, { action: 'poll' });
}

export async function raidDuelCancel(storage?: Storage): Promise<RaidDuelResult> {
  return post(storage, { action: 'cancel' });
}

export async function raidDuelAccept(
  storage: Storage | undefined,
  matchId: string,
): Promise<RaidDuelResult> {
  return post(storage, { action: 'accept', matchId });
}

export async function raidDuelReportPhase(
  storage: Storage | undefined,
  matchId: string,
  phase: 'race' | 'raid' | 'forfeit',
): Promise<RaidDuelResult> {
  return post(storage, { action: 'report-phase', matchId, phase });
}

export async function raidDuelForfeit(
  storage: Storage | undefined,
  matchId: string,
): Promise<RaidDuelResult> {
  return post(storage, { action: 'forfeit', matchId });
}

export async function raidDuelStatus(
  storage?: Storage,
  matchId?: string,
): Promise<RaidDuelResult> {
  return post(storage, matchId ? { action: 'status', matchId } : { action: 'status' });
}

export type ShopClanChestBuy =
  | {
      ok: true;
      item: Item;
      capeDropped: boolean;
      gold: number;
      raidGoldSeq: number;
      shopClanChestsToday: number;
      clanCapePity: number;
    }
  | { ok: false; error: string; hint?: string; status: number };

export async function buyShopClanChest(storage?: Storage): Promise<ShopClanChestBuy> {
  const res = await post(storage, { action: 'buy-shop-clan-chest' });
  if (!res.ok) {
    return { ok: false, error: res.error, hint: res.hint, status: res.status };
  }
  const item = res.item as Item | undefined;
  if (!item || typeof item !== 'object') {
    return { ok: false, error: 'bad_item', status: 500 };
  }
  return {
    ok: true,
    item,
    capeDropped: res.capeDropped === true,
    gold: Math.max(0, Math.floor(Number(res.gold) || 0)),
    raidGoldSeq: Math.max(0, Math.floor(Number(res.raidGoldSeq) || 0)),
    shopClanChestsToday: Math.max(0, Math.floor(Number(res.shopClanChestsToday) || 0)),
    clanCapePity: Math.max(0, Math.floor(Number(res.clanCapePity) || 0)),
  };
}
