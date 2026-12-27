import { getDungeon } from '../data/acts';
import {
  RARITIES,
  SETS,
  SET_SLOTS,
  SLOT_LABEL,
  computeHero,
  formatStat,
  lootCompareHighlight,
  rarityBelow,
  salvageValue,
  sellValue,
  setCounts,
} from '../data/gear';
import type { CapeId, HeroClass, Item, RarityId, SetId, StatKey } from '../data/types';
import { HERO_CLASSES, STAT_HINT, STAT_LABEL } from '../data/types';
import { bestSetPieceCount } from './gearCombatReadout';
import {
  missingSlotsForSet,
  type CraftCategory,
} from '../game/craft';
import { CAPES } from '../data/capes';
import { CLASS_BLURB, availableSpeeds, xpToNext } from '../data/xp';
import {
  CLAN_CREATE_COST,
  CLAN_MAX_SIZE,
  SEASON_WIN_DAY_CAP,
  TOKEN_DAY_CAP,
  countHumanMembers,
  dayKey,
} from '../game/clan';
import type { ClanMember } from '../game/clan';
import {
  changePassword,
  loginAccount,
  logoutAccount,
  markGuestPlay,
  readAuthSession,
  registerAccount,
  shouldShowLoginGate,
} from '../game/authSession';
import { MIN_PASSWORD_LEN, normalizeUsername, validateNewPassword } from '../lib/authValidation';
import {
  applyCloudSave,
  ensureGuestLink,
  getCloudLinkStatus,
  linkAccountCode,
  pushCloudSave,
  syncCloudSave,
  unlinkAccountCode,
} from '../game/cloudSave';
import {
  BRACKET_TOKEN_LOSS,
  BRACKET_TOKEN_WIN,
  CLAN_BRACKET_LABEL,
  MATCH_CP_BANDS,
  QUEUE_BAND_METER_S,
  bracketRangeLabel,
  matchBandTitle,
  matchCpBandForQueue,
  queueBandMeterProgress,
  teamCpSum,
} from '../game/clanBrackets';
import { canApproveJoins, canKickAi, canPromoteDemote } from '../game/clan';
import { pickDungeonChestPrize, shouldShowDungeonChest } from '../game/dungeonChest';
import { CLAN_VENDOR, type RunResult } from '../game/game';
import type { FightSummary } from '../game/fightSummary';
import { defaultGearPresetName } from '../game/gearPresets';
import { scheduleClanChestAutoroll, type ClanChestAutorollHandle } from './clanChestAutoroll';
import {
  clanChestReelHtml,
  dungeonChestReelHtml,
  mountDungeonChestReel,
  prefersReducedMotion,
} from './dungeonChestReel';
import type { LiveMatchPayload } from '../game/matchmakingClient';
import { buildOpponentRoster, type PvpDpsEntry, type PvpResult } from '../game/pvp';
import {
  BAG_CAP,
  CRYSTAL_KEY_DAY_CAP,
  DUNGEON_CRYSTAL_COST_PER_KEY,
  KEY_CAP,
  dungeonCrystalCost,
  dungeonKeyCost,
  formatDungeonKeyCost,
} from '../game/state';
import { CLASS_PLAYSTYLES, PLAYSTYLES } from '../data/skills';
import type { UIContext } from './context';
import { fmt } from './context';
import { CHECK_SVG, cardHtml, slotHtml } from './items';
import { asset, heroSprite, itemIcon, navIcon } from './assets';
import { HERO_SPRITE_SIZE } from './portrait';
import {
  battleResultImageUrls,
  cssImageUrl,
  portraitFallbackStyle,
  portraitImg,
  preloadImages,
  safeImg,
} from './safeImage';
import { CLASS_ARMOR_TYPE } from '../data/armor';
import { CLASS_WEAPON_TYPE } from '../data/weapons';
import { escapeHtml } from './escape';
import { raidDuelOpponentLabel } from '../game/raidDuelClient';
import { ICON } from './svg';
import { copyTextToClipboard } from './clipboard';
import {
  DAILY_REROLL_LIMIT,
  QUESTS,
  type QuestDef,
} from '../data/quests';
import { SEASON_MILESTONES } from '../data/season';
import { hallOfFameHtml, seasonTitleLabel } from './seasonCeremonyModal';
import { WHATS_NEW } from '../data/whatsNew';
import { playstyleCommitted } from '../data/skills';
import {
  SET_BONUS_TARGET,
  buildSetProgressSnapshot,
  pityBandLabel,
  type PityBand,
  type SetPieceProgress,
} from '../game/setProgress';
import { friendlyApiError, isRateLimitFailure } from '../util/apiErrors';
import { gearHubTabRow, isGearHubTab, type GearHubTab } from './gearHub';

/** Full character sheet order: core then secondary (MMO / LoL familiar). */
const STAT_ORDER: StatKey[] = [
  'atk',
  'def',
  'hp',
  'energyRegen',
  'critRate',
  'critDmg',
  'haste',
  'skillPower',
];

const HERO_POWER_HINT = 'Combat Power summary from your Attack, Defense, Health, and secondary stats.';
const HERO_SET_HINT = 'Highest set pieces equipped. Bonuses unlock at 2, 4, and 6.';
const HERO_CDR_HINT = 'Cooldown Reduction shortens skill cooldowns.';

function heroStatRow(label: string, value: string, tip: string): string {
  return `<button type="button" class="row hero-stat-row" data-action="stat-tip" data-tip="${escapeHtml(tip)}" aria-label="${escapeHtml(label)}: ${escapeHtml(value)}. ${escapeHtml(tip)}"><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b></button>`;
}

function friendlyAuthError(code: string): string {
  switch (code) {
    case 'username_taken':
    case 'registration_failed':
      return "Couldn't create that account. Try another username.";
    case 'registration_closed':
      return 'New accounts are paused. Play as guest.';
    case 'invalid_credentials':
      return 'Wrong username or password';
    case 'invalid_username':
      return 'Username: 3–24 letters, digits, _ or - (no spaces)';
    case 'weak_password':
      return `Password must be at least ${MIN_PASSWORD_LEN} characters and not a common password`;
    case 'rate_limited':
      return 'Too many tries. Wait a minute.';
    case 'unreachable':
      return 'Server unreachable. Progress stays on this device.';
    case 'database_unavailable':
    case 'schema_missing':
      return 'Cloud login is down. Play as guest.';
    case 'server_error':
    case 'internal':
    case 'http_500':
    case 'http 500':
      return 'Server error. Try again, or play as guest.';
    default:
      // Hints are already human sentences; codes become spaced words.
      if (code.includes(' ') || code.includes('—')) return code;
      return code.replace(/_/g, ' ');
  }
}

async function afterAuthSync(ctx: UIContext): Promise<void> {
  const g = ctx.game;
  g.persist();
  g.toast('Syncing cloud save…', 'info');
  const { save, result } = await syncCloudSave(g.storage, g.save, Date.now(), { askOnConflict: true });
  if (result.status === 'conflict') {
    const cloudNewer = (result.cloud.savedAt ?? 0) >= (result.local.savedAt ?? 0);
    const takeCloud = window.confirm(
      cloudNewer
        ? 'Cloud save is newer. Use cloud progress? (Cancel keeps this device and uploads it.)'
        : 'This device is newer than cloud. Keep this device and upload? (Cancel downloads cloud.)',
    );
    const wantCloud = cloudNewer ? takeCloud : !takeCloud;
    if (wantCloud) {
      g.save = applyCloudSave(g.storage, result.cloud);
      g.emit({ t: 'change' });
      g.toast('Restored from cloud', 'good');
    } else {
      await pushCloudSave(result.local, g.storage, { force: true });
      g.toast('Uploaded this device to cloud', 'good');
    }
  } else if (result.status === 'pulled') {
    g.save = save;
    g.emit({ t: 'change' });
    g.toast('Restored from cloud', 'good');
  } else if (result.status === 'pushed') {
    g.toast('Progress linked to your account', 'good');
  } else if (result.status === 'skipped') {
    g.toast(`Cloud sync: ${result.reason}`, 'info');
  }
}

/**
 * Portrait parchment login/register gate over Camp.
 * Guest skip stays local-only until they register or link an account code.
 */
export function showLogin(ctx: UIContext, opts: { allowGuest?: boolean } = {}): void {
  const allowGuest = opts.allowGuest !== false;
  const g = ctx.game;
  let mode: 'login' | 'register' = 'login';

  const el = ctx.openModal(
    `<div class="sheet login-sheet" role="dialog" aria-labelledby="login-title">
      <div class="login-stone-bar" aria-hidden="true"></div>
      <h2 id="login-title">Daggah</h2>
      <div class="body">
        <div class="login-tabs" role="tablist">
          <button type="button" class="chip on" data-action="mode-login" role="tab" aria-selected="true">Log in</button>
          <button type="button" class="chip" data-action="mode-register" role="tab" aria-selected="false">Register</button>
        </div>
        <label class="tagline" for="login-username">Username</label>
        <input id="login-username" class="login-input" type="text" autocomplete="username" maxlength="24" spellcheck="false" placeholder="hero_name (no spaces)" />
        <label class="tagline" for="login-password">Password</label>
        <input id="login-password" class="login-input" type="password" autocomplete="current-password" maxlength="128" placeholder="••••••••••" />
        <p class="tagline login-hint" id="login-hint">Username: letters, digits, _ or -. Use the password you signed up with.</p>
        <p class="login-error" id="login-error" hidden></p>
      </div>
      <div class="btns login-btns">
        <button type="button" class="btn gold" data-action="submit" id="login-submit">Log in</button>
        ${
          allowGuest
            ? `<button type="button" class="btn stone" data-action="guest">Continue as guest</button>`
            : `<button type="button" class="btn stone" data-action="close">Close</button>`
        }
      </div>
    </div>`,
    {
      className: 'login-dim',
      // Block dim-tap dismiss on the boot gate so guests must choose explicitly.
      onDismiss: allowGuest ? undefined : () => ctx.closeModal(),
    },
  );

  const errEl = () => el.querySelector('#login-error') as HTMLElement | null;
  const hintEl = () => el.querySelector('#login-hint') as HTMLElement | null;
  const submitBtn = () => el.querySelector('#login-submit') as HTMLButtonElement | null;
  const userInput = () => el.querySelector('#login-username') as HTMLInputElement | null;
  const passInput = () => el.querySelector('#login-password') as HTMLInputElement | null;

  const setError = (msg: string | null) => {
    const node = errEl();
    if (!node) return;
    if (!msg) {
      node.hidden = true;
      node.textContent = '';
      return;
    }
    node.hidden = false;
    node.textContent = msg;
  };

  const refreshMode = () => {
    el.querySelectorAll('.login-tabs .chip').forEach((chip) => {
      const btn = chip as HTMLElement;
      const on =
        (btn.dataset.action === 'mode-login' && mode === 'login') ||
        (btn.dataset.action === 'mode-register' && mode === 'register');
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const submit = submitBtn();
    if (submit) submit.textContent = mode === 'login' ? 'Log in' : 'Create account';
    const pass = passInput();
    if (pass) pass.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    const hint = hintEl();
    if (hint) {
      hint.textContent =
        mode === 'register'
          ? `Username: 3–24 letters/digits/_/- (no spaces). Password: ${MIN_PASSWORD_LEN}+ characters, not a common password.`
          : 'Username: letters, digits, _ or -. Use the password you signed up with.';
    }
    setError(null);
  };

  const finishGate = () => {
    ctx.closeModal();
    if (!g.save.classPicked) ctx.showClassPick();
  };

  const runAuth = async () => {
    const username = userInput()?.value ?? '';
    const password = passInput()?.value ?? '';
    setError(null);
    // Validate locally so bad usernames (e.g. spaces) never hit the API as a confusing 500.
    if (!normalizeUsername(username)) {
      setError(friendlyAuthError('invalid_username'));
      return;
    }
    if (mode === 'register') {
      const pwErr = validateNewPassword(password, normalizeUsername(username) ?? undefined);
      if (pwErr) {
        setError(pwErr);
        return;
      }
    } else if (!password) {
      setError('Password required');
      return;
    }
    const submit = submitBtn();
    if (submit) submit.disabled = true;
    const result =
      mode === 'register'
        ? await registerAccount(g.storage, username, password)
        : await loginAccount(g.storage, username, password);
    if (submit) submit.disabled = false;
    if (!result.ok) {
      setError(friendlyAuthError(result.error));
      return;
    }
    g.toast(`Signed in as ${result.session.username}`, 'good');
    ctx.closeModal();
    await afterAuthSync(ctx);
    if (!g.save.classPicked) ctx.showClassPick();
  };

  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    switch (t.dataset.action) {
      case 'mode-login':
        mode = 'login';
        refreshMode();
        break;
      case 'mode-register':
        mode = 'register';
        refreshMode();
        break;
      case 'submit':
        void runAuth();
        break;
      case 'guest':
        markGuestPlay(g.storage);
        g.toast('Guest. Saves stay on this device.', 'info');
        finishGate();
        break;
      case 'close':
        ctx.closeModal();
        break;
      default:
        break;
    }
  });

  el.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    const target = ev.target as HTMLElement;
    if (target.tagName === 'INPUT') {
      ev.preventDefault();
      void runAuth();
    }
  });

  queueMicrotask(() => userInput()?.focus());
}

/** Show the boot login gate when appropriate; returns true if shown. */
export function maybeShowLoginGate(ctx: UIContext): boolean {
  if (!shouldShowLoginGate(ctx.game.storage)) return false;
  showLogin(ctx, { allowGuest: true });
  return true;
}

export function showClassPick(ctx: UIContext): void {
  void preloadImages(HERO_CLASSES.map((c) => heroSprite(c)));
  const cards = HERO_CLASSES.map((c: HeroClass) => {
    const styles = CLASS_PLAYSTYLES[c].join(' / ');
    return `<button class="class-card" data-action="pick-class" data-id="${c}">
      ${safeImg(heroSprite(c), { heroClass: c, width: HERO_SPRITE_SIZE[c].w, height: HERO_SPRITE_SIZE[c].h, fetchPriority: 'high' })}
      <b>${c}</b>
      <span>${CLASS_BLURB[c]}</span>
      <small>${styles}</small>
    </button>`;
  }).join('');
  const el = ctx.openModal(
    `<div class="sheet class-pick">
      <h2>Choose Your Class</h2>
      <p>Locked until character reset.</p>
      <div class="class-grid">${cards}</div>
    </div>`,
    { className: 'class-pick-dim' },
  );
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action="pick-class"]') as HTMLElement | null;
    if (!t) return;
    const id = t.dataset.id as HeroClass;
    if (ctx.game.pickClass(id)) {
      ctx.skillStyle = CLASS_PLAYSTYLES[id][0];
      ctx.closeModal();
      ctx.render();
    }
  });
}

export function salvageRewardLabel(item: Item): string {
  const v = salvageValue(item);
  // One chip so dust / crystal yields never stack-overlap in a narrow Salvage button.
  if (v.crystals > 0) {
    return `<span class="chip">+${v.dust} dust · +${v.crystals}✦</span>`;
  }
  return `<span class="chip">+${v.dust} dust</span>`;
}

export function cmpBtnLabel(title: string, sub: string): string {
  return `<span class="bt">${title}</span><span class="bs">${sub}</span>`;
}

export function showCompare(ctx: UIContext, itemId: string, source: 'pending' | 'bag'): void {
  const g = ctx.game;
  const list = source === 'pending' ? g.save.pending : g.save.bag;
  const item = list.find((i) => i.id === itemId);
  if (!item) return;
  const info = g.compareFor(item);
  let auto = g.save.settings.autoSalvageReplaced;
  const total = source === 'pending' ? g.save.pending.length : 0;
  const isUpgrade = info.cpDelta > 0 && info.levelOk;
  const emptySlot = !info.current;
  const replacePrimary = (isUpgrade || emptySlot) && info.levelOk;

  const left = cardHtml(info.current, {
    gear: g.save.gear,
    label: 'Current Gear',
    assumeEquipped: true,
    loadout: g.save.loadout,
  });
  const replaceLabel = !info.levelOk
    ? cmpBtnLabel(`Need Lv.${item.gearLevel}`, 'Locked')
    : emptySlot
      ? cmpBtnLabel('Equip', 'Empty slot')
      : isUpgrade
        ? cmpBtnLabel('Replace', 'Upgrade')
        : cmpBtnLabel('Replace', 'anyway');
  // Upgrade → Replace is one-tap primary (gold). Downgrade → Salvage is primary.
  const replaceCls = `btn ${replacePrimary ? 'gold' : 'stone'} ${info.levelOk ? '' : 'disabled'}`;
  const salvageCls = `btn ${replacePrimary ? 'tan' : 'gold'}`;
  const rightFooter = `
    <button type="button" class="autochk ${auto ? 'on' : ''}" data-action="auto-toggle" title="Salvage the piece you replace" aria-pressed="${auto ? 'true' : 'false'}">
      <span class="box" aria-hidden="true">${CHECK_SVG}</span><span>Auto-salvage old piece</span>
    </button>
    <div class="cmp-btns">
      <button type="button" class="${salvageCls}" data-action="cmp-salvage">${cmpBtnLabel('Salvage', salvageRewardLabel(item))}</button>
      <button type="button" class="${replaceCls}" data-action="cmp-replace">${replaceLabel}</button>
    </div>
    <div class="cmp-btns cmp-secondary">
      <button type="button" class="btn stone cmp-keep" data-action="cmp-keep">${source === 'pending' ? 'Keep in bag' : 'Back to bag'}</button>
    </div>`;
  const right = cardHtml(item, {
    gear: g.save.gear,
    cp: info.cpDelta,
    other: info.current,
    reqLevel: item.gearLevel,
    heroLevel: g.save.level,
    footer: rightFooter,
    loadout: g.save.loadout,
  });
  const counter =
    source === 'pending'
      ? `Pickup 1/${total}  ·  Keep = bag, no confirm`
      : 'Compare · one tap to decide';

  const returnToBag = (): void => {
    if (source === 'bag') showBag(ctx);
  };

  const el = ctx.openModal(
    `<div class="cmp-wrap"><div class="cmp">${left}${right}</div><div class="cmp-counter">${counter}</div></div>`,
    {
      onDismiss: () => {
        if (source === 'pending') g.keepInBag(item);
        ctx.closeModal();
        returnToBag();
      },
    },
  );
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    const action = t.dataset.action;
    if (action === 'auto-toggle') {
      auto = !auto;
      t.classList.toggle('on', auto);
      t.setAttribute('aria-pressed', auto ? 'true' : 'false');
      g.setAutoSalvageReplaced(auto);
    } else if (action === 'cmp-salvage') {
      g.salvage(item);
      ctx.closeModal();
      returnToBag();
    } else if (action === 'cmp-replace') {
      if (g.equip(item, auto)) {
        ctx.flashSlot(item.slot);
        ctx.closeModal();
        returnToBag();
      }
    } else if (action === 'cmp-keep') {
      if (source === 'pending') g.keepInBag(item);
      ctx.closeModal();
      returnToBag();
    }
  });
}

export function showItemInfo(ctx: UIContext, slot: string): void {
  const g = ctx.game;
  const item = g.save.gear[slot as keyof typeof g.save.gear];
  if (!item) return;
  ctx.openModal(
    `<div class="cmp" style="justify-content:center"><div style="flex:0 1 58cqw">${cardHtml(item, {
      gear: g.save.gear,
      label: 'Equipped',
      assumeEquipped: true,
      loadout: g.save.loadout,
    })}</div></div>`,
    { onDismiss: () => ctx.closeModal() },
  );
}

const BAG_BULK_CEILINGS: RarityId[] = ['rare', 'epic', 'legendary'];
let bagBulkCeiling: RarityId = 'rare';
let bagToolsOpen = false;

function bagBelowTotals(bag: Item[], ceiling: RarityId): { count: number; dust: number; crystals: number; gold: number } {
  let dust = 0;
  let crystals = 0;
  let gold = 0;
  let count = 0;
  for (const it of bag) {
    if (!rarityBelow(it, ceiling)) continue;
    count += 1;
    const v = salvageValue(it);
    dust += v.dust;
    crystals += v.crystals;
    gold += sellValue(it);
  }
  return { count, dust, crystals, gold };
}

export function showBag(ctx: UIContext): void {
  const g = ctx.game;
  const bag = g.save.bag;
  const cells: string[] = [];
  for (const it of bag) {
    const hi = lootCompareHighlight(g.save.level, g.save.gear, it, g.save.heroClass, g.save.loadout);
    cells.push(slotHtml(it, { action: 'bag-item', bisBadge: hi.badge }));
  }
  for (let i = bag.length; i < BAG_CAP; i++) cells.push('<div class="bag-empty"></div>');
  const ceil = bagBulkCeiling;
  const ceilChips = BAG_BULK_CEILINGS.map(
    (r) =>
      `<button class="chip ${ceil === r ? 'on' : ''}" data-action="bag-ceil" data-r="${r}">Below ${RARITIES[r].label}</button>`,
  ).join('');
  const below = bagBelowTotals(bag, ceil);
  const junk = bag.filter((it) => !g.isUpgrade(it));
  let junkDust = 0;
  let junkCrystals = 0;
  for (const it of junk) {
    const v = salvageValue(it);
    junkDust += v.dust;
    junkCrystals += v.crystals;
  }
  const salvagePreview =
    below.count > 0
      ? `Salvage ${below.count}: +${below.dust} dust${below.crystals ? `, +${below.crystals}✦` : ''}`
      : 'Nothing below this rarity';
  const sellPreview = below.count > 0 ? `Sell ${below.count}: +${below.gold} gold` : 'Nothing to sell';
  const junkPreview =
    junk.length > 0
      ? `Salvage ${junk.length} non-upgrades: +${junkDust} dust${junkCrystals ? `, +${junkCrystals}✦` : ''}`
      : 'No non-upgrades in bag';
  const toolsBlock = bagToolsOpen
    ? `<div class="bag-tools">
        <div class="chip-row bag-ceil-row">${ceilChips}</div>
        ${below.count > 0 ? `<p class="bag-yield">${escapeHtml(salvagePreview)} · ${escapeHtml(sellPreview)}</p>` : ''}
        <div class="btns">
          <button class="btn stone ${below.count ? '' : 'disabled'}" data-action="bag-salvage-below"${below.count ? '' : ' disabled'}>Salvage all below</button>
          <button class="btn stone ${below.count ? '' : 'disabled'}" data-action="bag-sell-below"${below.count ? '' : ' disabled'}>Sell all below</button>
        </div>
      </div>`
    : '';
  const el = ctx.openModal(
    `<div class="sheet">
      <h2>Bag <small style="font-size:3.2cqw;font-family:var(--font-ui)">${bag.length}/${BAG_CAP}</small></h2>
      <div class="body">
        <div class="bag-grid">${cells.join('')}</div>
      </div>
      ${junk.length > 0 ? `<p class="bag-yield">${escapeHtml(junkPreview)}</p>` : ''}
      <div class="btns bag-quick">
        <button class="btn gold sheet-primary ${junk.length ? '' : 'disabled'}" data-action="bag-salvage-junk"${junk.length ? '' : ' disabled'}>Salvage non-upgrades</button>
      </div>
      <button type="button" class="pick-row bag-tools-toggle" data-action="bag-tools" aria-expanded="${bagToolsOpen}"><span>Clear by rarity</span><b>Below ${RARITIES[ceil].label}</b><span class="pick-go${bagToolsOpen ? ' open' : ''}" aria-hidden="true">${ICON.chevron}</span></button>
      ${toolsBlock}
      <div class="btns"><button class="btn gold" data-action="bag-close">Close</button></div>
    </div>`,
    { onDismiss: () => ctx.closeModal() },
  );
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    if (t.dataset.action === 'bag-item') {
      ctx.closeModal();
      ctx.showCompare(t.dataset.id!, 'bag');
    } else if (t.dataset.action === 'bag-close') {
      ctx.closeModal();
    } else if (t.dataset.action === 'bag-tools') {
      bagToolsOpen = !bagToolsOpen;
      ctx.closeModal();
      showBag(ctx);
    } else if (t.dataset.action === 'bag-ceil') {
      bagBulkCeiling = t.dataset.r as RarityId;
      ctx.closeModal();
      showBag(ctx);
    } else if (t.dataset.action === 'bag-salvage-below') {
      g.salvageBagBelow(bagBulkCeiling);
      ctx.closeModal();
      showBag(ctx);
    } else if (t.dataset.action === 'bag-sell-below') {
      g.sellBagBelow(bagBulkCeiling);
      ctx.closeModal();
      showBag(ctx);
    } else if (t.dataset.action === 'bag-salvage-junk') {
      g.salvageBagNonUpgrades();
      ctx.closeModal();
      showBag(ctx);
    }
  });
}

export function showHero(ctx: UIContext): void {
  const g = ctx.game;
  const t = computeHero(g.save.level, g.save.gear, g.save.heroClass, g.save.loadout);
  const setPieces = bestSetPieceCount(g.save.gear);
  const cdr = Math.round(t.effects.globalCdPct * 10) / 10;
  const cdrValue = Number.isInteger(cdr) ? `${cdr}%` : `${cdr.toFixed(1)}%`;
  const rows = [
    heroStatRow('Combat Power', fmt(t.cp), HERO_POWER_HINT),
    ...STAT_ORDER.map((k) =>
      heroStatRow(STAT_LABEL[k], formatStat(k, Math.round(t.stats[k] * 10) / 10), STAT_HINT[k]),
    ),
    heroStatRow('Cooldown', cdrValue, HERO_CDR_HINT),
    heroStatRow('Set Bonus', `${setPieces}/6`, HERO_SET_HINT),
  ].join('');
  const counts = setCounts(g.save.gear);
  const sets = (Object.keys(SETS) as SetId[])
    .filter((id) => (counts[id] ?? 0) > 0)
    .map((id) => {
      const def = SETS[id];
      const n = counts[id] ?? 0;
      const styleOk = !def.favorsPlaystyle || playstyleCommitted(g.save.loadout, def.favorsPlaystyle);
      const styleName = def.favorsPlaystyle ? PLAYSTYLES[def.favorsPlaystyle].name : '';
      const styleNote = def.favorsPlaystyle
        ? `<div class="row ${styleOk ? 'on' : 'off'}"><span>${styleOk ? 'Playstyle active' : styleName}</span></div>`
        : '';
      return `<h3>${escapeHtml(def.name)} (${n}/6)</h3>${styleNote}${def.bonuses
        .map((b) => `<div class="row ${n >= b.pieces && (b.pieces <= 2 || styleOk) ? 'on' : 'off'}"><span>(${b.pieces}) ${escapeHtml(b.text)}</span></div>`)
        .join('')}`;
    })
    .join('');
  const el = ctx.openModal(
    `<div class="sheet hero-sheet">
      <h2>${g.save.heroClass} - Lv.${g.save.level}</h2>
      <div class="body">
        <h3>Stats</h3>
        <div class="hero-stat-list" role="group" aria-label="Full character stats">${rows}</div>
        ${sets}
        <button type="button" class="chip" data-action="set-tracker" style="margin-top:2cqw">${
          g.simplifiedMenus ? 'Arsenal · sets &amp; fortune' : 'Set progress &amp; fortune'
        }</button>
        <h3>Resources</h3>
        <div class="row"><span>Crystals</span><b>${fmt(g.save.crystals)}</b></div>
        <div class="row"><span>Dust</span><b>${fmt(g.save.dust)}</b></div>
        <div class="row"><span>Gold</span><b>${fmt(g.save.gold)}</b></div>
        <div class="row"><span>Dungeon Keys</span><b>${g.save.keys}/8</b></div>
      </div>
      <div class="btns"><button class="btn gold" data-action="close">Close</button></div>
    </div>`,
    { onDismiss: () => ctx.closeModal() },
  );
  let heroTipTimer = 0;
  const clearHeroTip = (): void => {
    if (heroTipTimer) {
      window.clearTimeout(heroTipTimer);
      heroTipTimer = 0;
    }
    el.querySelectorAll('.hero-stat-tip').forEach((n) => n.remove());
  };
  const showHeroTip = (text: string): void => {
    const tipText = text.trim();
    if (!tipText) return;
    clearHeroTip();
    const tip = document.createElement('div');
    tip.className = 'hero-stat-tip';
    tip.setAttribute('role', 'status');
    tip.textContent = tipText;
    const list = el.querySelector('.hero-stat-list') ?? el.querySelector('.body') ?? el;
    list.prepend(tip);
    heroTipTimer = window.setTimeout(() => {
      tip.remove();
      heroTipTimer = 0;
    }, 2200);
  };
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    if (t.dataset.action === 'stat-tip') {
      showHeroTip(t.dataset.tip ?? '');
      return;
    }
    if (t.dataset.action === 'close') ctx.closeModal();
    else if (t.dataset.action === 'set-tracker') {
      ctx.closeModal();
      if (g.simplifiedMenus) showGearHub(ctx, 'sets');
      else showSetProgress(ctx);
    }
  });
}

function fortuneCardHtml(label: string, band: PityBand, value: number, max: number): string {
  return `<div class="fortune-card band-${band}">
    <span>${escapeHtml(label)}</span>
    <b>${pityBandLabel(band)}</b>
    <small>${value}/${max}</small>
  </div>`;
}

function setProgressRowHtml(p: SetPieceProgress): string {
  const bonusPct = Math.min(100, Math.round((p.equipped / SET_BONUS_TARGET) * 100));
  const bisPct = Math.min(100, Math.round((p.legendarySlots / SET_BONUS_TARGET) * 100));
  const dots = p.slots
    .map((s) => {
      const cls = s.owned ? `on${s.rarity ? ` r-${s.rarity}` : ''}` : '';
      const title = s.owned
        ? `${SLOT_LABEL[s.slot]}${s.rarity ? ` · ${RARITIES[s.rarity].label}` : ''}`
        : `${SLOT_LABEL[s.slot]} · missing`;
      return `<i class="set-dot ${cls}" title="${escapeHtml(title)}"></i>`;
    })
    .join('');
  const feat = p.featured ? ' featured' : '';
  const bis =
    p.featured
      ? `<div class="set-prog-meta"><span>Legendary BiS</span><b>${p.legendarySlots}/${SET_BONUS_TARGET}</b></div>
         <div class="set-prog-bar bis" aria-hidden="true"><span style="width:${bisPct}%"></span></div>`
      : '';
  return `<div class="set-prog-card${feat}">
    <div class="set-prog-head">
      <b>${escapeHtml(p.name)}</b>
      <span>Act ${p.act}</span>
    </div>
    <div class="set-prog-meta"><span>Equipped (bonus)</span><b>${p.equipped}/${SET_BONUS_TARGET}</b></div>
    <div class="set-prog-bar" aria-hidden="true"><span style="width:${bonusPct}%"></span></div>
    <div class="set-prog-meta"><span>Owned slots</span><b>${p.ownedSlots}/${p.slotCap}</b></div>
    ${bis}
    <div class="set-prog-dots" aria-label="Slots">${dots}</div>
  </div>`;
}

/** Set ownership + soft Fortune tracker (hidden mid-fight). Out of combat only. */
export function showSetProgress(ctx: UIContext, opts: { hub?: boolean } = {}): void {
  const g = ctx.game;
  const hub = !!opts.hub && g.simplifiedMenus;
  const apex = getDungeon('nightscar-apex');
  const snap = buildSetProgressSnapshot({
    heroClass: g.save.heroClass,
    actUnlocked: g.craftActUnlocked(),
    gear: g.save.gear,
    bag: g.save.bag,
    nightscarPity: g.save.nightscarPity,
    ascendedPity: g.save.ascendedPity,
    inBattle: g.inBattle,
    apexUnlocked: g.dungeonUnlocked(apex),
    ascendedUnlocked: g.ascendedUnlocked(),
  });

  // Match Adventure: hide stacks until Apex / Ascended unlock (labels empty when locked).
  const showApexFortune = Boolean(snap.pity.apexLabel);
  const showAscendedFortune = Boolean(snap.pity.ascendedLabel);
  let fortuneBody: string;
  if (g.inBattle) {
    fortuneBody = `<p class="tagline">Hidden in combat.</p>`;
  } else if (!showApexFortune && !showAscendedFortune) {
    fortuneBody = `<p class="tagline">Unlocks with Apex and Ascended.</p>`;
  } else {
    const cards = [
      showApexFortune
        ? fortuneCardHtml('Apex', snap.pity.apexBand, snap.pity.apex, snap.pity.max)
        : '',
      showAscendedFortune
        ? fortuneCardHtml('Ascended', snap.pity.ascendedBand, snap.pity.ascended, snap.pity.max)
        : '',
    ].join('');
    const solo = showApexFortune !== showAscendedFortune ? ' solo' : '';
    fortuneBody = `<div class="fortune-grid${solo}">${cards}</div>
      <p class="tagline">Dry clears raise drop odds.</p>`;
  }

  const nightscarHtml = snap.nightscar
    ? setProgressRowHtml(snap.nightscar)
    : `<p class="tagline">Unlocks at Act 10.</p>`;

  const others = snap.sets
    .filter((s) => !s.featured)
    .slice(0, 8)
    .map(setProgressRowHtml)
    .join('');

  const el = ctx.openModal(
    `<div class="sheet set-progress-sheet svc-sheet" aria-labelledby="sheet-title">
      ${sheetHead(hub ? 'Arsenal' : 'Set Progress')}
      ${hub ? gearHubTabRow('sets') : ''}
      <div class="body">
        ${hub ? '<p class="hub-pane-label">Set progress &amp; fortune</p>' : ''}
        <h3>Nightscar Regalia</h3>
        ${nightscarHtml}
        <h3>Fortune</h3>
        ${fortuneBody}
        <h3>Other sets</h3>
        ${others || '<p class="tagline">No other sets yet.</p>'}
      </div>
      <div class="btns">
        ${
          hub
            ? ''
            : '<button class="btn stone" data-action="blacksmith">Blacksmith</button>'
        }
        <button class="btn gold" data-action="close">Close</button>
      </div>
    </div>`,
    { onDismiss: () => ctx.closeModal() },
  );
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    if (t.dataset.action === 'close') ctx.closeModal();
    else if (t.dataset.action === 'gear-hub-tab' && isGearHubTab(t.dataset.tab)) {
      showGearHub(ctx, t.dataset.tab);
    } else if (t.dataset.action === 'blacksmith') {
      ctx.closeModal();
      if (g.simplifiedMenus) showGearHub(ctx, 'craft');
      else showBlacksmith(ctx);
    }
  });
}

export function showSettings(ctx: UIContext): void {
  const g = ctx.game;
  const s = g.save.settings;
  const speeds = availableSpeeds(g.save.level);
  const pvpSpeedLock = g.clanFightSpeedLocked;
  const speedChips = [1, 1.5, 2]
    .map((sp) => {
      const levelOk = speeds.includes(sp);
      const ok = pvpSpeedLock ? sp === 1 : levelOk;
      const selected = pvpSpeedLock ? sp === 1 : s.speed === sp;
      const label = pvpSpeedLock
        ? `${sp}x${sp === 1 ? '' : ' (4v4 lock)'}`
        : `${sp}x${levelOk ? '' : sp === 1.5 ? ' (Lv5)' : ' (Lv10)'}`;
      return `<button class="btn ${selected ? 'gold' : 'stone'} ${ok ? '' : 'disabled'}" data-action="speed" data-v="${sp}" style="font-size:3cqw;padding:1.6cqw .6cqw">${label}</button>`;
    })
    .join('');
  const rarityMax = s.autoSalvageRarityMax;
  const rarityChips = (['off', 'common', 'rare', 'epic'] as const)
    .map((r) => {
      const on = r === 'off' ? rarityMax === null : rarityMax === r;
      const label = r === 'off' ? 'Off' : `≤ ${RARITIES[r].label}`;
      return `<button class="chip ${on ? 'on' : ''}" data-action="set-rarity-max" data-r="${r}">${label}</button>`;
    })
    .join('');
  const el = ctx.openModal(
    `<div class="sheet settings-sheet">
      <h2>Settings</h2>
      <div class="body">
        <button class="toggle" data-action="set-mute"><span>Mute combat SFX</span><i class="sw ${s.muted ? 'on' : ''}"></i></button>
        <button class="toggle" data-action="set-skip-loot-reveal"><span>Skip loot reveal</span><i class="sw ${s.skipLootReveal ? 'on' : ''}"></i></button>
        <button class="toggle" data-action="set-haptics"><span>Haptics</span><i class="sw ${s.haptics ? 'on' : ''}"></i></button>
        <button class="toggle" data-action="set-simplified-menus"><span>Simplified menus</span><i class="sw ${s.simplifiedMenus !== false ? 'on' : ''}"></i></button>
        <button class="toggle" data-action="set-landscape-phone-ui"><span>Landscape phone layout</span><i class="sw ${s.landscapePhoneUi !== false ? 'on' : ''}"></i></button>
        <button class="toggle" data-action="set-auto-replaced"><span>Auto-salvage replaced gear</span><i class="sw ${s.autoSalvageReplaced ? 'on' : ''}"></i></button>
        <button class="toggle" data-action="set-auto-worse"><span>Auto-salvage non-upgrades</span><i class="sw ${s.autoSalvageWorse ? 'on' : ''}"></i></button>
        <h3>Auto-salvage rarity</h3>
        <div class="chip-row">${rarityChips}</div>
        <h3>Battle speed</h3>
        ${pvpSpeedLock ? '<p class="tagline">4v4 is locked at 1x.</p>' : ''}
        <div class="btns" style="margin-top:0">${speedChips}</div>
        <h3>Playtest tools</h3>
        <div class="chip-row">
          <button class="chip" data-action="dev-xp">+500 XP</button>
          <button class="chip" data-action="dev-lvl">+1 Level</button>
          <button class="chip" data-action="dev-acts">Clear Acts 1-10</button>
          <button class="chip" data-action="dev-res">+Keys +Crystals</button>
          <button class="chip" data-action="dev-loot">Roll 5 drops</button>
          <button class="chip" data-action="dev-fill-ai">Fill AI roster (25)</button>
          <button class="chip" data-action="dev-practice-4v4">Queue vs AI</button>
        </div>
        <h3>Character</h3>
        <button class="chip" data-action="character-reset" style="color:#8a281f">Reset character</button>
        <h3>Account</h3>
        ${
          (() => {
            const session = readAuthSession(g.storage);
            if (session) {
              return `<p>Signed in as <b id="account-username">${escapeHtml(session.username)}</b>.</p>
        <div class="chip-row">
          <button class="chip" data-action="account-logout">Log out</button>
          <button class="chip" data-action="account-change-password">Change password</button>
          <button class="chip" data-action="cloud-sync-now">Sync now</button>
        </div>
        <div id="change-password-box" hidden>
          <label class="tagline" for="pw-current">Current password</label>
          <input id="pw-current" class="login-input" type="password" autocomplete="current-password" maxlength="128" />
          <label class="tagline" for="pw-new">New password</label>
          <input id="pw-new" class="login-input" type="password" autocomplete="new-password" maxlength="128" />
          <p class="tagline">${MIN_PASSWORD_LEN}+ characters. Not a common or breached password. Accounts you already have can still sign in.</p>
          <button class="chip" data-action="account-change-password-submit">Save new password</button>
        </div>`;
            }
            return `<p>Not signed in.</p>
        <div class="chip-row">
          <button class="chip" data-action="account-open-login">Log in / Register</button>
          <button class="chip" data-action="cloud-sync-now">Sync now</button>
        </div>`;
          })()
        }
        <h3 class="account-code-head">Account code sync</h3>
        <p>A new code has a secret after ~. Copy the whole line. Older codes still work.</p>
        <p class="tagline" id="cloud-sync-status">${escapeHtml(
          (() => {
            const st = getCloudLinkStatus(g.storage);
            if (st.username) return `Logged in as ${st.username}`;
            if (st.accountCode) return `Code linked · ends …${st.accountCode.slice(-6)}`;
            return 'Not linked.';
          })(),
        )}</p>
        <div class="chip-row">
          <button class="chip" data-action="cloud-create">Create / show code</button>
          <button class="chip" data-action="cloud-copy">Copy sync code</button>
          <button class="chip" data-action="cloud-link">Paste code to restore</button>
          <button class="chip" data-action="cloud-unlink">Unlink code</button>
        </div>
        <label class="tagline" for="account-code-box">Account code</label>
        <textarea id="account-code-box" rows="2" spellcheck="false" placeholder="DGAC.…." style="width:100%;box-sizing:border-box;margin:1cqw 0 2cqw;padding:2cqw;font:600 2.8cqw/1.35 ui-monospace,Menlo,Consolas,monospace;border:1px solid #c9c0b2;border-radius:1.2cqw;background:#f7f3ea;color:#2a241c;resize:vertical">${escapeHtml(
          getCloudLinkStatus(g.storage).accountCode ?? '',
        )}</textarea>
        <h3>Save</h3>
        <div class="chip-row">
          <button class="chip" data-action="export-save">Export save code</button>
          <button class="chip" data-action="import-save">Import save code</button>
        </div>
        <label class="tagline" for="save-code-box">Save code</label>
        <textarea id="save-code-box" rows="3" spellcheck="false" placeholder="DAG1.…." style="width:100%;box-sizing:border-box;margin:1cqw 0 2cqw;padding:2cqw;font:600 2.8cqw/1.35 ui-monospace,Menlo,Consolas,monospace;border:1px solid #c9c0b2;border-radius:1.2cqw;background:#f7f3ea;color:#2a241c;resize:vertical"></textarea>
        <button class="chip" data-action="reset" style="color:#8a281f">Reset save</button>
      </div>
      <div class="btns"><button class="btn gold" data-action="close">Close</button></div>
    </div>`,
    { onDismiss: () => ctx.closeModal() },
  );
  let armed = false;
  let importArmed = false;
  let unlinkArmed = false;
  let logoutArmed = false;
  const codeBox = () => el.querySelector('#save-code-box') as HTMLTextAreaElement | null;
  const accountBox = () => el.querySelector('#account-code-box') as HTMLTextAreaElement | null;
  const refreshCloudStatus = () => {
    const statusEl = el.querySelector('#cloud-sync-status');
    const st = getCloudLinkStatus(g.storage);
    if (statusEl) {
      if (st.username) statusEl.textContent = `Logged in as ${st.username}`;
      else if (st.accountCode) statusEl.textContent = `Code linked · ends …${st.accountCode.slice(-6)}`;
      else statusEl.textContent = 'Not linked.';
    }
    const box = accountBox();
    if (box && st.accountCode && !box.value.trim()) box.value = st.accountCode;
  };
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    switch (t.dataset.action) {
      case 'close':
        ctx.closeModal();
        break;
      case 'account-open-login':
        ctx.closeModal();
        showLogin(ctx, { allowGuest: false });
        break;
      case 'account-logout': {
        if (!logoutArmed) {
          logoutArmed = true;
          t.textContent = 'Tap again to log out';
          break;
        }
        logoutArmed = false;
        void (async () => {
          await logoutAccount(g.storage);
          g.toast('Logged out. Save stays on this device.', 'info');
          ctx.closeModal();
          showSettings(ctx);
        })();
        break;
      }
      case 'account-change-password': {
        const box = el.querySelector('#change-password-box') as HTMLElement | null;
        if (box) box.hidden = !box.hidden;
        break;
      }
      case 'account-change-password-submit': {
        const current = (el.querySelector('#pw-current') as HTMLInputElement | null)?.value ?? '';
        const next = (el.querySelector('#pw-new') as HTMLInputElement | null)?.value ?? '';
        const pwErr = validateNewPassword(next, readAuthSession(g.storage)?.username);
        if (pwErr) {
          g.toast(pwErr, 'bad');
          break;
        }
        void (async () => {
          const result = await changePassword(g.storage, current, next);
          if (!result.ok) {
            g.toast(result.error.includes(' ') ? result.error : friendlyAuthError(result.error), 'bad');
            return;
          }
          g.toast('Password updated', 'good');
          ctx.closeModal();
          showSettings(ctx);
        })();
        break;
      }
      case 'cloud-create': {
        void (async () => {
          const issued = await ensureGuestLink(g.storage);
          const box = accountBox();
          if (!issued.ok) {
            const msg =
              issued.error === 'rate_limited'
                ? 'Too many sync codes from this network. Wait and try again.'
                : issued.error === 'guest_saves_full'
                  ? 'Guest cloud saves are full. Log in to sync.'
                  : 'Could not create a sync code. Try again.';
            g.toast(msg, 'bad');
            return;
          }
          if (box) box.value = issued.link;
          refreshCloudStatus();
          const copied = await copyTextToClipboard(issued.link, box);
          if (copied) g.toast('Copied sync code', 'good');
          else {
            box?.focus();
            box?.select();
            g.toast('Sync code ready. Copy the whole line.', 'info');
          }
        })();
        break;
      }
      case 'cloud-copy': {
        const box = accountBox();
        void (async () => {
          const typed = box?.value.trim() ?? '';
          const issued = typed ? { ok: true as const, link: typed } : await ensureGuestLink(g.storage);
          if (!issued.ok) {
            g.toast('Create an account code first', 'info');
            return;
          }
          if (box) box.value = issued.link;
          const copied = await copyTextToClipboard(issued.link, box);
          if (copied) g.toast('Copied sync code', 'good');
          else {
            box?.focus();
            box?.select();
            g.toast('Select & copy from the sync code box', 'info');
          }
        })();
        break;
      }
      case 'cloud-link': {
        const box = accountBox();
        const raw = box?.value ?? '';
        const linked = linkAccountCode(g.storage, raw);
        if (!linked) {
          g.toast('Paste a valid DGAC.… account code', 'bad');
          break;
        }
        refreshCloudStatus();
        void (async () => {
          g.toast('Pulling cloud save…', 'info');
          const { save, result } = await syncCloudSave(g.storage, g.save, Date.now(), { askOnConflict: true });
          if (result.status === 'conflict') {
            const cloudNewer = (result.cloud.savedAt ?? 0) >= (result.local.savedAt ?? 0);
            const takeCloud = window.confirm(
              cloudNewer
                ? 'Cloud save is newer. Use cloud progress? (Cancel keeps this device and uploads it.)'
                : 'This device is newer than cloud. Keep this device and upload? (Cancel downloads cloud.)',
            );
            const wantCloud = cloudNewer ? takeCloud : !takeCloud;
            if (wantCloud) {
              g.save = applyCloudSave(g.storage, result.cloud);
              g.emit({ t: 'change' });
              g.toast('Restored from cloud', 'good');
            } else {
              await pushCloudSave(result.local, g.storage, { force: true });
              g.toast('Uploaded this device to cloud', 'good');
            }
            ctx.closeModal();
            if (!g.save.classPicked) ctx.showClassPick();
            return;
          }
          if (result.status === 'pulled') {
            g.save = save;
            g.emit({ t: 'change' });
            g.toast('Restored from cloud', 'good');
            ctx.closeModal();
            if (!g.save.classPicked) ctx.showClassPick();
            return;
          }
          if (result.status === 'pushed') {
            g.toast('Linked. Progress uploaded.', 'good');
            return;
          }
          g.toast(`Link saved (${result.status === 'skipped' ? result.reason : result.status})`, 'info');
        })();
        break;
      }
      case 'cloud-sync-now': {
        void (async () => {
          g.persist();
          const { save, result } = await syncCloudSave(g.storage, g.save, Date.now(), { askOnConflict: true });
          if (result.status === 'conflict') {
            const cloudNewer = (result.cloud.savedAt ?? 0) > (result.local.savedAt ?? 0);
            const takeCloud = window.confirm(
              cloudNewer
                ? 'Cloud is newer. Download cloud save? (Cancel keeps local and uploads.)'
                : 'Local is newer. Keep local and upload? (Cancel downloads cloud.)',
            );
            const wantCloud = cloudNewer ? takeCloud : !takeCloud;
            if (wantCloud) {
              g.save = applyCloudSave(g.storage, result.cloud);
              g.emit({ t: 'change' });
              g.toast('Using cloud save', 'good');
            } else {
              await pushCloudSave(result.local, g.storage, { force: true });
              g.toast('Uploaded local save', 'good');
            }
            refreshCloudStatus();
            return;
          }
          if (result.status === 'pulled') {
            g.save = save;
            g.emit({ t: 'change' });
            g.toast('Pulled newer cloud save', 'good');
          } else if (result.status === 'pushed') {
            g.toast('Pushed to cloud', 'good');
          } else if (result.status === 'unchanged') {
            g.toast('Already in sync', 'info');
          } else {
            g.toast(`Sync skipped: ${result.reason}`, 'info');
          }
          refreshCloudStatus();
        })();
        break;
      }
      case 'cloud-unlink': {
        if (!unlinkArmed) {
          unlinkArmed = true;
          t.textContent = 'Tap again to unlink';
          break;
        }
        unlinkAccountCode(g.storage);
        const box = accountBox();
        if (box) box.value = '';
        unlinkArmed = false;
        t.textContent = 'Unlink';
        refreshCloudStatus();
        g.toast('Cloud unlinked on this device', 'info');
        break;
      }
      case 'set-mute':
        g.setMuted(!g.save.settings.muted);
        ctx.closeModal();
        showSettings(ctx);
        break;
      case 'set-skip-loot-reveal':
        g.setSkipLootReveal(!g.skipLootReveal);
        ctx.closeModal();
        showSettings(ctx);
        break;
      case 'set-haptics':
        g.setHaptics(!g.haptics);
        ctx.closeModal();
        showSettings(ctx);
        break;
      case 'set-simplified-menus':
        g.setSimplifiedMenus(!g.simplifiedMenus);
        // Drop board-only pane when switching to condensed Clan tabs.
        if (g.simplifiedMenus && ctx.clanPane === 'board') ctx.clanPane = 'hall';
        ctx.closeModal();
        ctx.render();
        showSettings(ctx);
        break;
      case 'set-landscape-phone-ui':
        g.setLandscapePhoneUi(!g.landscapePhoneUi);
        ctx.closeModal();
        ctx.render();
        showSettings(ctx);
        break;
      case 'set-auto-replaced':
        g.setAutoSalvageReplaced(!g.save.settings.autoSalvageReplaced);
        ctx.closeModal();
        showSettings(ctx);
        break;
      case 'set-auto-worse':
        g.setAutoSalvageWorse(!g.save.settings.autoSalvageWorse);
        ctx.closeModal();
        showSettings(ctx);
        break;
      case 'set-rarity-max': {
        const r = t.dataset.r;
        g.setAutoSalvageRarityMax(r === 'off' || !r ? null : (r as RarityId));
        ctx.closeModal();
        showSettings(ctx);
        break;
      }
      case 'speed':
        if (g.clanFightSpeedLocked) {
          g.toast('Clan 4v4 runs at 1x only', 'info');
          break;
        }
        g.setSpeed(Number(t.dataset.v));
        ctx.closeModal();
        showSettings(ctx);
        break;
      case 'dev-xp':
        g.devGrantXp(500);
        break;
      case 'dev-lvl':
        g.devGrantXp(Math.max(1, (g.save.level < 20 ? xpNeeded(g.save.level) - g.save.xp : 0)));
        break;
      case 'dev-acts':
        g.devUnlockThroughAct(10);
        break;
      case 'dev-res':
        g.devGrantResources();
        break;
      case 'dev-loot':
        ctx.closeModal();
        g.devRollLoot(5);
        break;
      case 'dev-fill-ai': {
        if (!g.clan) {
          g.toast('Create or join a clan first.', 'info');
          break;
        }
        const err = g.fillAiClanRoster();
        if (err) g.toast(err, err.includes('already') ? 'info' : 'bad');
        break;
      }
      case 'dev-practice-4v4': {
        ctx.closeModal();
        showClanQueueWait(ctx, { practice: true });
        break;
      }
      case 'character-reset':
        showCharacterResetConfirm(ctx);
        break;
      case 'export-save': {
        const code = g.exportSaveCode();
        const box = codeBox();
        if (box) box.value = code;
        void (async () => {
          const copied = await copyTextToClipboard(code, box);
          if (copied) {
            g.toast('Save code copied', 'good');
          } else {
            box?.focus();
            box?.select();
            g.toast('Save code ready. Copy it from the box.', 'info');
          }
        })();
        break;
      }
      case 'import-save': {
        const box = codeBox();
        const code = box?.value ?? '';
        if (!code.trim()) {
          g.toast('Paste a save code into the box first', 'info');
          break;
        }
        if (!importArmed) {
          importArmed = true;
          t.textContent = 'Tap again to overwrite save';
          break;
        }
        const err = g.importSaveCode(code);
        if (err) {
          importArmed = false;
          t.textContent = 'Import save code';
          g.toast(err, 'bad');
          break;
        }
        ctx.closeModal();
        ctx.skillStyle = 'bladestorm';
        if (!g.save.classPicked) ctx.showClassPick();
        break;
      }
      case 'reset':
        if (!armed) {
          armed = true;
          t.textContent = 'Tap again to erase everything';
        } else {
          g.resetSave();
          ctx.closeModal();
          ctx.skillStyle = 'bladestorm';
          ctx.showClassPick();
        }
        break;
      default:
        break;
    }
  });
}

function xpNeeded(level: number): number {
  return xpToNext(level);
}

export function showChat(ctx: UIContext): void {
  const g = ctx.game;
  const lines = g.chat
    .slice(-14)
    .map((l) => `<div class="row"><span>${escapeHtml(l)}</span></div>`)
    .join('');
  ctx.openModal(
    `<div class="sheet">
      <h2>Chat</h2>
      <div class="tabs" style="margin-bottom:2cqw"><button class="tb on">System</button><button class="tb" style="opacity:.55">Clan</button></div>
      <div class="body">${lines}</div>
      <div class="btns"><button class="btn gold" data-action="close">Close</button></div>
    </div>`,
    { onDismiss: () => ctx.closeModal() },
  ).addEventListener('click', (ev) => {
    if ((ev.target as HTMLElement).closest('[data-action="close"]')) ctx.closeModal();
  });
}

export type DungeonKeyBuyIntent = 'enter' | 'sweep';

/**
 * Confirm spending Crystals to buy dungeon Keys when Enter/Sweep is short on keys.
 * Bulk qty buys multiple Keys into the pouch (capped); then optionally continues Enter/Sweep once.
 */
export function showDungeonKeyBuy(
  ctx: UIContext,
  opts: { dungeonId: string; intent: DungeonKeyBuyIntent },
): void {
  const g = ctx.game;
  const d = getDungeon(opts.dungeonId);
  const keysNeeded = dungeonKeyCost(d.actId);
  const runCrystalCost = dungeonCrystalCost(d.actId);
  const actionLabel = opts.intent === 'sweep' ? 'Sweep' : 'Enter';

  const snapshot = () => {
    g.refreshKeys();
    g.refreshCrystalKeyDay();
    const s = g.save;
    const room = g.dungeonKeyRoom();
    const boughtToday = s.crystalKeysBoughtToday;
    const left = Math.max(0, CRYSTAL_KEY_DAY_CAP - boughtToday);
    const shortfall = Math.max(0, keysNeeded - s.keys);
    const qtyMax = Math.max(0, Math.min(room, left));
    return { s, room, boughtToday, left, shortfall, qtyMax };
  };

  const clampQty = (qty: number, qtyMax: number): number =>
    qtyMax === 0 ? 0 : Math.max(1, Math.min(qtyMax, Math.floor(qty)));

  const presetNumsFor = (qtyMax: number, shortfall: number): number[] => {
    const presetNums: number[] = [];
    const addPreset = (n: number) => {
      if (n >= 1 && n <= qtyMax && !presetNums.includes(n)) presetNums.push(n);
    };
    addPreset(1);
    addPreset(shortfall);
    for (const runs of [1, 2, 3, 5]) addPreset(runs * keysNeeded);
    addPreset(qtyMax);
    return presetNums.slice(0, 6);
  };

  const presetLabel = (n: number, shortfall: number, room: number): string =>
    n === shortfall && shortfall > 0
      ? `${n} · cover ${actionLabel}`
      : n % keysNeeded === 0
        ? `${n} · ${n / keysNeeded} run${n / keysNeeded === 1 ? '' : 's'}`
        : n === room
          ? `Max ${n}`
          : `${n}`;

  g.refreshKeys();
  g.refreshCrystalKeyDay();
  const start = snapshot();
  let q = clampQty(Math.max(start.shortfall, 1), start.qtyMax);

  const presetChips = presetNumsFor(start.qtyMax, start.shortfall)
    .map((n) => {
      return `<button type="button" class="chip key-buy-preset ${n === q ? 'on' : ''}" data-action="qty-set" data-n="${n}">${escapeHtml(presetLabel(n, start.shortfall, start.room))}</button>`;
    })
    .join('');

  const html = `<div class="sheet key-buy-sheet" role="dialog" aria-labelledby="key-buy-title">
      <h2 id="key-buy-title">Buy Keys with Crystals</h2>
      <div class="body">
        <p class="key-buy-lead">Keys for <b>${escapeHtml(d.name)}</b>.</p>
        <div class="row"><span>${escapeHtml(actionLabel)} cost</span><b>${escapeHtml(formatDungeonKeyCost(keysNeeded))} <small>(${fmt(runCrystalCost)} Crystals / run)</small></b></div>
        <div class="row"><span>Your Keys</span><b>${safeImg(navIcon('key'), { className: 'inline-ico', width: 160, height: 118 })} ${start.s.keys}/${KEY_CAP}</b></div>
        <div class="row"><span>Bought today</span><b>${start.boughtToday}/${CRYSTAL_KEY_DAY_CAP}</b></div>
        <div class="row"><span>Your Crystals</span><b>${safeImg(navIcon('crystal'), { className: 'inline-ico', width: 160, height: 118 })} ${fmt(start.s.crystals)}</b></div>
        <h3>How many Keys?</h3>
        <div class="key-buy-stepper">
          <button type="button" class="btn stone key-buy-step" data-action="qty-dec" ${q <= 1 ? 'disabled' : ''} aria-label="Fewer keys">−</button>
          <b class="key-buy-qty" aria-live="polite">${q}</b>
          <button type="button" class="btn stone key-buy-step" data-action="qty-inc" ${q >= start.qtyMax ? 'disabled' : ''} aria-label="More keys">+</button>
        </div>
        <label class="key-buy-slider-wrap">
          <span class="key-buy-slider-end">1</span>
          <input class="key-buy-slider" type="range" min="${start.qtyMax === 0 ? 0 : 1}" max="${Math.max(start.qtyMax, start.qtyMax === 0 ? 0 : 1)}" step="1" value="${q}" ${start.qtyMax <= 1 ? 'disabled' : ''} aria-label="Key quantity" />
          <span class="key-buy-slider-end">${Math.max(start.qtyMax, 1)}</span>
        </label>
        <div class="key-buy-presets">${presetChips}</div>
        <div class="row on"><span>Total Crystal cost</span><b class="key-buy-cost">${safeImg(navIcon('crystal'), { className: 'inline-ico', width: 160, height: 118 })} ${fmt(g.crystalCostForDungeonKeys(q))}</b></div>
        <div class="row"><span>After purchase</span><b class="key-buy-after">${start.s.keys + q}/${KEY_CAP} Keys · ${keysNeeded > 0 ? Math.floor((start.s.keys + q) / keysNeeded) : 0} ${actionLabel}${Math.floor((start.s.keys + q) / Math.max(keysNeeded, 1)) === 1 ? '' : 's'}</b></div>
        <p class="tagline">${DUNGEON_CRYSTAL_COST_PER_KEY} Crystals per Key.</p>
        <p class="key-buy-warn" hidden></p>
      </div>
      <div class="btns">
        <button type="button" class="btn stone" data-action="cancel">Cancel</button>
        <button type="button" class="btn gold" data-action="confirm">Spend Crystals</button>
      </div>
    </div>`;

  const el = ctx.openModal(html, { onDismiss: () => ctx.closeModal() });

  const sync = (qty: number): void => {
    const { s, room, left, qtyMax } = snapshot();
    q = clampQty(qty, qtyMax);
    const cost = g.crystalCostForDungeonKeys(q);
    const canAfford = q >= 1 && q <= qtyMax && s.crystals >= cost;
    const afterPreview = s.keys + q;
    const runsAfter = keysNeeded > 0 ? Math.floor(afterPreview / keysNeeded) : 0;

    const qtyEl = el.querySelector('.key-buy-qty');
    if (qtyEl) qtyEl.textContent = String(q);
    const slider = el.querySelector('.key-buy-slider') as HTMLInputElement | null;
    if (slider) {
      slider.min = String(qtyMax === 0 ? 0 : 1);
      slider.max = String(Math.max(qtyMax, qtyMax === 0 ? 0 : 1));
      slider.value = String(q);
      slider.disabled = qtyMax <= 1;
    }
    const dec = el.querySelector('[data-action="qty-dec"]') as HTMLButtonElement | null;
    const inc = el.querySelector('[data-action="qty-inc"]') as HTMLButtonElement | null;
    if (dec) dec.disabled = q <= 1;
    if (inc) inc.disabled = q >= qtyMax;
    el.querySelectorAll('.key-buy-preset').forEach((chip) => {
      chip.classList.toggle('on', Number((chip as HTMLElement).dataset.n) === q);
    });
    const costEl = el.querySelector('.key-buy-cost');
    if (costEl) {
      costEl.innerHTML = `${safeImg(navIcon('crystal'), { className: 'inline-ico', width: 160, height: 118 })} ${fmt(cost)}`;
    }
    const afterEl = el.querySelector('.key-buy-after');
    if (afterEl) {
      afterEl.textContent = `${afterPreview}/${KEY_CAP} Keys · ${runsAfter} ${actionLabel}${runsAfter === 1 ? '' : 's'}`;
    }
    const warn = el.querySelector('.key-buy-warn') as HTMLElement | null;
    if (warn) {
      const text =
        room === 0
          ? `Key pouch is full (${s.keys}/${KEY_CAP}).`
          : left === 0
            ? `Daily cap (${CRYSTAL_KEY_DAY_CAP}).`
            : !canAfford
              ? `Need ${fmt(cost)} Crystals (you have ${fmt(s.crystals)}).`
              : '';
      warn.hidden = !text;
      warn.textContent = text;
    }
    const confirm = el.querySelector('[data-action="confirm"]') as HTMLButtonElement | null;
    if (confirm) {
      confirm.textContent = canAfford ? `Spend ${fmt(cost)} Crystals` : `Need ${fmt(cost)} Crystals`;
      confirm.disabled = !canAfford;
      confirm.classList.toggle('disabled', !canAfford);
      if (canAfford) confirm.removeAttribute('aria-disabled');
      else confirm.setAttribute('aria-disabled', 'true');
    }
  };

  sync(q);

  el.addEventListener('input', (ev) => {
    const t = ev.target as HTMLInputElement | null;
    if (!t?.classList.contains('key-buy-slider')) return;
    sync(Number(t.value));
  });

  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    const action = t.dataset.action;
    if (action === 'cancel') {
      ctx.closeModal();
      return;
    }
    if (action === 'qty-dec') {
      sync(q - 1);
      return;
    }
    if (action === 'qty-inc') {
      sync(q + 1);
      return;
    }
    if (action === 'qty-set') {
      sync(Number(t.dataset.n));
      return;
    }
    if (action === 'confirm') {
      const { s, qtyMax } = snapshot();
      const cost = g.crystalCostForDungeonKeys(q);
      const canAfford = q >= 1 && q <= qtyMax && s.crystals >= cost;
      if (!canAfford) {
        g.toast(`Need ${fmt(cost)} Crystals to buy Keys`, 'bad');
        return;
      }
      const err = g.buyDungeonKeys(q);
      if (err) {
        g.toast(err, 'bad');
        sync(q);
        return;
      }
      ctx.closeModal();
      if (opts.intent === 'enter' && g.canAffordDungeonKeys(d.actId)) {
        void ctx.ensureStage().then(() => {
          if (g.startDungeon(opts.dungeonId)) ctx.setTab('camp');
        });
      } else if (opts.intent === 'sweep' && g.canAffordDungeonKeys(d.actId)) {
        g.sweepDungeon(opts.dungeonId);
      } else {
        ctx.render();
      }
    }
  });
}

function clanMemberBadgeHtml(m: ClanMember): string {
  if (m.isPlayer) return '<span class="ai-pill you">YOU</span>';
  if (m.isAi) return '<span class="ai-pill">AI</span>';
  return '<span class="ai-pill real">REAL</span>';
}

function queueRosterRowHtml(m: Pick<ClanMember, 'name' | 'heroClass' | 'cp' | 'isAi' | 'isPlayer'>): string {
  return `<div class="queue-roster-row"><span>${clanMemberBadgeHtml(m as ClanMember)} ${escapeHtml(m.name)}</span><b>${escapeHtml(m.heroClass)} · ${fmt(m.cp)} CP</b></div>`;
}

function queueRosterBlockHtml(
  title: string,
  clanName: string,
  teamCp: number,
  roster: Array<Pick<ClanMember, 'name' | 'heroClass' | 'cp' | 'isAi' | 'isPlayer'>>,
): string {
  const rows = roster.map(queueRosterRowHtml).join('');
  return `<div class="queue-roster-col">
    <h3>${escapeHtml(title)}</h3>
    <p class="tagline">${escapeHtml(clanName)} · Team CP ${fmt(teamCp)}</p>
    ${rows}
  </div>`;
}

/**
 * Live queue wait UI: ~30s meter, CP band expands tight → open.
 * Signed-in players poll /api/daggah-match for real peers; guests / no-DB / timeout
 * fall back to clearly labeled AI practice.
 */
export function showClanQueueWait(
  ctx: UIContext,
  opts: { challengeUp?: boolean; practice?: boolean } = {},
): void {
  const g = ctx.game;
  const atTop = g.clanBracketStatus().bracket === 'nightscar';
  const practiceOnly = !!opts.practice || !g.canQueueLiveMatchmaking();
  // Explicit AI queue: near-instant fill (no human wait). Guest fallback still shows a brief meter.
  const aiFindAtS = opts.practice ? 0.6 + Math.random() * 0.5 : 4 + Math.floor(Math.random() * 5); // practice ~0.6–1.1s; guest 4–8s
  let closed = false;
  let started = performance.now();
  let raf = 0;
  let pollBusy = false;
  let lastPollAt = 0;
  let statusLine = practiceOnly
    ? opts.practice
      ? 'Queuing vs AI. Filling with bots.'
      : 'Not signed in. AI practice only.'
    : 'Joining live queue…';
  let enqueued = false;
  /** True while an enqueue request is in flight (cancel must still drop the ticket). */
  let enqueuePending = false;
  /** When set, backdrop dismiss starts the locked match instead of abandoning it. */
  let startFoundFight: (() => void) | null = null;
  let el!: HTMLElement;

  // Practice path: open Practice Hall + fillers first so the wait sheet can show lineup.
  if (opts.practice) {
    const warmErr = g.ensurePracticeClanRoster();
    if (warmErr) {
      g.toast(warmErr, 'bad');
      return;
    }
  }

  const refreshAlly = () => {
    const built = g.buildLiveQueueRoster();
    return 'error' in built
      ? null
      : {
          clanName: g.save.clan?.name ?? 'Your clan',
          teamCp: built.teamCp,
          roster: built.roster,
        };
  };
  let allyPreview = refreshAlly();

  const seatBlockHtml = () => {
    const seats = g.queueSeatChoices();
    if (!seats.length) return '';
    return `<div class="queue-seats" aria-label="Class seats">
      ${seats
        .map((s) => {
          const alt = s.alts[0]!;
          return `<div class="queue-seat">
            <span class="queue-seat-label">${escapeHtml(s.heroClass)} seat</span>
            <button type="button" class="chip on" data-action="queue-seat" data-class="${escapeHtml(s.heroClass)}" data-id="${escapeHtml(s.picked.id)}">${escapeHtml(s.picked.name)}</button>
            <button type="button" class="chip" data-action="queue-seat" data-class="${escapeHtml(s.heroClass)}" data-id="${escapeHtml(alt.id)}">${escapeHtml(alt.name)}</button>
          </div>`;
        })
        .join('')}
    </div>`;
  };

  const paint = (waitS: number) => {
    const band = matchCpBandForQueue(waitS, { atTopOfLadder: atTop });
    const prog = queueBandMeterProgress(waitS);
    const marks = MATCH_CP_BANDS.map((b, i) => {
      const on = band.id === b.id ? 'on' : waitS >= b.waitS ? 'passed' : '';
      const edge = i === 0 ? ' edge-start' : i === MATCH_CP_BANDS.length - 1 ? ' edge-end' : '';
      return `<span class="queue-band-mark ${on}${edge}" style="left:${(b.waitS / QUEUE_BAND_METER_S) * 100}%">${escapeHtml(matchBandTitle(b))}</span>`;
    }).join('');
    const modeHint = practiceOnly
      ? ''
      : opts.challengeUp
        ? ' · Challenge-up · live'
        : ' · Live peers';
    const lineup = allyPreview
      ? `<div class="queue-roster-preview" aria-label="Your lineup">
          <h3>Your lineup</h3>
          ${allyPreview.roster.map(queueRosterRowHtml).join('')}
          ${seatBlockHtml()}
        </div>`
      : '';
    const aiNowBtn = practiceOnly
      ? ''
      : `<button type="button" class="btn gold" data-action="queue-ai-now">Fight AI now</button>`;
    return `<div class="sheet clan-sheet queue-wait-sheet">
      <h2>${practiceOnly && opts.practice ? 'Queuing vs AI' : 'Finding match'}</h2>
      <div class="body">
        <div class="queue-band-card">
          <div class="queue-band-head">
            <span class="clan-bracket-pill ${band.id}">${escapeHtml(matchBandTitle(band))}</span>
            <div><b>${escapeHtml(band.label)}</b><span data-queue-timer>${waitS.toFixed(0)}s / ${QUEUE_BAND_METER_S}s${atTop ? ' · Nightscar starts wider' : ''}</span></div>
          </div>
          <div class="queue-band-meter" role="progressbar" aria-valuemin="0" aria-valuemax="${QUEUE_BAND_METER_S}" aria-valuenow="${Math.min(QUEUE_BAND_METER_S, Math.floor(waitS))}" data-queue-meter>
            <div class="queue-band-fill" data-queue-fill style="width:${(prog * 100).toFixed(1)}%"></div>
            <div class="queue-band-marks" data-queue-marks>${marks}</div>
          </div>
        </div>
        ${lineup}
        <p class="tagline" data-queue-status><span data-queue-status-text>${escapeHtml(statusLine)}</span>${escapeHtml(modeHint)}</p>
      </div>
      <div class="btns queue-wait-actions">
        ${aiNowBtn}
        <button type="button" class="btn tan" data-action="queue-cancel">Leave queue</button>
      </div>
    </div>`;
  };

  const leaveQueue = () => {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    // Cancel whenever we may have a server ticket (confirmed or still in flight).
    if (enqueued || enqueuePending) void g.cancelLivePvp();
    ctx.closeModal();
  };

  const startAiFight = (
    waitS: number,
    reason: string,
    enemyRoster?: Array<Pick<ClanMember, 'name' | 'heroClass' | 'cp' | 'isAi' | 'isPlayer'> & Partial<ClanMember>>,
    living?: { clanId: string; clanName: string } | null,
  ) => {
    void ctx.ensureStage().then(() => {
      const err = opts.practice
        ? g.queuePractice4v4({
            challengeUp: opts.challengeUp,
            waitS,
            enemyRoster: enemyRoster as ClanMember[] | undefined,
            livingAiClanId: living?.clanId,
            livingAiClanName: living?.clanName,
          })
        : g.queueClanPvp({
            challengeUp: opts.challengeUp,
            waitS,
            practiceFallback: true,
            enemyRoster: enemyRoster as ClanMember[] | undefined,
            livingAiClanId: living?.clanId,
            livingAiClanName: living?.clanName,
          });
      if (err) g.toast(err, 'bad');
      else if (!opts.practice) g.toast(reason, 'info');
    });
  };

  const startLiveFight = (waitS: number, match: LiveMatchPayload) => {
    void ctx.ensureStage().then(() => {
      const err = g.queueClanPvp({
        challengeUp: opts.challengeUp,
        waitS,
        liveMatch: match,
      });
      if (err) g.toast(err, 'bad');
      else g.toast(`Matched vs ${match.enemy.clanName}`, 'good');
    });
  };

  /** Brief match-found sheet so lined-up rosters are visible before the fight. */
  const showMatchFound = (
    waitS: number,
    kind: 'live' | 'ai',
    match: LiveMatchPayload | null,
    reason: string,
  ) => {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    const ally =
      match?.ally ??
      (allyPreview
        ? {
            clanName: allyPreview.clanName,
            teamCp: allyPreview.teamCp,
            roster: allyPreview.roster,
          }
        : null);
    let enemy: {
      clanName: string;
      teamCp: number;
      roster: ClanMember[];
    } | null = match?.enemy ?? null;
    let seededAi: ClanMember[] | undefined;
    let livingMeta: { clanId: string; clanName: string } | null = null;
    if (!enemy && kind === 'ai' && allyPreview) {
      g.refreshLivingAiActivity();
      const living = g.pickLivingAiRival(allyPreview.teamCp);
      if (living) {
        seededAi = living.roster as ClanMember[];
        livingMeta = { clanId: living.clanId, clanName: living.clanName };
        enemy = {
          clanName: living.clanName,
          teamCp: living.teamCp,
          roster: seededAi,
        };
      } else {
        const band = matchCpBandForQueue(waitS, { atTopOfLadder: atTop });
        seededAi = buildOpponentRoster(g.rng, allyPreview.roster, allyPreview.teamCp / 4, {
          bandPct: band.pct,
        });
        enemy = {
          clanName: 'AI Rivals',
          teamCp: teamCpSum(seededAi),
          roster: seededAi,
        };
      }
    }
    const title = kind === 'live' ? 'Match found' : livingMeta ? `Matched vs ${escapeHtml(livingMeta.clanName)}` : 'AI practice ready';
    const banner =
      kind === 'live'
        ? `Live peers locked · ${escapeHtml(match?.bandLabel || 'CP band')}`
        : livingMeta
          ? `Rival AI clan · ${escapeHtml(reason)}`
          : escapeHtml(reason);
    const enemyBlock = enemy
      ? queueRosterBlockHtml('Rivals', enemy.clanName, enemy.teamCp, enemy.roster)
      : `<div class="queue-roster-col">
          <h3>Rivals</h3>
          <p class="tagline">AI clan · nearby CP band</p>
          <p class="queue-roster-pending">Rivals appear when the fight starts.</p>
        </div>`;
    const allyBlock = ally
      ? queueRosterBlockHtml('Your clan', ally.clanName, ally.teamCp, ally.roster)
      : '<p class="tagline">Lineup locked.</p>';

    const paintFound = () => {
      el.innerHTML = `<div class="sheet clan-sheet queue-wait-sheet queue-found-sheet">
      <h2>${title}</h2>
      <div class="body">
        <p class="ai-banner">${banner}</p>
        <div class="queue-roster-vs">${allyBlock}${enemyBlock}</div>
      </div>
      <div class="btns">
        <button type="button" class="btn gold" data-action="queue-fight">Fight</button>
      </div>
    </div>`;

      let startedFight = false;
      let auto = 0;
      const go = () => {
        if (startedFight) return;
        startedFight = true;
        startFoundFight = null;
        window.clearTimeout(auto);
        ctx.closeModal();
        if (kind === 'live' && match) startLiveFight(waitS, match);
        else startAiFight(waitS, reason, seededAi, livingMeta);
      };
      // Auto-continue so a missed tap still starts the match.
      auto = window.setTimeout(go, 2800);
      startFoundFight = go;
      el.querySelector('[data-action="queue-fight"]')?.addEventListener(
        'pointerdown',
        (ev) => {
          ev.preventDefault();
          go();
        },
        { once: true },
      );
    };
    void Promise.race([
      preloadImages(
        battleResultImageUrls(
          [...(ally?.roster ?? []), ...(enemy?.roster ?? [])].map((m) => m.heroClass),
          asset('bg/bg-clan-arena.jpg'),
        ),
      ),
      new Promise<void>((resolve) => setTimeout(resolve, 4000)),
    ]).then(() => {
      if (!el.isConnected) return;
      paintFound();
    });
  };

  const finishAi = (waitS: number, reason: string) => {
    if (closed) return;
    if (enqueued || enqueuePending) void g.cancelLivePvp();
    showMatchFound(waitS, 'ai', null, reason);
  };

  const finishLive = (waitS: number, match: LiveMatchPayload) => {
    if (closed || !match) return;
    showMatchFound(waitS, 'live', match, `Matched vs ${match.enemy.clanName}`);
  };

  el = ctx.openModal(paint(0), {
    onDismiss: () => {
      if (startFoundFight) {
        startFoundFight();
        return;
      }
      leaveQueue();
    },
  });

  const syncPaint = (waitS: number) => {
    const band = matchCpBandForQueue(waitS, { atTopOfLadder: atTop });
    const prog = queueBandMeterProgress(waitS);
    const fill = el.querySelector('[data-queue-fill]') as HTMLElement | null;
    const meter = el.querySelector('[data-queue-meter]') as HTMLElement | null;
    const timer = el.querySelector('[data-queue-timer]');
    const status = el.querySelector('[data-queue-status-text]');
    const marks = el.querySelector('[data-queue-marks]');
    if (fill) fill.style.width = `${(prog * 100).toFixed(1)}%`;
    if (meter) meter.setAttribute('aria-valuenow', String(Math.min(QUEUE_BAND_METER_S, Math.floor(waitS))));
    if (timer) {
      timer.textContent = `${waitS.toFixed(0)}s / ${QUEUE_BAND_METER_S}s${atTop ? ' · Nightscar starts wider' : ''}`;
    }
    if (status) status.textContent = statusLine;
    const pill = el.querySelector('.queue-band-head .clan-bracket-pill');
    const bandLabel = el.querySelector('.queue-band-head b');
    if (pill) {
      pill.className = `clan-bracket-pill ${band.id}`;
      pill.textContent = matchBandTitle(band);
    }
    if (bandLabel) bandLabel.textContent = band.label;
    if (marks) {
      marks.innerHTML = MATCH_CP_BANDS.map((b, i) => {
        const on = band.id === b.id ? 'on' : waitS >= b.waitS ? 'passed' : '';
        const edge = i === 0 ? ' edge-start' : i === MATCH_CP_BANDS.length - 1 ? ' edge-end' : '';
        return `<span class="queue-band-mark ${on}${edge}" style="left:${(b.waitS / QUEUE_BAND_METER_S) * 100}%">${escapeHtml(matchBandTitle(b))}</span>`;
      }).join('');
    }
  };

  const tick = () => {
    if (closed) return;
    const waitS = (performance.now() - started) / 1000;
    syncPaint(waitS);

    if (practiceOnly) {
      if (waitS >= aiFindAtS || waitS >= QUEUE_BAND_METER_S) {
        finishAi(waitS, 'AI practice match');
        return;
      }
      raf = requestAnimationFrame(tick);
      return;
    }

    // Live path: enqueue once, poll ~1/s, AI fallback at 30s.
    if (!enqueued && !pollBusy && !enqueuePending) {
      pollBusy = true;
      enqueuePending = true;
      void g.enqueueLivePvp({ challengeUp: opts.challengeUp }).then((res) => {
        pollBusy = false;
        enqueuePending = false;
        if (closed) {
          // User left while enqueue was in flight — drop any ticket that landed.
          if (res.ok && (res.status === 'queued' || res.status === 'matched')) {
            void g.cancelLivePvp();
          }
          return;
        }
        if (!res.ok) {
          if (res.fallback) {
            finishAi(waitS, 'Matchmaking offline. AI practice.');
            return;
          }
          const msg = friendlyApiError({
            error: res.error,
            status: res.status,
            surface: 'match',
          });
          g.toast(msg, 'bad');
          if (isRateLimitFailure({ error: res.error, status: res.status })) {
            // Don't spin the queue against a hard rate limit — fall back to practice.
            void g.cancelLivePvp();
            finishAi(waitS, 'Matchmaking rate-limited. AI practice.');
            return;
          }
          leaveQueue();
          return;
        }
        if (res.status === 'matched') {
          finishLive(waitS, res.match);
          return;
        }
        enqueued = true;
        statusLine = 'In live queue. Waiting for peers.';
        syncPaint(waitS);
      });
    } else if (enqueued && !pollBusy && performance.now() - lastPollAt > 900) {
      pollBusy = true;
      lastPollAt = performance.now();
      void g.pollLivePvp().then((res) => {
        pollBusy = false;
        if (closed) return;
        if (!res.ok) {
          if (res.fallback) {
            void g.cancelLivePvp();
            finishAi(waitS, 'Matchmaking offline. AI practice.');
            return;
          }
          const msg = friendlyApiError({
            error: res.error,
            status: res.status,
            surface: 'match',
          });
          g.toast(msg, 'bad');
          if (isRateLimitFailure({ error: res.error, status: res.status })) {
            void g.cancelLivePvp();
            finishAi(waitS, 'Matchmaking rate-limited. AI practice.');
          }
          return;
        }
        if (res.status === 'matched') {
          finishLive(waitS, res.match);
          return;
        }
        if (res.status === 'queued') {
          statusLine = `Live queue · ${Math.floor(res.waitS)}s · widening band`;
          syncPaint(waitS);
        }
      });
    }

    if (waitS >= QUEUE_BAND_METER_S) {
      void g.cancelLivePvp();
      finishAi(waitS, 'No peers in band. AI practice.');
      return;
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  // pointerdown + capture: leave / Fight AI still work while the meter animates (no full HTML rebuild).
  el.addEventListener(
    'pointerdown',
    (ev) => {
      const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
      if (!t) return;
      if (t.dataset.action === 'queue-cancel') {
        ev.preventDefault();
        leaveQueue();
      } else if (t.dataset.action === 'queue-ai-now') {
        ev.preventDefault();
        if (closed || practiceOnly) return;
        const waitNow = (performance.now() - started) / 1000;
        finishAi(waitNow, 'Filled with bots. AI practice.');
      } else if (t.dataset.action === 'queue-seat') {
        ev.preventDefault();
        const cls = t.dataset.class as import('../data/types').HeroClass;
        const id = t.dataset.id ?? '';
        const err = g.setQueueSeat(cls, id);
        if (err) {
          g.toast(err, 'bad');
          return;
        }
        allyPreview = refreshAlly();
        const waitNow = (performance.now() - started) / 1000;
        el.innerHTML = paint(waitNow);
      }
    },
    true,
  );
}

export function showClanHall(ctx: UIContext): void {
  const g = ctx.game;
  g.refreshClanTokenDay();
  g.syncClanFromHall();
  const clan = g.clan;
  const role = g.myClanRole();
  let body = '';
  if (!clan) {
    body = `<label class="field">Clan name<input id="clan-name" maxlength="24" placeholder="Nightscar Wolves" /></label>
      <div class="clan-actions">
        <button class="btn red" data-action="clan-create">Create (−${CLAN_CREATE_COST})</button>
      </div>
      <label class="field">Code<input id="clan-code" maxlength="12" placeholder="ABC123" style="text-transform:uppercase" /></label>
      <div class="clan-actions">
        <button class="btn gold" data-action="clan-join">Join</button>
        <button class="btn stone" data-action="clan-request">Request</button>
        <button class="btn stone" data-action="clan-practice">Queue vs AI</button>
      </div>`;
  } else {
    const missing = g.clanMissingClasses();
    const officer = canApproveJoins(role);
    const kicker = canKickAi(role);
    const leader = canPromoteDemote(role);
    const pending = officer ? g.listPendingClanJoins() : [];
    const rows = clan.members
      .map((m) => {
        const badge = clanMemberBadgeHtml(m);
        const actions: string[] = [];
        if (kicker && m.isAi) {
          actions.push(
            `<button type="button" class="btn tiny tan" data-action="clan-kick-ai" data-id="${escapeHtml(m.id)}">Kick AI</button>`,
          );
        }
        if (leader && !m.isAi && !m.isPlayer && m.role === 'member') {
          actions.push(
            `<button type="button" class="btn tiny gold" data-action="clan-promote" data-id="${escapeHtml(m.id)}">Promote</button>`,
          );
        }
        if (leader && !m.isAi && !m.isPlayer && m.role === 'officer') {
          actions.push(
            `<button type="button" class="btn tiny tan" data-action="clan-demote" data-id="${escapeHtml(m.id)}">Demote</button>`,
          );
        }
        return `<div class="row clan-member-row"><span>${badge} ${escapeHtml(m.name)} <small>${escapeHtml(m.role)}</small></span><b>${m.heroClass} · CP ${fmt(m.cp)}</b>${actions.length ? `<span class="clan-row-actions">${actions.join('')}</span>` : ''}</div>`;
      })
      .join('');
    const pendingRows = pending
      .map(
        (p) =>
          `<div class="row"><span>${escapeHtml(p.name)} <small>${escapeHtml(p.heroClass)}</small></span><span class="clan-row-actions"><button type="button" class="btn tiny gold" data-action="clan-approve" data-id="${escapeHtml(p.humanId)}">Approve</button><button type="button" class="btn tiny tan" data-action="clan-deny" data-id="${escapeHtml(p.humanId)}">Deny</button></span></div>`,
      )
      .join('');
    const classCheck = HERO_CLASSES.map((c) => {
      const ok = clan.members.some((m) => m.heroClass === c);
      return `<span class="class-pip ${ok ? 'on' : ''}">${c[0]}</span>`;
    }).join('');
    const bracket = g.clanBracketStatus();
    const win = BRACKET_TOKEN_WIN[bracket.bracket];
    const loss = BRACKET_TOKEN_LOSS[bracket.bracket];
    const floorBlock = !bracket.floorMet
      ? `<p class="warn">${escapeHtml(bracket.floorMessage)}</p>`
      : '';
    const challengeBtn =
      bracket.canChallengeUp && bracket.nextLabel
        ? `<button class="btn gold ${g.clanRosterReady() ? '' : 'disabled'}" data-action="clan-queue-challenge">Challenge up → ${escapeHtml(bracket.nextLabel)}</button>`
        : '';
    const humans = countHumanMembers(clan.members);
    const inviteBtn = officer
      ? `<button class="btn gold" data-action="clan-invite">Invite</button>`
      : '';
    const pendingBlock =
      officer && pending.length
        ? `<div class="clan-pending"><b>Pending joins</b>${pendingRows}</div>`
        : officer
          ? `<p class="tagline">No pending join requests.</p>`
          : '';
    const mmrNote =
      bracket.bracket === 'nightscar' && g.save.clanNightscarMmr
        ? ` · Soft MMR ${fmt(g.save.clanNightscarMmr)}`
        : '';
    const hallRank = g.localLivingClanBoard().find((e) => e.isPlayer)?.rank ?? null;
    const hallForged = g.clanHasClanforgedBanner({
      code: clan.code,
      rank: hallRank,
      isPlayer: true,
    });
    const hallBanner = asset(g.clanBannerPath({ code: clan.code, rank: hallRank, isPlayer: true }));
    body = `<div class="clan-banner${hallForged ? ' clanforged' : ''}">${safeImg(hallBanner, { fallback: 'crest', width: 168, height: 220 })}<div><b>${escapeHtml(clan.name)}</b><span>Code ${escapeHtml(clan.code)} · Humans ${humans} · ${clan.members.length}/${CLAN_MAX_SIZE} · ${escapeHtml(role)}${hallForged ? ' · Crest' : ''}</span><div class="class-pips">${classCheck}</div></div></div>
      <div class="clan-bracket-card"><span class="clan-bracket-pill ${bracket.bracket}">${escapeHtml(bracket.label)}</span><div><b>Team CP ${fmt(bracket.teamCp)}</b><span>${escapeHtml(bracketRangeLabel(bracket.bracket))} · Challenge-up ${bracket.challengeUpLeft}/1 today${mmrNote}</span><span class="clan-token-line">+${win} win / +${loss} loss · ${TOKEN_DAY_CAP}/day · ${g.save.clanScoreWinsToday}/${SEASON_WIN_DAY_CAP} score</span></div></div>
      <p class="clan-kicker">Roster</p>
      <div class="body-scroll">${rows}</div>
      ${pendingBlock}
      ${missing.length ? `<p class="warn">Missing ${missing.join(', ')}</p>` : '<p>Roster ready</p>'}
      <button type="button" class="btn stone clan-fill-ai" data-action="clan-recruit">Fill with AI</button>
      ${floorBlock}
      <p class="clan-kicker">Clan</p>
      <div class="btns" style="flex-wrap:wrap">
        ${inviteBtn}
        <button class="btn stone" data-action="clan-copy-code">Copy code</button>
        <button class="btn tan" data-action="clan-leave">Leave</button>
      </div>
      <p class="clan-kicker">Queue</p>
      <div class="btns" style="flex-wrap:wrap">
        <button class="btn red ${g.clanRosterReady() && bracket.floorMet ? '' : 'disabled'}" data-action="clan-queue">Queue 4v4</button>
        ${challengeBtn}
        <button class="btn stone" data-action="clan-practice">Queue vs AI</button>
      </div>`;
  }
  const el = ctx.openModal(
    `<div class="sheet clan-sheet">
      <h2>Clan Hall</h2>
      <div class="body">${body}</div>
      <div class="btns"><button class="btn gold" data-action="close">Close</button></div>
    </div>`,
    { onDismiss: () => ctx.closeModal() },
  );
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    const act = t.dataset.action!;
    const id = t.dataset.id ?? '';
    if (act === 'close') {
      ctx.closeModal();
      return;
    }
    if (act === 'clan-create') {
      const name = (el.querySelector('#clan-name') as HTMLInputElement | null)?.value ?? '';
      void g.createClan(name).then((err) => {
        // createClan already returns friendly copy (incl. retry-after).
        if (err) g.toast(err, 'bad');
        else {
          ctx.closeModal();
          showClanHall(ctx);
        }
      });
      return;
    }
    if (act === 'clan-join') {
      const code = (el.querySelector('#clan-code') as HTMLInputElement | null)?.value ?? '';
      void g.joinClan(code).then((err) => {
        if (err) g.toast(err, 'bad');
        else {
          ctx.closeModal();
          showClanHall(ctx);
        }
      });
      return;
    }
    if (act === 'clan-request') {
      const code = (el.querySelector('#clan-code') as HTMLInputElement | null)?.value ?? '';
      const err = g.requestClanJoin(code);
      if (err) g.toast(err, 'bad');
      return;
    }
    if (act === 'clan-recruit') {
      const err = g.fillAiClanRoster();
      if (err) g.toast(err, err.includes('already') ? 'info' : 'bad');
      ctx.closeModal();
      showClanHall(ctx);
      return;
    }
    if (act === 'clan-copy-code') {
      const code = g.clan?.code ?? '';
      void copyTextToClipboard(code).then((ok) => {
        g.toast(ok ? `Code copied: ${code}` : `Code: ${code}`, ok ? 'good' : 'info');
      });
      return;
    }
    if (act === 'clan-invite') {
      const res = g.createOfficerInvite();
      if (typeof res === 'string') {
        g.toast(res, 'bad');
        return;
      }
      void copyTextToClipboard(res.token).then((ok) => {
        g.toast(ok ? `Invite copied: ${res.token}` : `Invite: ${res.token}`, ok ? 'good' : 'info');
      });
      return;
    }
    if (act === 'clan-kick-ai') {
      const err = g.kickClanAi(id);
      if (err) g.toast(err, 'bad');
      ctx.closeModal();
      showClanHall(ctx);
      return;
    }
    if (act === 'clan-promote') {
      const err = g.setClanMemberRole(id, 'officer');
      if (err) g.toast(err, 'bad');
      ctx.closeModal();
      showClanHall(ctx);
      return;
    }
    if (act === 'clan-demote') {
      const err = g.setClanMemberRole(id, 'member');
      if (err) g.toast(err, 'bad');
      ctx.closeModal();
      showClanHall(ctx);
      return;
    }
    if (act === 'clan-approve') {
      const err = g.approveClanJoin(id);
      if (err) g.toast(err, 'bad');
      ctx.closeModal();
      showClanHall(ctx);
      return;
    }
    if (act === 'clan-deny') {
      const err = g.denyClanJoin(id);
      if (err) g.toast(err, 'bad');
      ctx.closeModal();
      showClanHall(ctx);
      return;
    }
    if (act === 'clan-practice') {
      ctx.closeModal();
      showClanQueueWait(ctx, { practice: true });
      return;
    }
    if (act === 'clan-queue') {
      if (!g.clanRosterReady()) {
        g.toast('Need one of each class', 'bad');
        return;
      }
      ctx.closeModal();
      showClanQueueWait(ctx);
      return;
    }
    if (act === 'clan-queue-challenge') {
      if (!g.clanRosterReady()) {
        g.toast('Need one of each class', 'bad');
        return;
      }
      ctx.closeModal();
      showClanQueueWait(ctx, { challengeUp: true });
      return;
    }
    if (act === 'clan-leave') {
      void g.leaveClan().then(() => {
        ctx.closeModal();
        showClanHall(ctx);
      });
    }
  });
}

function formatQuestRewardBits(reward: {
  crystals?: number;
  dust?: number;
  keys?: number;
  seasonMarks?: number;
}): string {
  const bits: string[] = [];
  if (reward.crystals)
    bits.push(
      `<span class="qh-reward">${safeImg(navIcon('crystal'), { width: 64, height: 64 })}<b>${fmt(reward.crystals)}</b></span>`,
    );
  if (reward.keys)
    bits.push(
      `<span class="qh-reward">${safeImg(navIcon('key'), { width: 64, height: 64 })}<b>${fmt(reward.keys)}</b></span>`,
    );
  if (reward.dust) bits.push(`<span class="qh-reward dust"><i class="dust"></i><b>${fmt(reward.dust)}</b></span>`);
  if (reward.seasonMarks)
    bits.push(`<span class="qh-reward marks"><b>${fmt(reward.seasonMarks)}</b><small>marks</small></span>`);
  return bits.join('') || '<span class="qh-reward"><b>—</b></span>';
}

function questClaimLabel(opts: { claimed: boolean; ready: boolean }): string {
  if (opts.claimed) return 'Claimed';
  if (opts.ready) return 'Claim';
  return 'In progress';
}

/** Shared sheet header: stone back control, centered title, matching side gutter. */
function sheetHead(title: string): string {
  return `<header class="sheet-head">
    <button type="button" class="sheet-back" data-action="close" aria-label="Back">${ICON.chevronLeft}</button>
    <h2 id="sheet-title">${escapeHtml(title)}</h2>
  </header>`;
}

/** Daily + Season quest hub (persistent side icon). */
export function showQuestHub(ctx: UIContext, tab: 'daily' | 'season' = 'daily'): void {
  const g = ctx.game;
  g.refreshDaily();
  g.noteSeasonLogin();

  const dailySlots = g.dailySlots();
  const rerollsLeft = g.dailyRerollsLeft();
  const rerollCost = g.dailyRerollCost();
  const campaign = g.quest;
  const cprog = g.questProgress();
  const cready = g.questReady();
  const input = g.seasonProgressInput();
  const day = g.seasonDay;
  const remainMs = g.seasonRemainingMs;
  const remainD = Math.floor(remainMs / 86_400_000);
  const remainH = Math.floor((remainMs % 86_400_000) / 3_600_000);

  const dailyCards = dailySlots
    .map((slot) => {
      const state = slot.claimed ? 'on' : slot.ready ? 'ready' : '';
      const canReroll = !slot.claimed && rerollsLeft > 0;
      return `<article class="qh-card daily ${state}">
      <header><span class="qh-kicker">Daily ${slot.index + 1}</span><span class="qh-prog">${slot.progress}/${slot.quest.goal}</span></header>
      <p class="qh-text">${escapeHtml(slot.quest.text)}</p>
      <div class="qh-rewards">${formatQuestRewardBits(slot.quest.reward)}</div>
      <div class="qh-actions">
        <button type="button" class="btn ${slot.ready ? 'gold' : 'stone'}" data-action="claim-daily" data-id="${slot.quest.id}" ${slot.ready ? '' : 'disabled'}>
          ${questClaimLabel({ claimed: slot.claimed, ready: slot.ready })}
        </button>
        <button type="button" class="btn stone qh-reroll" data-action="reroll-daily" data-index="${slot.index}" ${canReroll ? '' : 'disabled'}
          title="Reroll this daily for ${rerollCost} crystals (${DAILY_REROLL_LIMIT}/day, shared)">
          Reroll · ${rerollCost}${safeImg(navIcon('crystal'), { className: 'inline-ico', width: 64, height: 64 })}
          <small>${rerollsLeft}/${DAILY_REROLL_LIMIT}</small>
        </button>
      </div>
    </article>`;
    })
    .join('');

  const campaignCard = campaign
    ? (() => {
        const state = cready ? 'ready' : '';
        return `<article class="qh-card ${state}">
          <header><span class="qh-kicker">Campaign</span><span class="qh-prog">${cprog}/${campaign.goal}</span></header>
          <p class="qh-text">${escapeHtml(campaign.text)}</p>
          <div class="qh-rewards">${formatQuestRewardBits(campaign.reward)}</div>
          <div class="qh-actions">
            <button type="button" class="btn ${cready ? 'gold' : 'stone'}" data-action="claim-quest" ${cready ? '' : 'disabled'}>
              ${questClaimLabel({ claimed: false, ready: cready })}
            </button>
          </div>
        </article>`;
      })()
    : `<article class="qh-card on"><p class="qh-text">Campaign chain complete for this season.</p></article>`;

  const chainRows = QUESTS.map((q: QuestDef, i) => {
    const done = i < g.save.questIndex;
    const current = i === g.save.questIndex;
    const state = done ? 'on' : current ? '' : 'off';
    return `<div class="row ${state}"><span>${done ? '[x] ' : current ? '[>] ' : '[ ] '}${escapeHtml(q.text)}</span></div>`;
  }).join('');

  const miles = SEASON_MILESTONES.map((m) => {
    const prog = m.progress(input);
    const claimed = g.save.seasonClaimed.includes(m.id);
    const ready = !claimed && prog >= m.goal;
    const state = claimed ? 'on' : ready ? 'ready' : 'off';
    return `<button type="button" class="milestone ${state}" data-action="claim-mile" data-id="${m.id}" ${ready ? '' : 'disabled'}>
      <span>${escapeHtml(m.text)} <em>(${Math.min(prog, m.goal)}/${m.goal})</em>
        <span class="qh-rewards inline">${formatQuestRewardBits(m.reward)}</span>
      </span>
      <b>${claimed ? 'Claimed' : ready ? 'Claim' : `Day ~${m.dayHint}`}</b>
    </button>`;
  }).join('');

  const weekly = g.clanWeeklyStatus();
  const weeklyState = weekly.claimed ? 'on' : weekly.ready ? 'ready' : '';
  const weeklyLabel = weekly.claimed
    ? 'Claimed'
    : !weekly.unlocked
      ? 'Act 3'
      : weekly.ready
        ? 'Claim'
        : 'In progress';
  const weeklyCard = `<article class="qh-card ${weeklyState}">
      <header><span class="qh-kicker">Week</span><span class="qh-prog">${weekly.wins}/${weekly.goal}</span></header>
      <p class="qh-text">${escapeHtml(weekly.text)}</p>
      <div class="qh-rewards">
        <span class="qh-reward dust"><i class="dust"></i><b>${fmt(weekly.dust)}</b></span>
        <span class="qh-reward">${safeImg(asset('ui/clan-token.webp'))}<b>${fmt(weekly.tokens)}</b></span>
      </div>
      <div class="qh-actions">
        <button type="button" class="btn ${weekly.ready ? 'gold' : 'stone'}" data-action="claim-weekly" ${weekly.ready ? '' : 'disabled'}>
          ${weeklyLabel}
        </button>
      </div>
    </article>`;

  const dailyPane = `<div class="qh-pane" data-pane="daily" ${tab === 'daily' ? '' : 'hidden'}>
    <div class="qh-daily-list">${dailyCards}</div>
    ${weeklyCard}
  </div>`;

  const seasonPane = `<div class="qh-pane" data-pane="season" ${tab === 'season' ? '' : 'hidden'}>
    <div class="qh-season-meta">
      <b>Season ${g.seasonNumber}</b>
      <span>Day ${day}/30 · ${remainD}d ${remainH}h left</span>
      <span>Marks ${fmt(g.seasonLegacy.marks)}</span>
      ${g.seasonLegacy.titles.length ? `<span>${escapeHtml(seasonTitleLabel(g.seasonLegacy.titles))}</span>` : ''}
    </div>
    ${campaignCard}
    <h3>Season milestones</h3>
    <div class="milestone-list">${miles}</div>
    <h3 class="campaign-chain-head">Campaign chain</h3>
    <div class="sheet-lite qh-chain">${chainRows}</div>
  </div>`;

  const el = ctx.openModal(
    `<div class="sheet quest-hub svc-sheet" aria-labelledby="sheet-title">
      ${sheetHead('Quest Hub')}
      <div class="qh-tabs" role="tablist">
        <button type="button" class="qh-tab ${tab === 'daily' ? 'on' : ''}" data-action="qh-tab" data-tab="daily" role="tab" aria-selected="${tab === 'daily'}">Daily</button>
        <button type="button" class="qh-tab ${tab === 'season' ? 'on' : ''}" data-action="qh-tab" data-tab="season" role="tab" aria-selected="${tab === 'season'}">Season</button>
      </div>
      <div class="body qh-body">
        ${dailyPane}
        ${seasonPane}
      </div>
      <div class="btns"><button type="button" class="btn gold" data-action="close">Close</button></div>
    </div>`,
    { className: 'quest-hub-dim', onDismiss: () => ctx.closeModal() },
  );

  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    const act = t.dataset.action;
    if (act === 'close') {
      ctx.closeModal();
      return;
    }
    if (act === 'qh-tab') {
      const next = t.dataset.tab === 'season' ? 'season' : 'daily';
      el.querySelectorAll('.qh-tab').forEach((btn) => {
        const on = (btn as HTMLElement).dataset.tab === next;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      el.querySelectorAll('.qh-pane').forEach((pane) => {
        const show = (pane as HTMLElement).dataset.pane === next;
        (pane as HTMLElement).hidden = !show;
      });
      return;
    }
    if (act === 'claim-weekly') {
      const err = g.claimClanWeekly();
      if (err) g.toast(err, 'info');
      else showQuestHub(ctx, 'daily');
      return;
    }
    if (act === 'claim-daily') {
      const id = t.dataset.id;
      if (!g.claimDaily(id)) {
        const slot = g.dailySlots().find((s) => s.quest.id === id);
        g.toast(slot ? `${slot.quest.text} (${slot.progress}/${slot.quest.goal})` : 'Daily not ready.', 'info');
        return;
      }
      // openModal replaces the existing dim — avoid closeModal (that resumes + re-renders).
      showQuestHub(ctx, 'daily');
      return;
    }
    if (act === 'reroll-daily') {
      const index = Number(t.dataset.index);
      const err = g.rerollDaily(Number.isInteger(index) ? index : 0);
      if (err) g.toast(err, 'bad');
      else showQuestHub(ctx, 'daily');
      return;
    }
    if (act === 'claim-quest') {
      if (!g.claimQuest()) {
        g.toast(`${campaign?.text ?? ''} (${cprog}/${campaign?.goal ?? 0})`, 'info');
        return;
      }
      showQuestHub(ctx, 'season');
      return;
    }
    if (act === 'claim-mile') {
      const err = g.claimSeasonMilestone(t.dataset.id!);
      if (err) g.toast(err, 'info');
      else showQuestHub(ctx, 'season');
    }
  });
}

export function showSeasonBoard(ctx: UIContext): void {
  const g = ctx.game;
  g.refreshDaily();
  g.refreshClanTokenDay();
  g.noteSeasonLogin();
  const day = g.seasonDay;
  const remainMs = g.seasonRemainingMs;
  const remainD = Math.floor(remainMs / 86_400_000);
  const remainH = Math.floor((remainMs % 86_400_000) / 3_600_000);
  const input = g.seasonProgressInput();
  const miles = SEASON_MILESTONES.map((m) => {
    const prog = m.progress(input);
    const claimed = g.save.seasonClaimed.includes(m.id);
    const ready = !claimed && prog >= m.goal;
    const state = claimed ? 'on' : ready ? 'ready' : 'off';
    return `<button class="milestone ${state}" data-action="claim-mile" data-id="${m.id}" ${ready ? '' : 'disabled'}>
      <span>${escapeHtml(m.text)} <em>(${Math.min(prog, m.goal)}/${m.goal})</em></span>
      <b>${claimed ? 'Claimed' : ready ? 'Claim' : `Day ~${m.dayHint}`}</b>
    </button>`;
  }).join('');
  const el = ctx.openModal(
    `<div class="sheet svc-sheet" aria-labelledby="sheet-title">
      ${sheetHead('Season Board')}
      <div class="body">
        <div class="season-hero">${safeImg(asset('ui/season-board.webp'), { fallback: 'crest', width: 220, height: 220 })}
          <div><b>Season ${g.seasonNumber}</b><span>Day ${day}/30 · ${remainD}d ${remainH}h</span>
          <div class="season-timer"><i style="width:${Math.min(100, (day / 30) * 100)}%"></i></div></div>
        </div>
        <div class="row"><span>Clan record</span><b>${g.playerClanBoardStanding()?.wins ?? 0}W / ${g.playerClanBoardStanding()?.losses ?? 0}L</b></div>
        <div class="row"><span>Your clan tokens</span><b>${fmt(g.save.clanTokens)}</b></div>
        <div class="row"><span>Tokens today</span><b>${g.save.clanTokensEarnedToday} / ${TOKEN_DAY_CAP}</b></div>
        <div class="row"><span>Score wins</span><b>${g.save.clanScoreWinsToday} / ${SEASON_WIN_DAY_CAP} today</b></div>
        <div class="row"><span>Login days</span><b>${g.save.seasonLoginDays.length}</b></div>
        <div class="row"><span>Marks</span><b>${fmt(g.seasonLegacy.marks)}</b></div>
        <div class="row"><span>Titles</span><b>${escapeHtml(seasonTitleLabel(g.seasonLegacy.titles))}</b></div>
        <h3>Local milestones</h3>
        <div class="milestone-list">${miles}</div>
        ${hallOfFameHtml(g.seasonLegacy.hallOfFame)}
      </div>
      <div class="btns"><button class="btn gold" data-action="close">Close</button></div>
    </div>`,
    { onDismiss: () => ctx.closeModal() },
  );
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    if (t.dataset.action === 'close') ctx.closeModal();
    if (t.dataset.action === 'claim-mile') {
      const err = g.claimSeasonMilestone(t.dataset.id!);
      if (err) g.toast(err, 'info');
      else {
        ctx.closeModal();
        showSeasonBoard(ctx);
      }
    }
  });
}

/** Confirm sheet for character reset (Settings → Character). */
export function showCharacterResetConfirm(ctx: UIContext): void {
  const g = ctx.game;
  const el = ctx.openModal(
    `<div class="sheet" role="dialog" aria-labelledby="char-reset-title">
      <h2 id="char-reset-title">Reset character?</h2>
      <div class="body">
        <p>Level, gear, gold, acts, and skills. Back to class pick.</p>
        <p>Clan and season stay.</p>
      </div>
      <div class="btns">
        <button type="button" class="btn stone" data-action="cancel">Cancel</button>
        <button type="button" class="btn gold" data-action="confirm" style="color:#8a281f">Reset character</button>
      </div>
    </div>`,
    { onDismiss: () => showSettings(ctx) },
  );
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    if (t.dataset.action === 'cancel') {
      showSettings(ctx);
      return;
    }
    if (t.dataset.action === 'confirm') {
      g.resetCharacterLocal();
      ctx.closeModal();
      ctx.skillStyle = 'bladestorm';
      ctx.showClassPick();
    }
  });
}

/** Inspect a clan from the season leaderboard (player or AI). */
export function showClanInspect(
  ctx: UIContext,
  entry: {
    name: string;
    code?: string;
    rank: number;
    score: number;
    wins: number;
    losses?: number;
    tokens?: number;
    members: number;
    isPlayer: boolean;
  },
): void {
  const g = ctx.game;
  const live =
    ctx.clanBoardSource === 'live' &&
    !!ctx.clanBoardLive?.length &&
    ctx.clanBoardSeasonId === g.seasonNumber;
  const view = g.inspectClanFromBoard(
    {
      rank: entry.rank,
      name: entry.name,
      score: entry.score,
      wins: entry.wins,
      members: entry.members,
      isPlayer: entry.isPlayer,
      code: entry.code,
      losses: entry.losses,
      tokens: entry.tokens,
    },
    { live: live && !entry.isPlayer },
  );

  const memberRows = view.topMembers
    .map((m) => {
      const badge = m.isPlayer
        ? '<span class="ai-pill you">YOU</span>'
        : m.isAi
          ? '<span class="ai-pill">AI</span>'
          : '<span class="ai-pill real">REAL</span>';
      return `<div class="row clan-member-row"><span>${badge} ${escapeHtml(m.name)}</span><b>${escapeHtml(m.heroClass)} · ${fmt(m.cp)} CP</b></div>`;
    })
    .join('');
  // Only render the block when a roster snapshot exists — never the old live placeholder.
  const topMembersBlock = view.topMembers.length
    ? `<h3>Top members</h3><div class="body-scroll clan-inspect-roster">${memberRows}</div>`
    : '';

  const crestChip = view.hasClanforged
    ? `<span class="clan-crest-chip">Clanforged crest</span>`
    : '';
  const kind =
    view.isPlayer ? 'Your clan' : view.isAi ? 'AI clan' : 'Clan';
  const fightLine =
    typeof view.fightCp === 'number'
      ? `<div class="row"><span>Fight CP</span><b>${fmt(view.fightCp)}</b></div>`
      : '';

  const el = ctx.openModal(
    `<div class="sheet clan-sheet clan-inspect-sheet">
      <h2>Clan Inspect</h2>
      <div class="body">
        <div class="clan-banner${view.hasClanforged ? ' clanforged' : ''}">
          ${safeImg(asset(view.bannerPath), { fallback: 'crest', width: 168, height: 220 })}
          <div>
            <b>${escapeHtml(view.name)}</b>
            <span>${escapeHtml(kind)}${view.code ? ` · ${escapeHtml(view.code)}` : ''} · #${view.rank}</span>
            ${crestChip}
          </div>
        </div>
        <div class="row"><span>Season record</span><b>${view.wins}W – ${view.losses}L</b></div>
        <div class="row"><span>Season score</span><b>${fmt(view.score)}</b></div>
        <div class="row"><span>Tokens</span><b>${fmt(view.tokens)}</b></div>
        <div class="row"><span>Humans</span><b>${view.humanCount}</b></div>
        <div class="row"><span>Roster</span><b>${view.memberCount}/${CLAN_MAX_SIZE}</b></div>
        ${fightLine}
        ${topMembersBlock}
      </div>
      <div class="btns">
        ${
          !view.isPlayer && view.code && !g.clan
            ? `<button class="btn gold" data-action="clan-join-inspect" data-code="${escapeHtml(view.code)}">Join</button>`
            : ''
        }
        ${
          view.isPlayer && canApproveJoins(g.myClanRole())
            ? `<button class="btn gold" data-action="clan-invite">Invite</button>`
            : ''
        }
        <button class="btn stone" data-action="close">Close</button>
      </div>
    </div>`,
    { onDismiss: () => ctx.closeModal() },
  );
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    if (t.dataset.action === 'close') ctx.closeModal();
    if (t.dataset.action === 'clan-join-inspect') {
      const code = t.dataset.code ?? '';
      void g.joinClan(code).then((err) => {
        if (err) g.toast(err, 'bad');
        else {
          ctx.closeModal();
          ctx.render();
        }
      });
    }
    if (t.dataset.action === 'clan-invite') {
      const res = g.createOfficerInvite();
      if (typeof res === 'string') {
        g.toast(res, 'bad');
        return;
      }
      void copyTextToClipboard(res.token).then((ok) => {
        g.toast(ok ? `Invite copied: ${res.token}` : `Invite: ${res.token}`, ok ? 'good' : 'info');
      });
    }
  });
}

export function showClanArmorer(ctx: UIContext): void {
  const g = ctx.game;
  const nightscarOk = g.save.clanNightscarUnlocked;
  const bought = g.save.clanArmorerBoughtDayKey === dayKey();
  const offers = CLAN_VENDOR.map((o, i) => {
    const locked = !!o.nightscarOnly && !nightscarOk;
    const afford = !locked && !bought && g.save.clanTokens >= o.cost;
    const note = locked ? 'Nightscar' : '';
    // Avoid class "dim" (modal overlay). Use is-dim for unaffordable rows.
    return `<div class="vendor-row${afford ? '' : ' is-dim'}${locked ? ' locked' : ''}" role="button" tabindex="${locked || bought ? '-1' : '0'}"
      data-action="buy" data-i="${i}" ${locked || bought ? 'aria-disabled="true"' : ''}>
      ${safeImg(itemIcon({ slot: o.slot, icon: 'k', weaponType: CLASS_WEAPON_TYPE[g.save.heroClass], armorType: CLASS_ARMOR_TYPE[g.save.heroClass] }))}
      <span><b>${escapeHtml(o.label)}</b>${note ? `<small>${escapeHtml(note)}</small>` : ''}</span>
      <b class="price">${safeImg(asset('ui/clan-token.webp'))}${o.cost}</b>
    </div>`;
  }).join('');
  const el = ctx.openModal(
    `<div class="sheet svc-sheet" aria-labelledby="sheet-title">
      ${sheetHead('Clan Armorer')}
      <div class="body">
        <div class="row"><span>Your tokens</span><b>${fmt(g.save.clanTokens)}</b></div>
        <div class="row"><span>Today</span><b>${bought ? '1/1' : '0/1'}</b></div>
        <div class="row"><span>Nightscar shop</span><b>${nightscarOk ? 'Unlocked' : 'Locked'}</b></div>
        <div class="vendor-list">${offers}</div>
      </div>
      <div class="btns"><button class="btn gold" data-action="close">Close</button></div>
    </div>`,
    { onDismiss: () => ctx.closeModal() },
  );
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    if (t.dataset.action === 'close') ctx.closeModal();
    if (t.dataset.action === 'buy') {
      const err = g.buyClanVendor(Number(t.dataset.i));
      if (err) g.toast(err, 'bad');
      else {
        ctx.closeModal();
        showClanArmorer(ctx);
      }
    }
  });
}

/**
 * Categorized Blacksmith: Sets (incl. Legendary + craft-missing), Capes, Dust refine.
 */
export function showBlacksmith(
  ctx: UIContext,
  opts: {
    setId?: SetId;
    missingOnly?: boolean;
    legendary?: boolean;
    category?: CraftCategory;
    hub?: boolean;
  } = {},
): void {
  const g = ctx.game;
  const hub = !!opts.hub && g.simplifiedMenus;
  const category: CraftCategory = opts.category ?? 'sets';
  const sets = g.craftableSets();
  const missingOnly = opts.missingOnly ?? false;
  const legendary = opts.legendary === true && g.legendaryCraftAvailable();
  const preferred = opts.setId && sets.includes(opts.setId) ? opts.setId : sets[0];
  const activeSet = preferred;
  const heroClass = g.save.heroClass;
  const wt = CLASS_WEAPON_TYPE[heroClass];
  const at = CLASS_ARMOR_TYPE[heroClass];
  const legAvail = g.legendaryCraftAvailable();

  const catRow = `<div class="craft-cats" role="tablist" aria-label="Blacksmith">
    <button type="button" class="craft-cat${category === 'sets' ? ' on' : ''}" role="tab" aria-selected="${category === 'sets'}" data-action="craft-cat" data-cat="sets">Sets</button>
    <button type="button" class="craft-cat${category === 'capes' ? ' on' : ''}" role="tab" aria-selected="${category === 'capes'}" data-action="craft-cat" data-cat="capes">Capes</button>
    <button type="button" class="craft-cat${category === 'refine' ? ' on' : ''}" role="tab" aria-selected="${category === 'refine'}" data-action="craft-cat" data-cat="refine">Refine</button>
  </div>`;

  let bodyInner = '';
  if (category === 'sets') {
    const modeRow = `<div class="craft-modes" role="group" aria-label="Craft filter">
      <button type="button" class="craft-mode${!missingOnly ? ' on' : ''}" data-action="craft-mode" data-mode="all">Browse set</button>
      <button type="button" class="craft-mode${missingOnly ? ' on' : ''}" data-action="craft-mode" data-mode="missing">Missing only</button>
      ${
        legAvail
          ? `<button type="button" class="craft-mode craft-mode-leg${legendary ? ' on' : ''}" data-action="craft-leg" aria-pressed="${legendary}">Legendary</button>`
          : ''
      }
    </div>`;

    const setTabs =
      sets.length === 0
        ? '<p class="tagline">No sets unlocked yet.</p>'
        : `<div class="craft-set-tabs" role="tablist" aria-label="Gear sets">${sets
            .map((id) => {
              const def = SETS[id];
              const owned = SET_SLOTS.length - missingSlotsForSet(id, g.save.gear, g.save.bag).length;
              const on = id === activeSet ? ' on' : '';
              return `<button type="button" class="craft-set-tab${on}" role="tab" aria-selected="${id === activeSet}" data-action="craft-set" data-id="${id}">
              ${safeImg(itemIcon({ slot: 'chest', icon: def.icon, armorType: at }))}
              <b>${escapeHtml(def.name)}</b>
              <small>${owned}/${SET_SLOTS.length}</small>
            </button>`;
            })
            .join('')}</div>`;

    let slotList = '';
    if (activeSet) {
      const result = g.craftOffersForSet(activeSet, missingOnly, legendary);
      if ('error' in result) {
        slotList = `<p class="tagline">${escapeHtml(result.error)}</p>`;
      } else if (result.length === 0) {
        slotList = `<p class="tagline">${missingOnly ? 'You already own every piece of this set.' : 'No slots.'}</p>`;
      } else {
        const def = SETS[activeSet];
        const rarity = RARITIES[result[0].rarity];
        const plan = g.craftMissingPlan(activeSet, legendary);
        const missingCount = 'error' in plan ? 0 : plan.slots.length;
        const canBatch =
          !('error' in plan) && plan.affordableSlots.length > 0 && missingCount > 0;
        const batchLabel =
          'error' in plan || missingCount === 0
            ? 'Set complete'
            : canBatch
              ? `Craft missing (−${fmt(plan.affordableDust)}${
                  plan.affordableSlots.length < plan.slots.length
                    ? ` · ${plan.affordableSlots.length}/${plan.slots.length}`
                    : ''
                })`
              : `Need ${fmt(plan.totalDust)} dust`;
        slotList = `<div class="craft-set-head">
          <b style="color:${rarity.color}">${escapeHtml(def.name)}</b>
          <span>${escapeHtml(rarity.label)} · Gear Lv.${result[0].gearLevel} · ${escapeHtml(def.favors)}</span>
          <button type="button" class="btn gold craft-missing-btn${canBatch ? '' : ' disabled'}" data-action="craft-missing" data-set="${activeSet}" ${canBatch ? '' : 'aria-disabled="true"'}>${escapeHtml(batchLabel)}</button>
        </div>
        <div class="vendor-list craft-slots">${result
          .map((o) => {
            const ownedLabel =
              o.owned === 'equipped' ? 'Equipped' : o.owned === 'bag' ? 'In bag' : 'Not owned';
            const can = o.affordable;
            const disabled = !can;
            return `<div class="vendor-row craft-row${can ? '' : ' is-dim'}" role="button" tabindex="${disabled ? '-1' : '0'}"
              data-action="craft-piece" data-set="${o.setId}" data-slot="${o.slot}" ${disabled ? 'aria-disabled="true"' : ''}>
              ${safeImg(itemIcon({ slot: o.slot, icon: def.icon, weaponType: wt, armorType: at }))}
              <span><b>${escapeHtml(SLOT_LABEL[o.slot])}</b><small>${ownedLabel}</small></span>
              <b class="price"><i class="dust"></i>${fmt(o.dustCost)}</b>
            </div>`;
          })
          .join('')}</div>`;
      }
    }

    bodyInner = `${modeRow}
      ${setTabs}
      ${slotList}`;
  } else if (category === 'capes') {
    const offers = g.craftCapeOffers();
    const rows =
      offers.length === 0
        ? '<p class="tagline">No class capes.</p>'
        : `<div class="vendor-list craft-slots">${offers
            .map((o) => {
              const ownedLabel =
                o.owned === 'equipped' ? 'Equipped' : o.owned === 'bag' ? 'In bag' : 'Not owned';
              const can = o.affordable;
              const lock = o.unlocked ? '' : ` · Act ${o.minAct}`;
              const rarity = RARITIES[o.rarity];
              return `<div class="vendor-row craft-row craft-cape-row${can ? '' : ' is-dim'}" role="button" tabindex="${can ? '0' : '-1'}"
                data-action="craft-cape" data-cape="${o.capeId}" ${can ? '' : 'aria-disabled="true"'}>
                ${safeImg(itemIcon({ slot: 'cape', capeId: o.capeId, icon: CAPES[o.capeId].icon }))}
                <span><b style="color:${rarity.color}">${escapeHtml(o.name)}</b><small>${ownedLabel}${lock}</small><em class="craft-cape-fx">${escapeHtml(o.effectText)}</em></span>
                <b class="price"><i class="dust"></i>${fmt(o.dustCost)}</b>
              </div>`;
            })
            .join('')}</div>`;
    bodyInner = rows;
  } else {
    const preview = g.dustRefinePreview();
    const over = preview.excess > 0;
    const canRefine = preview.maxCrystals > 0;
    bodyInner = `<div class="craft-refine">
        <div class="row"><span>Soft cap</span><b>${fmt(preview.softCap)}</b></div>
        <div class="row"><span>Excess</span><b><i class="dust"></i> ${fmt(preview.excess)}</b></div>
        <div class="row"><span>Rate</span><b>${preview.dustPerCrystal} dust → 1 crystal</b></div>
        <div class="row"><span>Can refine</span><b>${fmt(preview.maxCrystals)} crystal${preview.maxCrystals === 1 ? '' : 's'}</b></div>
        <button type="button" class="btn gold craft-refine-btn${canRefine ? '' : ' disabled'}" data-action="craft-refine" ${canRefine ? '' : 'aria-disabled="true"'}>
          ${canRefine ? `Refine all excess (−${fmt(preview.maxCrystals * preview.dustPerCrystal)} dust)` : over ? 'Need more excess for 1 crystal' : 'Under soft cap'}
        </button>
      </div>`;
  }

  const reopen = (next: {
    setId?: SetId;
    missingOnly?: boolean;
    legendary?: boolean;
    category?: CraftCategory;
  }) => {
    ctx.closeModal();
    showBlacksmith(ctx, {
      setId: next.setId ?? activeSet,
      missingOnly: next.missingOnly ?? missingOnly,
      legendary: next.legendary ?? legendary,
      category: next.category ?? category,
      hub,
    });
  };

  const el = ctx.openModal(
    `<div class="sheet craft-sheet svc-sheet" aria-labelledby="sheet-title">
      ${sheetHead(hub ? 'Arsenal' : 'Blacksmith')}
      ${hub ? gearHubTabRow('craft') : ''}
      <div class="body">
        ${hub ? '<p class="hub-pane-label">Blacksmith</p>' : ''}
        <div class="row"><span>Your dust</span><b><i class="dust" aria-hidden="true"></i> ${fmt(g.save.dust)}</b></div>
        ${catRow}
        ${bodyInner}
      </div>
      <div class="btns"><button class="btn gold" data-action="close">Close</button></div>
    </div>`,
    { onDismiss: () => ctx.closeModal() },
  );

  // Keep the selected set chip visible in the horizontal strip after reopen.
  queueMicrotask(() => {
    const tabs = el.querySelector('.craft-set-tabs') as HTMLElement | null;
    const on = el.querySelector('.craft-set-tab.on') as HTMLElement | null;
    if (!tabs || !on) return;
    const left = on.offsetLeft - (tabs.clientWidth - on.offsetWidth) / 2;
    tabs.scrollLeft = Math.max(0, left);
  });

  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    const action = t.dataset.action;
    if (action === 'close') {
      ctx.closeModal();
      return;
    }
    if (action === 'gear-hub-tab' && isGearHubTab(t.dataset.tab)) {
      showGearHub(ctx, t.dataset.tab);
      return;
    }
    if (action === 'craft-cat') {
      reopen({ category: t.dataset.cat as CraftCategory });
      return;
    }
    if (action === 'craft-mode') {
      reopen({ missingOnly: t.dataset.mode === 'missing', category: 'sets' });
      return;
    }
    if (action === 'craft-leg') {
      reopen({ legendary: !legendary, category: 'sets' });
      return;
    }
    if (action === 'craft-set') {
      reopen({ setId: t.dataset.id as SetId, category: 'sets' });
      return;
    }
    if (action === 'craft-piece') {
      if (t.getAttribute('aria-disabled') === 'true') return;
      const setId = t.dataset.set as SetId;
      const slot = t.dataset.slot as Item['slot'];
      const err = g.craftSetPiece(setId, slot, legendary);
      if (err) g.toast(err, 'bad');
      else reopen({ setId, category: 'sets' });
      return;
    }
    if (action === 'craft-missing') {
      if (t.getAttribute('aria-disabled') === 'true') return;
      const setId = t.dataset.set as SetId;
      const result = g.craftMissingForSet(setId, legendary);
      if (typeof result === 'string') g.toast(result, 'bad');
      else reopen({ setId, category: 'sets', missingOnly: true });
      return;
    }
    if (action === 'craft-cape') {
      if (t.getAttribute('aria-disabled') === 'true') return;
      const capeId = t.dataset.cape as CapeId;
      const err = g.craftCape(capeId);
      if (err) g.toast(err, 'bad');
      else reopen({ category: 'capes' });
      return;
    }
    if (action === 'craft-refine') {
      if (t.getAttribute('aria-disabled') === 'true') return;
      const result = g.refineExcessDust();
      if (typeof result === 'string') g.toast(result, 'bad');
      else reopen({ category: 'refine' });
    }
  });
}

/** Compact DPS board HTML — shared by Act last-fight + PvP breakdown. */
export function fightDpsBoardHtml(board: PvpDpsEntry[]): string {
  if (!board.length) return '';
  const maxDmg = Math.max(1, ...board.map((e) => e.damage));
  const rows = board
    .map((e) => {
      const pct = Math.round((e.damage / maxDmg) * 100);
      const side = e.team === 'ally' ? 'ally' : 'foe';
      const tag = e.rank === 1 ? ' #1' : e.isPlayer ? ' you' : '';
      return `<div class="pvp-dps-row ${side}${e.rank === 1 ? ' top' : ''}${e.isPlayer ? ' you' : ''}">
        <span class="pvp-dps-rank">${e.rank}</span>
        <span class="pvp-dps-name">${escapeHtml(e.name)}<small>${escapeHtml(e.heroClass)}${tag}</small></span>
        <span class="pvp-dps-bar"><i style="width:${pct}%"></i></span>
        <span class="pvp-dps-val">${fmt(e.damage)}</span>
      </div>`;
    })
    .join('');
  return `<h3>Damage dealt</h3><div class="pvp-dps-board">${rows}</div>`;
}

/** KO strip from FightSummary — elites/bosses first, then recent downs (max 8). */
export function fightKoStripHtml(fight: FightSummary): string {
  const notable = fight.koOrder.filter((k) => k.role === 'boss' || k.role === 'elite' || k.side === 'ally');
  const rest = fight.koOrder.filter((k) => !notable.includes(k));
  const picks = [...notable, ...rest.slice(-Math.max(0, 8 - notable.length))].slice(0, 8);
  if (!picks.length) return '';
  const chips = picks
    .map((k) => {
      const label = k.role === 'boss' ? 'boss' : k.role === 'elite' ? 'elite' : k.side === 'ally' ? 'down' : 'fallen';
      return `<div class="replay-chip kill ${k.side}" title="${escapeHtml(k.name)}">
        <b>${escapeHtml(k.name)}</b><span>${label}</span><i>${k.time.toFixed(1)}s</i>
      </div>`;
    })
    .join('');
  return `<h3>KO order</h3><div class="replay-strip">${chips}</div>`;
}

/** Loot / set-piece row for last-fight summary (display only). */
export function fightLootHtml(ctx: UIContext, loot: Item[]): string {
  if (!loot.length) return '';
  const g = ctx.game;
  const highlights = loot.map((it) =>
    lootCompareHighlight(g.save.level, g.save.gear, it, g.save.heroClass, g.save.loadout),
  );
  const sets = loot.filter((it) => it.setId).length;
  const cells = loot.map((it, i) => slotHtml(it, { bisBadge: highlights[i]!.badge })).join('');
  return `<h3>Drops${sets ? ` · ${sets} set` : ''}</h3>
    <div class="loot-row fight-loot-row">${cells}</div>`;
}

/** First-viewport fight summary block: meta + KO + DPS (+ optional loot). */
export function fightSummaryBodyHtml(ctx: UIContext, fight: FightSummary, opts?: { showLoot?: boolean }): string {
  const deathLabel =
    fight.kind === 'pvp'
      ? `${fight.deaths} KOs`
      : fight.deaths
        ? `${fight.deaths} ${fight.deaths === 1 ? 'death' : 'deaths'}`
        : '0 deaths';
  const dur =
    fight.duration > 0 ? `<div class="row"><span>Duration</span><b>${fight.duration}s</b></div>` : '';
  const deathsRow = `<div class="row"><span>${fight.kind === 'pvp' ? 'Falls' : 'Lives spent'}</span><b>${deathLabel}</b></div>`;
  const tokens =
    fight.tokens != null
      ? `<div class="row"><span>Clan Tokens</span><b>+${fight.tokens}</b></div>`
      : '';
  const showLoot = opts?.showLoot !== false;
  return `<div class="fight-summary">
    ${dur}
    ${deathsRow}
    ${tokens}
    ${fightKoStripHtml(fight)}
    ${fightDpsBoardHtml(fight.dpsBoard)}
    ${showLoot ? fightLootHtml(ctx, fight.loot) : ''}
  </div>`;
}

/** Reopen the most recent fight summary from Camp. */
export function showLastFight(ctx: UIContext): void {
  const fight = ctx.game.lastFight;
  if (!fight) {
    ctx.game.toast('No fight recorded yet', 'info');
    return;
  }
  const el = ctx.openModal(
    `<div class="sheet fight-sheet">
      <h2>Last fight</h2>
      <div class="body">
        <p class="fight-headline">${escapeHtml(fight.title)}${fight.success ? '' : ' · failed'}</p>
        ${fight.note ? `<p class="tagline">${escapeHtml(fight.note)}</p>` : ''}
        ${fightSummaryBodyHtml(ctx, fight)}
      </div>
      <div class="btns"><button class="btn gold" data-action="close">OK</button></div>
    </div>`,
    {},
  );
  el.addEventListener('click', (ev) => {
    if ((ev.target as HTMLElement).closest('[data-action="close"]')) ctx.closeModal();
  });
}

export function showPvpResult(ctx: UIContext, result: PvpResult, tokens: number): void {
  const row = (f: { name: string; heroClass: HeroClass; hp: number; maxHp: number; isAi: boolean }) =>
    `<div class="pvp-f"><b>${f.heroClass}</b><span>${f.isAi ? '<span class="ai-pill">AI</span> ' : '<span class="ai-pill you">YOU</span> '}${escapeHtml(f.name)}</span><i>${f.hp}/${f.maxHp}</i></div>`;
  const ally = result.allyTeam.map(row).join('');
  const enemy = result.enemyTeam.map(row).join('');
  const fight = ctx.game.lastFight?.kind === 'pvp' ? ctx.game.lastFight : null;
  const g = ctx.game;
  /** Scored-win chest may auto-claim ~2s after this sheet; loss / unscored / already claimed → false. */
  const expectChest = result.won && g.hasPendingClanChest();
  const stripEvents = result.log.filter((e) => e.t === 'skill' || e.t === 'kill');
  const strip = stripEvents
    .map((e) => {
      const side = e.team === 'enemy' ? 'foe' : 'ally';
      if (e.t === 'kill') {
        return `<div class="replay-chip kill ${side}" title="${escapeHtml(e.text)}">
          <b>${escapeHtml(e.target ?? '?')}</b><span>fallen</span><i>${e.time.toFixed(1)}s</i>
        </div>`;
      }
      return `<div class="replay-chip skill ${side}" title="${escapeHtml(e.text)}">
        <b>${escapeHtml(e.actor ?? '?')}</b><span>${escapeHtml(e.skillName ?? 'skill')}</span><i>${e.dmg ?? ''}${e.crit ? '!' : ''}</i>
      </div>`;
    })
    .join('');
  const log = result.log
    .filter((e) => e.t === 'kill' || e.t === 'end' || e.t === 'skill')
    .slice(-10)
    .map((e) => `<div class="row"><span>${escapeHtml(e.text)}</span></div>`)
    .join('');
  const tier = CLAN_BRACKET_LABEL[result.bracket] ?? result.bracket;
  const allyMvp = result.mvp ?? result.dpsBoard.find((e) => e.team === 'ally' && e.damage > 0) ?? null;
  const enemyMvp =
    result.enemyMvp ?? result.dpsBoard.find((e) => e.team === 'enemy' && e.damage > 0) ?? null;
  const portraitUrls = battleResultImageUrls(
    [allyMvp?.heroClass, enemyMvp?.heroClass, ...result.dpsBoard.map((e) => e.heroClass)].filter(
      (c): c is HeroClass => !!c,
    ),
    asset('bg/bg-clan-arena.jpg'),
  );
  // Open the sheet only after portraits have settled (or a short cap), so the
  // first paint uses a decoded image or the retry URL — never a cancelled fetch.
  void Promise.race([
    preloadImages(portraitUrls),
    new Promise<void>((resolve) => setTimeout(resolve, 4000)),
  ]).then(() => {
  const arenaMvpCard = (entry: PvpDpsEntry | null, side: 'ally' | 'enemy') => {
    if (!entry) {
      return `<div class="pvp-arena-mvp ${side} empty" aria-hidden="true"></div>`;
    }
    const who = entry.isPlayer ? 'you' : entry.isAi ? 'AI' : entry.heroClass;
    return `<div class="pvp-arena-mvp ${side}" role="status">
      <div class="pvp-arena-mvp-face" style="${portraitFallbackStyle(entry.heroClass)}">
        ${portraitImg(entry.heroClass)}
      </div>
      <div class="pvp-arena-mvp-meta">
        <span class="pvp-arena-mvp-tag">MVP</span>
        <b>${escapeHtml(entry.name)}</b>
        <span class="pvp-arena-mvp-who">${escapeHtml(who)}</span>
        <span class="pvp-arena-mvp-stats"><i>DPS ${fmt(entry.dps)}</i><i>GS ${fmt(entry.cp)}</i></span>
      </div>
    </div>`;
  };
  const lootButtons = expectChest
    ? `<button class="btn stone" data-action="pvp-chest-salvage" disabled aria-disabled="true">Salvage Non-Upgrades</button>
       <button class="btn gold" data-action="pvp-chest-review" disabled aria-disabled="true">Review Gear</button>`
    : `<button class="btn gold" data-action="close">OK</button>`;
  let prize: Item | null = null;
  let chestReel: ReturnType<typeof mountDungeonChestReel> | null = null;
  let autoroll: ClanChestAutorollHandle | null = null;
  const teardownChest = () => {
    autoroll?.cancel();
    autoroll = null;
    chestReel?.destroy();
    chestReel = null;
  };
  const el = ctx.openModal(
    `<div class="sheet pvp-sheet">
      <h2>${result.won ? 'Clan Victory' : 'Clan Defeat'}</h2>
      <div class="body">
        <div class="pvp-chest-host"></div>
        <div class="pvp-arena" style="background-image:${cssImageUrl(asset('bg/bg-clan-arena.jpg'))}">
          <div class="pvp-arena-mvps">
            ${arenaMvpCard(allyMvp, 'ally')}
            ${arenaMvpCard(enemyMvp, 'enemy')}
          </div>
        </div>
        <div class="clan-bracket-card"><span class="clan-bracket-pill ${result.bracket}">${escapeHtml(tier)}</span><div><b>Team CP ${fmt(result.teamCp)}</b><span>${result.challengeUp ? 'Challenge-up match' : 'Bracket match'} · ${escapeHtml(result.matchBandLabel)}</span></div></div>
        <div class="row"><span>Score</span><b>${result.allyKills} – ${result.enemyKills}${result.timedOut ? ' (timeout)' : ''}</b></div>
        <div class="row"><span>Duration</span><b>${result.duration}s</b></div>
        <div class="row"><span>Clan Tokens</span><b>+${tokens}</b></div>
        ${fight ? fightKoStripHtml(fight) : ''}
        ${fightDpsBoardHtml(result.dpsBoard)}
        <div class="pvp-teams"><div><h3>Your clan</h3>${ally}</div><div><h3>Rivals</h3>${enemy}</div></div>
        <h3>Replay strip</h3>
        <div class="replay-strip">${strip || '<span class="tagline">No casts recorded.</span>'}</div>
        <div class="body-scroll">${log}</div>
      </div>
      <div class="btns">${lootButtons}</div>
    </div>`,
    {
      onClose: () => teardownChest(),
    },
  );
  const btns = el.querySelector('.btns') as HTMLElement | null;
  const chestHost = el.querySelector('.pvp-chest-host') as HTMLElement | null;
  const unlockChestActions = () => {
    for (const btn of el.querySelectorAll<HTMLButtonElement>(
      '[data-action="pvp-chest-salvage"], [data-action="pvp-chest-review"]',
    )) {
      btn.disabled = false;
      btn.removeAttribute('aria-disabled');
    }
  };
  const showOkOnly = () => {
    if (btns) btns.innerHTML = `<button class="btn gold" data-action="close">OK</button>`;
  };
  const mountPrizeReel = (item: Item) => {
    prize = item;
    if (g.skipLootReveal) {
      unlockChestActions();
      return;
    }
    if (!chestHost) {
      unlockChestActions();
      return;
    }
    chestHost.innerHTML = clanChestReelHtml(item);
    const host = chestHost.querySelector('.dungeon-chest') as HTMLElement | null;
    if (!host) {
      unlockChestActions();
      return;
    }
    chestReel = mountDungeonChestReel(host, {
      loot: [item],
      prize: item,
      sweep: false,
      instant: prefersReducedMotion(),
      heroClass: g.save.heroClass,
      muted: g.muted,
      haptics: g.haptics,
      onLanded: () => unlockChestActions(),
    });
  };
  if (expectChest) {
    autoroll = scheduleClanChestAutoroll({
      claim: () => g.claimPendingClanChest(),
      onPrize: (item) => mountPrizeReel(item),
      onEmpty: () => showOkOnly(),
      onOrphaned: (item) => g.queueLoot([item], false),
    });
  }
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    if (t instanceof HTMLButtonElement && t.disabled) return;
    if (t.dataset.action === 'chest-skip') {
      chestReel?.skip();
      return;
    }
    if (t.dataset.action === 'close') {
      teardownChest();
      ctx.closeModal();
      return;
    }
    if (t.dataset.action === 'pvp-chest-review' && prize) {
      teardownChest();
      ctx.closeModal();
      g.queueLoot([prize], false);
      return;
    }
    if (t.dataset.action === 'pvp-chest-salvage' && prize) {
      teardownChest();
      ctx.closeModal();
      g.queueLoot([prize], true);
    }
  });
  });
}

/** Dismissible release notes — once per APP_CONTENT_VERSION (stored on save). */
export function showWhatsNew(ctx: UIContext): void {
  const g = ctx.game;
  if (!g.shouldShowWhatsNew()) return;
  const bullets = WHATS_NEW.bullets
    .map((b) => `<li>${escapeHtml(b)}</li>`)
    .join('');
  const el = ctx.openModal(
    `<div class="sheet tutorial-sheet whats-new-sheet">
      <h2>${escapeHtml(WHATS_NEW.title)}</h2>
      <div class="body">
        <ul class="whats-new-list">${bullets}</ul>
      </div>
      <div class="btns">
        <button class="btn gold" data-action="whats-new-ok">Close</button>
      </div>
    </div>`,
    {
      className: 'tutorial-dim',
      onDismiss: () => {
        g.dismissWhatsNew();
        ctx.closeModal();
      },
    },
  );
  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    if (t.dataset.action === 'whats-new-ok') {
      g.dismissWhatsNew();
      ctx.closeModal();
    }
  });
}

export function maybeShowWhatsNew(ctx: UIContext): void {
  if (!ctx.game.shouldShowWhatsNew() || ctx.modalOpen) return;
  setTimeout(() => {
    if (!ctx.modalOpen) showWhatsNew(ctx);
  }, 400);
}

export function showResult(ctx: UIContext, r: RunResult): void {
  const g = ctx.game;
  let body = '';
  let buttons = '';
  let chestPrize: Item | null = null;
  let chestSweep = false;
  const fightBlock = r.fight
    ? fightSummaryBodyHtml(ctx, r.fight, {
        // Dungeon already lists loot in the spoils section; avoid duplicating the row.
        showLoot: r.kind !== 'dungeon',
      })
    : '';
  if (r.kind === 'clanRaid') {
    const seals = r.ascendedSeals ?? 0;
    const frags = r.ascendedSealFragments ?? 0;
    body = `<p>${r.success ? 'Raid boss defeated!' : escapeHtml(r.note ?? '')}</p>
      <div class="row"><span>XP gained</span><b>${fmt(r.xp)}</b></div>
      ${seals ? `<div class="row"><span>Ascended Seals</span><b>+${seals}</b></div>` : ''}
      ${frags ? `<div class="row"><span>Seal Fragments</span><b>+${frags}</b></div>` : ''}
      <div class="row"><span>Seals owned</span><b>${g.save.ascendedSeals}</b></div>
      ${r.success && r.note ? `<p>${escapeHtml(r.note)}</p>` : ''}
      <p class="menu-note">Seals only.</p>
      ${fightBlock}`;
    buttons = `<button class="btn gold" data-action="res-ok">OK</button>`;
  } else if (r.kind === 'dungeon') {
    const highlights = r.loot.map((it) =>
      lootCompareHighlight(g.save.level, g.save.gear, it, g.save.heroClass, g.save.loadout),
    );
    const cells = r.loot
      .map((it, i) => slotHtml(it, { bisBadge: highlights[i]!.badge }))
      .join('');
    const upgrades = highlights.filter((h) => h.upgrade).length;
    const showChest = shouldShowDungeonChest({
      kind: r.kind,
      success: r.success,
      loot: r.loot,
      quiet: !!r.skipChestReveal,
      skipLootReveal: g.skipLootReveal,
      sweep: !!r.sweep,
    });
    chestPrize = showChest ? pickDungeonChestPrize(r.loot) : null;
    chestSweep = !!r.sweep;
    const chestBlock = chestPrize ? dungeonChestReelHtml(chestPrize, chestSweep) : '';
    const rolls = r.lootRolls ?? [];
    const rollBlock = rolls.length
      ? `<div class="keep-rolls">${rolls
          .map((row) => {
            const verdict = row.kept ? 'Keep' : 'Lost';
            return `<div class="keep-roll ${row.kept ? 'kept' : 'lost'}"><span>${escapeHtml(row.item.name)}</span><b>${row.roll}</b><em>${verdict}</em></div>`;
          })
          .join('')}</div>`
      : '';
    body = `${chestBlock}
      <p>${r.success ? (r.loot.length ? 'Spoils:' : 'Boss defeated!') : escapeHtml(r.note ?? '')}</p>
      ${r.success && r.note && rolls.length ? `<p>${escapeHtml(r.note)}</p>` : ''}
      <div class="row"><span>XP gained</span><b>${fmt(r.xp)}</b></div>
      <div class="row"><span>Gear found</span><b>${rolls.length || r.loot.length}</b></div>
      ${rolls.length ? `<div class="row"><span>Kept</span><b>${r.loot.length}</b></div>` : ''}
      ${upgrades ? `<div class="row"><span>BiS upgrades</span><b class="bis-count">${upgrades}</b></div>` : ''}
      ${rollBlock}
      ${r.loot.length ? `<div class="loot-row">${cells}</div>` : ''}
      ${r.success && r.note && !rolls.length ? `<p>${escapeHtml(r.note)}</p>` : ''}
      ${fightBlock}`;
    buttons = r.loot.length
      ? `<button class="btn stone" data-action="res-salvage"${chestPrize ? ' disabled aria-disabled="true"' : ''}>Salvage Non-Upgrades</button>
         <button class="btn gold" data-action="res-review"${chestPrize ? ' disabled aria-disabled="true"' : ''}>Review Gear</button>`
      : `<button class="btn gold" data-action="res-ok">OK</button>`;
  } else if (r.kind === 'stageFailed') {
    const your = r.yourCp ?? g.cp;
    const rec = r.recCp ?? your;
    const low = your < rec;
    body = `<p>${escapeHtml(r.note ?? '')}</p>
      <div class="cp-tension ${low ? 'low' : 'ok'}">
        <div class="row"><span>Your CP</span><b>${fmt(your)}</b></div>
        <div class="row"><span>Stage rec. CP</span><b>${fmt(rec)}</b></div>
        <div class="row"><span>Delta</span><b class="${low ? 'bad' : 'good'}">${low ? '' : '+'}${fmt(your - rec)}</b></div>
      </div>
      ${r.farmHint ? `<p class="farm-nudge">${escapeHtml(r.farmHint)}</p>` : ''}
      ${fightBlock}`;
    buttons = `<button class="btn stone" data-action="res-farm">Farm Dungeon</button>
      <button class="btn gold" data-action="res-retry">Retry Stage</button>`;
  } else if (r.kind === 'stageClear') {
    body = `<p class="tagline">Stage cleared.</p>${fightBlock}`;
    buttons = `<button class="btn gold" data-action="res-push">Push</button>
      <button class="btn stone" data-action="res-camp">Camp</button>`;
  } else {
    body = `<p>${escapeHtml(r.note ?? '')}</p>${fightBlock}`;
    buttons = `<button class="btn gold" data-action="res-ok">${r.kind === 'actClear' ? 'Onward' : 'Back to Camp'}</button>`;
  }
  const sheetClass = r.kind === 'stageClear' ? 'sheet fight-sheet' : 'sheet';
  const el = ctx.openModal(
    `<div class="${sheetClass}"><h2>${escapeHtml(r.title)}</h2><div class="body">${body}</div><div class="btns">${buttons}</div></div>`,
    r.kind === 'stageClear'
      ? {
          onDismiss: () => {
            if (g.inBattle && !g.save.settings.repeatStage) g.retreat();
            ctx.closeModal();
          },
        }
      : {},
  );

  let chestReel: ReturnType<typeof mountDungeonChestReel> | null = null;
  const unlockLootActions = () => {
    for (const btn of el.querySelectorAll<HTMLButtonElement>('[data-action="res-salvage"], [data-action="res-review"]')) {
      btn.disabled = false;
      btn.removeAttribute('aria-disabled');
    }
  };
  if (chestPrize) {
    const host = el.querySelector('.dungeon-chest') as HTMLElement | null;
    if (host) {
      chestReel = mountDungeonChestReel(host, {
        loot: r.loot,
        prize: chestPrize,
        sweep: chestSweep,
        heroClass: g.save.heroClass,
        muted: g.muted,
        haptics: g.haptics,
        onLanded: () => unlockLootActions(),
      });
    } else {
      unlockLootActions();
    }
  }

  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    if (t instanceof HTMLButtonElement && t.disabled) return;
    switch (t.dataset.action) {
      case 'chest-skip':
        chestReel?.skip();
        break;
      case 'res-ok':
        chestReel?.destroy();
        ctx.closeModal();
        break;
      case 'res-push':
        ctx.closeModal();
        if (!g.inBattle) {
          void ctx.ensureStage().then(() => {
            g.startBattle();
            ctx.setTab('camp');
          });
        }
        break;
      case 'res-camp':
        if (g.inBattle) g.retreat();
        ctx.closeModal();
        ctx.setTab('camp');
        break;
      case 'res-farm':
        ctx.closeModal();
        ctx.setTab('adventure');
        break;
      case 'res-retry':
        ctx.closeModal();
        ctx.setTab('camp');
        void ctx.ensureStage().then(() => g.startBattle());
        break;
      case 'res-review':
        chestReel?.destroy();
        ctx.closeModal();
        g.queueLoot(r.loot, false);
        break;
      case 'res-salvage':
        chestReel?.destroy();
        ctx.closeModal();
        g.queueLoot(r.loot, true);
        break;
      default:
        break;
    }
  });
}

/**
 * Condensed Arsenal hub — Loadouts / Craft / Sets in one sheet (simplified menus).
 * When simplified menus are off, opens the legacy Loadouts sheet.
 */
export function showGearHub(ctx: UIContext, tab: GearHubTab = 'loadouts'): void {
  if (ctx.modalOpen) ctx.closeModal();
  if (!ctx.game.simplifiedMenus) {
    if (tab === 'craft') showBlacksmith(ctx);
    else if (tab === 'sets') showSetProgress(ctx);
    else showGearLoadouts(ctx);
    return;
  }
  if (tab === 'craft') showBlacksmith(ctx, { hub: true });
  else if (tab === 'sets') showSetProgress(ctx, { hub: true });
  else showGearLoadouts(ctx, { hub: true });
}

/**
 * Gear loadout presets — save 3 named kits, one-tap swap before Act / PvP.
 * Sheet matches Blacksmith (vendor rows, no card wall).
 */
export function showGearLoadouts(ctx: UIContext, opts: { hub?: boolean } = {}): void {
  const g = ctx.game;
  const hub = !!opts.hub && g.simplifiedMenus;
  const active = g.activeGearPresetIndex();
  const presets = g.gearPresets;

  const rows = presets
    .map((preset, i) => {
      const name = preset?.name ?? defaultGearPresetName(i);
      if (!preset) {
        return `<div class="vendor-row loadout-row loadout-row-filled empty" data-slot="${i}">
          <div class="loadout-head">
            <b>${escapeHtml(name)}</b>
            <small>Empty</small>
          </div>
          <div class="loadout-actions loadout-actions-one">
            <button type="button" class="btn stone loadout-btn" data-action="loadout-save" data-i="${i}">Save</button>
          </div>
        </div>`;
      }
      const sum = g.gearPresetSummary(i)!;
      const on = i === active ? ' on' : '';
      const meta =
        sum.missing > 0
          ? `${sum.ready}/${sum.pieces} ready · ${sum.missing} missing`
          : `${sum.pieces} pieces · ready`;
      return `<div class="vendor-row loadout-row loadout-row-filled${on}" data-slot="${i}">
        <div class="loadout-head">
          <b>${escapeHtml(preset.name)}</b>
          <small>${escapeHtml(meta)}${i === active ? ' · equipped' : ''}</small>
        </div>
        <div class="loadout-actions">
          <button type="button" class="btn gold loadout-btn" data-action="loadout-apply" data-i="${i}">Equip</button>
          <button type="button" class="btn stone loadout-btn" data-action="loadout-save" data-i="${i}">Overwrite</button>
          <button type="button" class="btn tan loadout-btn" data-action="loadout-rename" data-i="${i}">Rename</button>
          <button type="button" class="btn stone loadout-btn" data-action="loadout-clear" data-i="${i}">Clear</button>
        </div>
      </div>`;
    })
    .join('');

  const quick = presets
    .map((preset, i) => {
      if (!preset) return '';
      const on = i === active ? ' on' : '';
      return `<button type="button" class="craft-mode${on}" data-action="loadout-apply" data-i="${i}">${escapeHtml(preset.name)}</button>`;
    })
    .filter(Boolean)
    .join('');

  const el = ctx.openModal(
    `<div class="sheet craft-sheet loadout-sheet svc-sheet" aria-labelledby="sheet-title">
      ${sheetHead(hub ? 'Arsenal' : 'Gear Loadouts')}
      ${hub ? gearHubTabRow('loadouts') : ''}
      <div class="body">
        ${hub ? '<p class="hub-pane-label">Gear loadouts</p>' : ''}
        ${quick ? `<div class="craft-modes loadout-quick" role="group" aria-label="Quick equip">${quick}</div>` : ''}
        <div class="vendor-list craft-slots">${rows}</div>
      </div>
      <div class="btns"><button class="btn gold" data-action="close">Close</button></div>
    </div>`,
    { onDismiss: () => ctx.closeModal() },
  );

  const reopen = () => {
    ctx.closeModal();
    showGearLoadouts(ctx, { hub });
  };

  el.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
    if (!t) return;
    const action = t.dataset.action;
    const i = Number(t.dataset.i);
    if (action === 'close') {
      ctx.closeModal();
      return;
    }
    if (action === 'gear-hub-tab' && isGearHubTab(t.dataset.tab)) {
      showGearHub(ctx, t.dataset.tab);
      return;
    }
    if (action === 'loadout-save' && Number.isFinite(i)) {
      const err = g.saveGearPreset(i);
      if (err) g.toast(err, 'bad');
      else reopen();
      return;
    }
    if (action === 'loadout-apply' && Number.isFinite(i)) {
      g.applyGearPreset(i);
      reopen();
      return;
    }
    if (action === 'loadout-clear' && Number.isFinite(i)) {
      g.clearGearPreset(i);
      reopen();
      return;
    }
    if (action === 'loadout-rename' && Number.isFinite(i)) {
      const cur = g.gearPresets[i]?.name ?? defaultGearPresetName(i);
      const next = window.prompt('Loadout name', cur);
      if (next == null) return;
      const err = g.renameGearPreset(i, next);
      if (err) g.toast(err, 'bad');
      else reopen();
    }
  });
}

/** Live Raid duel queue → accept → race/raid reports → result. */
export function showRaidDuelQueue(ctx: UIContext): void {
  const g = ctx.game;
  const gate = g.raidDuelGate();
  if (!gate.ok) {
    g.toast(gate.hint, 'bad');
    return;
  }
  let closed = false;
  let matchId = '';
  let pollTimer = 0;
  let phase: 'queue' | 'accept' | 'race' | 'raid' | 'done' = 'queue';
  let opponentName = 'Opponent';
  let opponentCp = 0;

  const paint = (body: string, btns: string) =>
    `<div class="sheet clan-sheet raid-duel-sheet">
      <h2>Raid duel</h2>
      <div class="body">${body}</div>
      <div class="btns">${btns}</div>
    </div>`;

  const stop = () => {
    closed = true;
    if (pollTimer) window.clearInterval(pollTimer);
    pollTimer = 0;
    document.removeEventListener('click', onClick, true);
  };

  const leave = () => {
    if (closed) return;
    stop();
    void g.cancelRaidDuel();
    ctx.closeModal();
  };

  const open = (html: string, onDismiss: () => void = leave) => {
    ctx.openModal(html, { onDismiss, className: 'raid-duel-dim' });
  };

  let opponentUserId = '';
  const foe = (name?: string | null, userId?: string | null) =>
    raidDuelOpponentLabel(name || opponentName, [matchId, userId || opponentUserId]);

  const showResult = (payload: Record<string, unknown>) => {
    stop();
    phase = 'done';
    g.applyRaidDuelEconomy(payload);
    void g.ackRaidDuelPurse();
    const match = payload.match as
      | {
          winnerUserId?: string | null;
          yourScore?: number | null;
          opponentScore?: number | null;
          opponent?: { name?: string; userId?: string };
          result?: {
            aRace?: number;
            bRace?: number;
            aRaid?: number;
            bRaid?: number;
          };
        }
      | undefined;
    const payout = payload.payout as
      | { stakeToWinner?: number; systemPaid?: number; burn?: number; refunded?: boolean }
      | undefined;
    const voided = payload.status === 'void' || (!match?.winnerUserId && !!payout?.refunded);
    const title = voided
      ? 'Duel void'
      : match?.winnerUserId
        ? 'Duel resolved'
        : 'Raid duel';
    const vs = foe(match?.opponent?.name, match?.opponent?.userId);
    const lines = [
      `vs ${escapeHtml(vs)}`,
      `Race + Raid · ${fmt(match?.yourScore ?? 0)} – ${fmt(match?.opponentScore ?? 0)}`,
      payout?.refunded
        ? voided
          ? 'Escrow refunded'
          : 'Escrow refunded · no stake transfer'
        : `Stake +${fmt(payout?.stakeToWinner ?? 0)} · Purse +${fmt(payout?.systemPaid ?? 0)} · Burn ${fmt(payout?.burn ?? 0)}`,
      `Purse ${fmt(g.save.gold)}`,
    ]
      .filter(Boolean)
      .join('<br>');
    open(
      paint(
        `<p class="tagline"><b>${escapeHtml(title)}</b><br>${lines}</p>`,
        `<button type="button" class="btn gold" data-action="raid-duel-done">Done</button>`,
      ),
      () => {
        ctx.closeModal();
        ctx.render();
      },
    );
  };

  const runPhases = async (id: string) => {
    // Phase A — race the shared Ascended-tier gauntlet (same seed as opponent).
    phase = 'race';
    open(
      paint(
        `<p class="tagline"><b>Phase 1 · Race the boss gauntlet</b><br>Same three Ascended nodes as ${escapeHtml(foe())}. Your class kit, gear, and CP decide the clear.</p>`,
        `<button type="button" class="btn tan" data-action="raid-duel-forfeit">Forfeit</button>`,
      ),
    );
    await new Promise((r) => setTimeout(r, 1100));
    if (closed) return;
    let res = await g.reportRaidDuelPhase(id, 'race');
    if (closed) return;
    if (!res.ok) {
      g.toast(res.hint || res.error, 'bad');
      leave();
      return;
    }
    // Phase B — raid their locked dungeon kit as a solo boss.
    phase = 'raid';
    open(
      paint(
        `<p class="tagline"><b>Phase 2 · Raid their dungeon</b><br>Assault ${escapeHtml(foe())}’s locked kit (CP ${fmt(opponentCp)}) as the dungeon boss. Server verifies the finish.</p>`,
        `<button type="button" class="btn tan" data-action="raid-duel-forfeit">Forfeit</button>`,
      ),
    );
    await new Promise((r) => setTimeout(r, 1300));
    if (closed) return;
    res = await g.reportRaidDuelPhase(id, 'raid');
    if (closed) return;
    if (!res.ok) {
      g.toast(res.hint || res.error, 'bad');
      leave();
      return;
    }
    if (res.status === 'settled' || res.status === 'void') {
      showResult(res as unknown as Record<string, unknown>);
      return;
    }
    open(
      paint(
        `<p class="tagline"><b>Waiting on ${escapeHtml(foe())}</b><br>Your race + raid are locked. Settle when they finish.</p>`,
        `<button type="button" class="btn tan" data-action="raid-duel-forfeit">Forfeit</button>`,
      ),
    );
    pollTimer = window.setInterval(() => {
      void (async () => {
        const st = await g.raidDuelStatus(id);
        if (!st.ok || closed) return;
        if (st.status === 'settled' || st.status === 'void') {
          showResult(st as unknown as Record<string, unknown>);
        }
      })();
    }, 2500);
  };

  const showAccept = (name: string, cp: number, stake: number, userId = '') => {
    opponentUserId = userId;
    opponentName = raidDuelOpponentLabel(name, [matchId, userId]);
    opponentCp = cp;
    phase = 'accept';
    open(
      paint(
        `<p class="tagline">Matched vs <b>${escapeHtml(opponentName)}</b><br>CP ${fmt(cp)} · Stake ${fmt(stake)}<br><small>Race their gauntlet, then raid their dungeon.</small></p>`,
        `<button type="button" class="btn gold" data-action="raid-duel-accept">Accept</button>
         <button type="button" class="btn tan" data-action="raid-duel-forfeit">Decline</button>`,
      ),
    );
  };

  const onClick = (ev: MouseEvent) => {
    if (closed) return;
    const t = (ev.target as HTMLElement | null)?.closest?.('[data-action]') as HTMLElement | null;
    if (!t || !t.closest('.raid-duel-sheet')) return;
    const action = t.dataset.action;
    if (action === 'raid-duel-cancel') {
      leave();
      return;
    }
    if (action === 'raid-duel-done') {
      stop();
      ctx.closeModal();
      ctx.render();
      return;
    }
    if (action === 'raid-duel-accept' && matchId) {
      void (async () => {
        const acc = await g.acceptRaidDuel(matchId);
        if (!acc.ok) {
          g.toast(acc.hint || acc.error, 'bad');
          leave();
          return;
        }
        const m = acc.match as
          | { accepted?: { you: boolean; opponent: boolean }; status?: string }
          | undefined;
        if (m?.status === 'active' || (m?.accepted?.you && m?.accepted?.opponent)) {
          await runPhases(matchId);
          return;
        }
        open(
          paint(
            `<p class="tagline">Accepted · waiting for ${escapeHtml(foe())}…</p>`,
            `<button type="button" class="btn tan" data-action="raid-duel-forfeit">Forfeit</button>`,
          ),
        );
        pollTimer = window.setInterval(() => {
          void (async () => {
            const st = await g.raidDuelStatus(matchId);
            if (!st.ok || closed) return;
            if (st.status === 'settled' || st.status === 'void') {
              if (pollTimer) window.clearInterval(pollTimer);
              pollTimer = 0;
              showResult(st as unknown as Record<string, unknown>);
              return;
            }
            const mm = st.match as
              | { status?: string; accepted?: { opponent: boolean } }
              | undefined;
            if (mm?.status === 'active' || mm?.accepted?.opponent) {
              if (pollTimer) window.clearInterval(pollTimer);
              pollTimer = 0;
              await runPhases(matchId);
            }
          })();
        }, 2000);
      })();
      return;
    }
    if ((action === 'raid-duel-forfeit' || action === 'raid-duel-decline') && matchId) {
      void (async () => {
        const res = await g.forfeitRaidDuel(matchId);
        if (res.ok) showResult(res as unknown as Record<string, unknown>);
        else leave();
      })();
    }
  };

  document.addEventListener('click', onClick, true);

  open(
    paint(
      `<p class="tagline">Stake ${fmt(gate.stakePreview)} gold · searching…</p>`,
      `<button type="button" class="btn tan" data-action="raid-duel-cancel">Leave queue</button>`,
    ),
  );

  void (async () => {
    const queued = await g.queueRaidDuel();
    if (closed) return;
    if (!queued.ok) {
      g.toast(queued.error, 'bad');
      leave();
      return;
    }
    if (queued.status === 'matched' && queued.match) {
      matchId = queued.match.matchId;
      showAccept(
        queued.match.opponent.name,
        queued.match.opponent.cp,
        queued.match.yourEscrow || gate.stakePreview,
        queued.match.opponent.userId,
      );
      return;
    }
    pollTimer = window.setInterval(() => {
      void (async () => {
        if (closed || phase !== 'queue') return;
        const polled = await g.pollRaidDuel();
        if (!polled.ok) return;
        if (polled.status === 'cancelled' || polled.status === 'idle') {
          g.toast('No opponent found.', 'info');
          leave();
          return;
        }
        if (polled.status === 'matched' && polled.match) {
          if (pollTimer) window.clearInterval(pollTimer);
          pollTimer = 0;
          matchId = (polled.match as { matchId: string }).matchId;
          const m = polled.match as {
            matchId: string;
            opponent: { name: string; cp: number; userId?: string };
            yourEscrow: number;
          };
          showAccept(
            m.opponent.name,
            m.opponent.cp,
            m.yourEscrow || gate.stakePreview,
            m.opponent.userId,
          );
        }
      })();
    }, 1500);
  })();
}
