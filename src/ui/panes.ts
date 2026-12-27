import { ACTS, getAct, stageRecLevel } from '../data/acts';
import { RARITIES, SETS, SLOTS } from '../data/gear';
import {
  BAR_SIZE,
  CLASS_PLAYSTYLES,
  PLAYSTYLES,
  SKILL_BY_ID,
  defaultPrimary,
  isUnlocked,
  playstyleCommitted,
  skillsForPlaystyle,
} from '../data/skills';
import type { PlaystyleId, SkillId } from '../data/types';
import {
  ASCENDED_NIGHTSCAR,
  ASCENDED_SEAL_FRAGMENTS_PER_SEAL,
  formatAscendedEntryCost,
} from '../game/ascended';
import {
  CLAN_CREATE_COST,
  CLAN_BOARD_TOP_N,
  CLAN_MAX_SIZE,
  SEASON_WIN_DAY_CAP,
  TOKEN_DAY_CAP,
  canApproveJoins,
  countHumanMembers,
  canKickAi,
  canPromoteDemote,
} from '../game/clan';
import type { ClanMember } from '../game/clan';
import { BRACKET_TOKEN_LOSS, BRACKET_TOKEN_WIN, bracketRangeLabel } from '../game/clanBrackets';
import { CLAN_RAID_WEEKLY_ATTEMPTS } from '../game/clanRaid';
import { CLAN_DUNGEON_RAID_KEY_COST } from '../game/clanDungeonRaid';
import { pityAdventureHint } from '../game/setProgress';
import { DAILY_SHOP_SIZE, SHOP_CLAN_CHEST_DAY_CAP, SHOP_CLAN_CHEST_PRICE } from '../game/shop';
import { HERO_CLASSES } from '../data/types';
import {
  KEY_CAP,
  STAGES_PER_ACT,
  SWEEP_UNLOCK_CLEARS,
  dungeonKeyCost,
  formatDungeonKeyCost,
  formatKeyRegenLabel,
} from '../game/state';
import { asset, itemIcon, navIcon, skillIcon } from './assets';
import { safeImg } from './safeImage';
import type { AdventureDiff, CampPane, ClanHallSection, ClanPane, UIContext } from './context';
import { fmt } from './context';
import { escapeHtml } from './escape';
import { gearCombatReadoutHtml } from './gearCombatReadout';
import { slotHtml } from './items';
import { ICON } from './svg';
import { renderBattleSkillsPanel } from './battleSkillsPanel';

/** Shared Gold + Keys + Crystals (+ optional Ascended Seals) strip. */
export function currencyStrip(
  ctx: UIContext,
  opts: { keys?: boolean; dust?: boolean; keyTimer?: boolean; seals?: boolean } = {},
): string {
  const g = ctx.game;
  const s = g.save;
  const showKeys = opts.keys !== false;
  const showDust = !!opts.dust;
  const showSeals = opts.seals !== false;
  let keyChip = '';
  if (showKeys) {
    if (opts.keyTimer !== false) {
      g.refreshKeys();
      const keyLabel = formatKeyRegenLabel(s.keys, g.nextKeyInMs());
      keyChip = `<span class="res res-keys">${safeImg(navIcon('key'), { width: 160, height: 118 })}<span class="keys-count">${s.keys}/${KEY_CAP}</span><small class="keys-regen">${keyLabel}</small></span>`;
    } else {
      keyChip = `<span class="res">${safeImg(navIcon('key'), { width: 160, height: 118 })}${s.keys}/${KEY_CAP}</span>`;
    }
  }
  const sealChip = showSeals
    ? `<span class="res res-seals" title="Ascended Seals · ${s.ascendedSealFragments} fragments">${ICON.seal}<b>${s.ascendedSeals}</b><small class="seal-frags">${s.ascendedSealFragments}f</small></span>`
    : '';
  return `<div class="res-bar currency-strip" role="group" aria-label="Currencies">
    <span class="res">${safeImg(navIcon('gold'), { width: 160, height: 118 })}<b>${fmt(s.gold)}</b></span>
    ${keyChip}
    <span class="res">${safeImg(navIcon('crystal'), { width: 160, height: 118 })}${fmt(s.crystals)}</span>
    ${sealChip}
    ${showDust ? `<span class="res"><i class="dust"></i>${fmt(s.dust)}</span>` : ''}
  </div>`;
}

function campSubTabs(active: CampPane): string {
  const tabs: { id: CampPane; label: string }[] = [
    { id: 'gear', label: 'Gear' },
    { id: 'shop', label: 'Shop' },
  ];
  return `<div class="camp-subs" role="tablist">${tabs
    .map(
      (t) =>
        `<button type="button" class="camp-sub ${t.id === active ? 'on' : ''}" data-action="camp-pane" data-pane="${t.id}" role="tab" aria-selected="${t.id === active}">${t.label}</button>`,
    )
    .join('')}</div>`;
}

/** Round icon button. The name is the tooltip and the screen-reader label, not text on the disc. */
function roundIconButton(opts: {
  action: string;
  label: string;
  icon: string;
  title?: string;
  className?: string;
  extra?: string;
}): string {
  const cls = ['round-btn', opts.className ?? ''].filter(Boolean).join(' ');
  const title = escapeHtml(opts.title ?? opts.label);
  return `<button type="button" class="${cls}" data-action="${opts.action}" aria-label="${escapeHtml(opts.label)}" title="${title}">${opts.icon}${opts.extra ?? ''}</button>`;
}

function renderCampGear(ctx: UIContext): string {
  const g = ctx.game;
  const slots = SLOTS.map((slot) => {
    const it = g.save.gear[slot];
    const area = slot;
    return slotHtml(it, {
      area,
      action: 'slot',
      slot,
      locked: !!it && it.gearLevel > g.save.level,
    });
  }).join('');
  const bagBadge = g.save.bag.length ? `<span class="badge">${g.save.bag.length}</span>` : '';
  const lastFight = g.lastFight
    ? roundIconButton({
        action: 'last-fight',
        className: 'last-fight-btn',
        label: 'Last fight',
        title: `Last fight: ${g.lastFight.title}`,
        icon: ICON.swords,
      })
    : '';
  const arsenal = g.simplifiedMenus
    ? roundIconButton({
        action: 'gear-hub',
        label: 'Arsenal',
        title: 'Arsenal',
        icon: ICON.anvil,
      })
    : roundIconButton({
        action: 'gear-loadouts',
        label: 'Gear kits',
        title: 'Gear kits',
        icon: ICON.swap,
      });
  const utilButtons = [
    arsenal,
    lastFight,
    roundIconButton({
      action: 'bag',
      className: 'bag',
      label: 'Bag',
      icon: ICON.bag,
      extra: bagBadge,
    }),
    roundIconButton({ action: 'hero', label: 'Hero', icon: ICON.hero }),
    roundIconButton({ action: 'settings', label: 'Settings', icon: ICON.settings }),
  ].filter(Boolean);
  /* 4 buttons pack as 2×2; 5 (with Last fight) pack as 3 + a centered pair. */
  const utilCols = utilButtons.length > 4 ? 3 : 2;
  /* Quests + camp chest share one HUD FAB cluster (not mixed into Gear).
     Bottom-left: CP + primary combat stats + secondary grid (fills the quest-strip hole). */
  return `<div class="gear-grid">${slots}</div>
    <div class="bottom-row">
      <div class="gear-readout-stack">
        ${gearCombatReadoutHtml(g.totals, { gear: g.save.gear })}
      </div>
      <div class="gear-actions" data-utils="${utilButtons.length}" data-cols="${utilCols}">
        <div class="round-btns gear-utils">${utilButtons.join('')}</div>
      </div>
    </div>`;
}

function renderCampShop(ctx: UIContext): string {
  const g = ctx.game;
  const offers = g.dailyShopOffers();
  const left = offers.filter((o) => !o.purchased).length;
  const chest = g.shopClanChestStatus();
  const chestSold = chest.remaining <= 0;
  const chestLocked = !chest.unlocked;
  const chestUnaffordable = chestSold || chestLocked || g.save.gold < chest.price;
  const chestPrice = chestSold
    ? '<span class="sold">Sold out</span>'
    : chestLocked
      ? '<span class="sold">Act 9</span>'
      : `<span class="shop-offer-price">${safeImg(navIcon('gold'), { width: 160, height: 118 })}${fmt(SHOP_CLAN_CHEST_PRICE)}</span>`;
  const chestCard = `<div class="shop-offer-cell" role="listitem">
        <div class="shop-offer${chestUnaffordable ? ' is-dim' : ''}${chestSold ? ' sold-out' : ''}" role="button" tabindex="${chestSold || chestLocked ? '-1' : '0'}"
          data-action="shop-clan-chest" ${chestSold || chestLocked ? 'aria-disabled="true"' : ''}>
          ${safeImg(asset('icons/gear-a/chest.webp'), { className: 'shop-offer-icon', width: 64, height: 64, fallback: 'crest' })}
          <b class="shop-offer-name">Clan chest</b>
          <small class="shop-offer-meta">${chest.boughtToday}/${SHOP_CLAN_CHEST_DAY_CAP} today · War spoils</small>
          ${chestPrice}
        </div>
      </div>`;
  const cards = offers
    .map((o) => {
      const rarity = RARITIES[o.item.rarity];
      const setLabel = o.item.setId ? ` · ${SETS[o.item.setId].name}` : '';
      // Never use class "dim" here — that is the full-screen modal overlay
      // (position:absolute; inset:0) and stacks every unaffordable offer on top of the pane.
      const unaffordable = o.purchased || g.save.gold < o.price;
      const sold = o.purchased;
      const priceHtml = sold
        ? '<span class="sold">Sold</span>'
        : `<span class="shop-offer-price">${safeImg(navIcon('gold'), { width: 160, height: 118 })}${fmt(o.price)}</span>`;
      return `<div class="shop-offer-cell" role="listitem">
        <div class="shop-offer${unaffordable ? ' is-dim' : ''}${sold ? ' sold-out' : ''}" role="button" tabindex="${sold ? '-1' : '0'}"
          data-action="shop-buy" data-i="${o.index}" ${sold ? 'aria-disabled="true"' : ''}>
          ${safeImg(itemIcon(o.item), { className: 'shop-offer-icon', width: 64, height: 64 })}
          <b class="shop-offer-name" style="color:${rarity.color}">${escapeHtml(o.item.name)}</b>
          <small class="shop-offer-meta">${escapeHtml(rarity.label)}${escapeHtml(setLabel)} · Lv.${o.item.gearLevel}</small>
          ${priceHtml}
        </div>
      </div>`;
    })
    .join('');
  return `<div class="camp-shop">
    ${currencyStrip(ctx, { dust: false, keyTimer: false })}
    <div class="shop-hero">
      <b>Daily Merchant</b>
      <span>${left}/${DAILY_SHOP_SIZE} left · gold · resets midnight</span>
    </div>
    <div class="shop-list" role="list">${chestCard}${cards}</div>
  </div>`;
}

export function renderCamp(ctx: UIContext): string {
  // Live adventure / dungeon fights swap the gear grid for castable skills.
  if (ctx.game.inBattle && ctx.game.mode !== 'pvp') {
    return renderBattleSkillsPanel(ctx);
  }
  const shop = ctx.campPane === 'shop';
  // Shop scrolls inside .shop-list so Gear/Shop tabs stay pinned; gear keeps pane scroll.
  return `<div class="pane-inner${shop ? ' pane-shop' : ' scroll'}">
    ${campSubTabs(ctx.campPane)}
    ${shop ? renderCampShop(ctx) : renderCampGear(ctx)}
  </div>`;
}

export function renderSkill(ctx: UIContext): string {
  const g = ctx.game;
  const lvl = g.save.level;
  const loadout = g.save.loadout.filter((id) => isUnlocked(id, lvl));
  const primary = g.save.primary && loadout.includes(g.save.primary) ? g.save.primary : defaultPrimary(loadout);
  const focus = ctx.skillBarFocus;
  const barFull = loadout.length >= BAR_SIZE;
  const slots: string[] = [];
  for (let i = 0; i < BAR_SIZE; i++) {
    const id = loadout[i];
    const focused = focus === i ? ' focus' : '';
    if (!id) {
      slots.push(
        `<button type="button" class="sb-slot empty${focused}" data-action="skill-slot" data-i="${i}" aria-label="Empty skill slot ${i + 1}" title="Empty skill slot"></button>`,
      );
      continue;
    }
    const def = SKILL_BY_ID[id];
    const starLabel = primary === id ? 'Primary skill' : 'Set as primary skill';
    const star = def.passive
      ? ''
      : `<span class="pm ${primary === id ? 'on' : ''}" data-action="primary" data-id="${id}" role="img" aria-label="${starLabel}" title="${starLabel}">${ICON.star}</span>`;
    slots.push(
      `<button type="button" class="sb-slot${focused}" data-action="skill-slot" data-i="${i}" aria-label="${def.name}">${safeImg(skillIcon(id), { alt: def.name })}${star}<span class="ec${def.passive ? ' pas' : ''}" title="${def.passive ? 'Passive' : def.energy}">${def.passive ? 'Pas' : def.energy}</span></button>`,
    );
  }
  const styles = CLASS_PLAYSTYLES[g.save.heroClass];
  let style = ctx.skillStyle;
  if (!styles.includes(style)) style = styles[0];
  ctx.skillStyle = style;
  const cards = skillsForPlaystyle(style)
    .map((s) => {
      const unlocked = isUnlocked(s.id, lvl);
      const equipped = loadout.includes(s.id);
      const meta = s.passive ? 'Passive · modifies autos' : `${s.energy} Energy  -  ${s.cd}s CD`;
      const canSwap = !equipped && barFull && focus !== null;
      const label = equipped ? 'Unequip' : canSwap ? 'Swap' : 'Equip';
      return `<div class="skill-card ${unlocked ? '' : 'locked'}${s.passive ? ' passive' : ''}">
        <div class="sicon">${safeImg(skillIcon(s.id))}${unlocked ? '' : `<div class="lk">${ICON.lock}</div>`}</div>
        <div class="info">
          <div class="sn">${s.name}${s.ultimate ? '<small>ULTIMATE</small>' : ''}${s.passive ? '<small class="pas">PASSIVE</small>' : ''}</div>
          <div class="sd">${s.desc}</div>
          <div class="sm">${unlocked ? meta : `Unlocks at Lv.${s.unlockLevel}`}</div>
        </div>
        <button type="button" class="eq ${equipped ? 'on' : ''} ${canSwap ? 'swap' : ''}" data-action="toggle-skill" data-id="${s.id}" ${unlocked ? '' : 'disabled style="opacity:.45"'}>${label}</button>
      </div>`;
    })
    .join('');
  const tab = (id: PlaystyleId) =>
    `<button type="button" class="tb ${style === id ? 'on' : ''}" data-action="style" data-id="${id}" title="${PLAYSTYLES[id].name}"><span class="tb-label">${PLAYSTYLES[id].name}</span></button>`;
  const locked = g.mode !== 'camp' ? '<div class="note">In battle: retreat to camp to swap skills.</div>' : '';
  const committed = playstyleCommitted(loadout, style);
  const identity = committed
    ? `<div class="note good">Playstyle locked. ${PLAYSTYLES[style].name} set bonuses at full power.</div>`
    : '';
  const tabRow = styles.length > 2 ? 'tabs tabs-3' : 'tabs';
  return `<div class="pane-inner scroll">
    <div class="tab-title">Skills <small>${g.save.heroClass}  -  ${loadout.length}/${BAR_SIZE} equipped</small></div>
    <div class="skillbar">${slots.join('')}</div>
    ${identity}
    ${locked}
    <div class="${tabRow}">${styles.map(tab).join('')}</div>
    <div class="tagline">${PLAYSTYLES[style].tagline}</div>
    ${cards}
  </div>`;
}

function fmtSeasonRemain(ms: number): string {
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  return `${d}d ${h}h`;
}

function renderAscendedNightscarRow(ctx: UIContext): string {
  const g = ctx.game;
  const s = g.save;
  const d = ASCENDED_NIGHTSCAR;
  const open = g.ascendedUnlocked();
  const clears = s.dungeons[d.id]?.clears ?? 0;
  const sweepReady = g.dungeonSweepUnlocked(d);
  const afford = open && g.canAffordAscendedEntry();
  const costLabel = formatAscendedEntryCost();
  const fortune = pityAdventureHint(s.ascendedPity ?? 0, {
    unlocked: open,
    inBattle: g.inBattle,
  });
  const pityHint = fortune ? ` <small class="fortune-hint">${fortune}</small>` : '';
  const sweepHint = open
    ? sweepReady
      ? ''
      : `  -  Sweep at ${SWEEP_UNLOCK_CLEARS} clears (${clears}/${SWEEP_UNLOCK_CLEARS})`
    : '';
  const enterTitle = afford
    ? `Enter Ascended for ${costLabel}`
    : `Need ${costLabel} (you have ${s.ascendedSeals} seals)`;
  const sweepTitle = !sweepReady
    ? `Clear ${SWEEP_UNLOCK_CLEARS} times to unlock Sweep (${clears}/${SWEEP_UNLOCK_CLEARS})`
    : afford
      ? `Sweep Ascended for ${costLabel}`
      : `Need ${costLabel} (you have ${s.ascendedSeals} seals)`;
  const buttons = open
    ? `<button class="btn red ascended-btn ${afford ? '' : 'disabled'}" data-action="dungeon-enter" data-id="${d.id}" title="${escapeHtml(enterTitle)}" ${afford ? '' : 'aria-disabled="true"'}>Enter<br /><small style="font-size:2cqw">${costLabel}</small></button>
       <button class="btn gold ascended-btn ${sweepReady && afford ? '' : 'disabled'}" data-action="dungeon-sweep" data-id="${d.id}" title="${escapeHtml(sweepTitle)}" ${sweepReady && afford ? '' : 'aria-disabled="true"'}>Sweep<br /><small style="font-size:2cqw">${costLabel}</small></button>`
    : `<div style="width:9cqw;height:9cqw">${ICON.lock}</div>`;
  return `<div class="dg ascended ${open ? '' : 'locked'}">
    <div class="dn"><b>${ICON.seal} Ascended Nightscar · Harder</b><span>${
      open
        ? `${d.floors} floors  -  Gear Lv.${d.glBand[0]}-${d.glBand[1]}  -  ${clears} clears${sweepHint}  -  better BiS odds${pityHint}`
        : 'Clear Nightscar Depths to unlock'
    }</span><br /><span>Costs ${costLabel}. Clearable without full Legendary. BiS is luck.</span></div>
    ${buttons}
  </div>`;
}

function adventureDiffTabs(active: AdventureDiff): string {
  const tabs: { id: AdventureDiff; label: string }[] = [
    { id: 'normal', label: 'Normal' },
    { id: 'ascended', label: 'Ascended' },
  ];
  return `<div class="diff-row" role="tablist" aria-label="Adventure difficulty">${tabs
    .map(
      (t) =>
        `<button type="button" class="chip ${t.id === active ? 'on' : ''}" data-action="adventure-diff" data-diff="${t.id}" role="tab" aria-selected="${t.id === active}">${t.label}</button>`,
    )
    .join('')}</div>`;
}

function renderSealCraftPanel(ctx: UIContext): string {
  const g = ctx.game;
  const s = g.save;
  const canCraft = s.ascendedSealFragments >= ASCENDED_SEAL_FRAGMENTS_PER_SEAL;
  return `<div class="seal-panel" data-seal-panel>
    <div class="seal-panel-head">
      <span class="seal-ico">${ICON.seal}</span>
      <div>
        <b>Ascended Seals</b>
        <span>${s.ascendedSeals} seals · ${s.ascendedSealFragments} fragments (${ASCENDED_SEAL_FRAGMENTS_PER_SEAL} → 1)</span>
      </div>
    </div>
    <button type="button" class="btn stone ${canCraft ? '' : 'disabled'}" data-action="craft-seal" ${canCraft ? '' : 'aria-disabled="true"'} title="Craft Ascended Seal from fragments">Craft Seal</button>
  </div>`;
}

function actDungeonBlock(ctx: UIContext, actId: number): string {
  const g = ctx.game;
  const s = g.save;
  const act = ACTS.find((a) => a.id === actId);
  if (!act?.dungeon) return '';
  const d = act.dungeon;
  const open = g.dungeonUnlocked(d);
  const clears = s.dungeons[d.id]?.clears ?? 0;
  const sweepReady = g.dungeonSweepUnlocked(d);
  const keysOk = open && g.canAffordDungeonKeys(act.id);
  const keyCost = dungeonKeyCost(act.id);
  const keyCostLabel = formatDungeonKeyCost(keyCost);
  const fortune =
    d.endgame
      ? pityAdventureHint(s.nightscarPity ?? 0, {
          unlocked: open,
          inBattle: g.inBattle,
        })
      : '';
  const pityHint = fortune ? ` <small class="fortune-hint">${fortune}</small>` : '';
  const sweepHint = open
    ? sweepReady
      ? ''
      : `  -  Sweep at ${SWEEP_UNLOCK_CLEARS} clears (${clears}/${SWEEP_UNLOCK_CLEARS})`
    : '';
  const enterTitle = keysOk
    ? `Enter for ${keyCostLabel}`
    : `Out of Keys. Buy with Crystals (${keyCostLabel}; you have ${s.keys})`;
  const sweepTitle = !sweepReady
    ? `Clear ${SWEEP_UNLOCK_CLEARS} times to unlock Sweep (${clears}/${SWEEP_UNLOCK_CLEARS})`
    : keysOk
      ? `Sweep for ${keyCostLabel}`
      : `Out of Keys. Buy with Crystals (${keyCostLabel}; you have ${s.keys})`;
  // Enter stays clickable when short on keys (opens crystal buy confirm). Sweep stays locked until unlock.
  const buttons = open
    ? `<button class="btn red" data-action="dungeon-enter" data-id="${d.id}" title="${escapeHtml(enterTitle)}">Enter<br /><small style="font-size:2.2cqw">${keyCostLabel}</small></button>
       <button class="btn gold ${sweepReady ? '' : 'disabled'}" data-action="dungeon-sweep" data-id="${d.id}" title="${escapeHtml(sweepTitle)}" ${sweepReady ? '' : 'aria-disabled="true"'}>Sweep<br /><small style="font-size:2.2cqw">${keyCostLabel}</small></button>`
    : `<div style="width:9cqw;height:9cqw">${ICON.lock}</div>`;
  return `<div class="dg ${open ? '' : 'locked'}">
    <div class="dn"><b>${d.name}${d.endgame ? ' · Endgame' : ''}</b><span>${open ? `${d.floors} floors  -  Gear Lv.${d.glBand[0]}-${d.glBand[1]}  -  ${clears} clears${sweepHint}${d.endgame ? '  -  stingy drops' : ''}${pityHint}` : `Clear Act ${act.id} to unlock`}</span><br /><span>Sets: ${d.sets.map((x) => x.replace(/-/g, ' ')).join(', ')}</span></div>
    ${buttons}
  </div>`;
}

function actStageChips(ctx: UIContext, actId: number): string {
  const s = ctx.game.save;
  const base = (actId - 1) * STAGES_PER_ACT;
  return Array.from({ length: STAGES_PER_ACT }, (_, i) => {
    const idx = base + i;
    const cleared = idx < s.stagesCleared;
    const unlocked = idx <= s.stagesCleared;
    const cur = idx === s.currentStage;
    const frontier = idx === s.stagesCleared && idx < ACTS.length * STAGES_PER_ACT;
    return `<button class="stg ${cleared ? 'cleared' : ''} ${cur ? 'cur' : ''} ${unlocked ? '' : 'lock'}" data-action="stage" data-i="${idx}">
      ${frontier ? '<span class="frontier">PUSH</span>' : ''}${actId}-${i + 1}${cleared ? `<span class="tick">${ICON.check}</span>` : ''}
    </button>`;
  }).join('');
}

function renderNormalAdventureActs(ctx: UIContext): string {
  const g = ctx.game;
  const s = g.save;
  const simplified = g.simplifiedMenus;
  const autoAct = Math.min(ACTS.length, Math.floor(s.currentStage / STAGES_PER_ACT) + 1);
  const focusAct = ctx.adventureFocusAct ?? autoAct;

  return ACTS.map((act) => {
    const lo = stageRecLevel(act.id, 1);
    const hi = stageRecLevel(act.id, 5);
    const base = (act.id - 1) * STAGES_PER_ACT;
    const actCleared = s.stagesCleared >= base + STAGES_PER_ACT;
    const actReached = s.stagesCleared >= base;
    const expanded = !simplified || act.id === focusAct;
    const chips = actStageChips(ctx, act.id);
    const dungeon = actDungeonBlock(ctx, act.id);

    if (simplified && !expanded) {
      const status = !actReached ? 'Locked' : actCleared ? 'Cleared' : 'In progress';
      return `<button type="button" class="act-card act-collapsed ${actReached ? '' : 'locked'}" data-action="act-expand" data-act="${act.id}" aria-expanded="false">
        <div class="act-head"><span>Act ${act.id}: ${act.name}</span><small>Rec. Lv.${lo}-${hi} · ${status}</small></div>
      </button>`;
    }

    return `<div class="act-card${simplified ? ' act-expanded' : ''}" ${simplified ? `data-act="${act.id}"` : ''}>
      ${
        simplified
          ? `<button type="button" class="act-head act-head-btn" data-action="act-expand" data-act="${act.id}" aria-expanded="true"><span>Act ${act.id}: ${act.name}</span><small>Rec. Lv.${lo}-${hi}</small></button>`
          : `<div class="act-head"><span>Act ${act.id}: ${act.name}</span><small>Rec. Lv.${lo}-${hi}</small></div>`
      }
      <div class="stage-row">${chips}</div>
      ${
        s.currentStage >= base && s.currentStage < base + STAGES_PER_ACT
          ? `<button type="button" class="repeat-switch${g.save.settings.repeatStage ? ' on' : ''}" data-action="repeat-stage" aria-pressed="${g.save.settings.repeatStage ? 'true' : 'false'}">Repeat this stage</button>`
          : ''
      }
      ${dungeon}
    </div>`;
  }).join('');
}

/** Compact one-tap gear preset chips (Adventure / Clan Hall). */
function gearLoadoutQuickBar(ctx: UIContext): string {
  const g = ctx.game;
  const active = g.activeGearPresetIndex();
  const chips = g.gearPresets
    .map((preset, i) => {
      if (!preset) return '';
      const on = i === active ? ' on' : '';
      return `<button type="button" class="chip${on}" data-action="loadout-apply" data-i="${i}">${escapeHtml(preset.name)}</button>`;
    })
    .filter(Boolean)
    .join('');
  const manage = g.simplifiedMenus
    ? `<button type="button" class="chip" data-action="gear-hub" aria-label="Arsenal" title="Arsenal">${ICON.anvil} Arsenal</button>`
    : `<button type="button" class="chip" data-action="gear-loadouts" aria-label="Gear kits" title="Gear kits">${ICON.swap} Loadouts</button>`;
  return `<div class="loadout-bar" role="group" aria-label="Gear loadouts">
    ${manage}
    ${chips}
  </div>`;
}

function renderRaidDuelCard(ctx: UIContext): string {
  const g = ctx.game;
  const gate = g.raidDuelGate();
  if (!gate.unlocked) {
    return `<div class="raid-duel-card is-locked">
      <div class="raid-duel-head"><b>Raid duel</b><small>Act 9</small></div>
      <button type="button" class="btn ghost" disabled>Locked</button>
    </div>`;
  }
  const stake = gate.stakePreview;
  const status = !gate.ok
    ? escapeHtml(gate.hint)
    : `Stake ${fmt(stake)} · ${g.save.raidDuelMatchesToday}/5 today`;
  return `<div class="raid-duel-card">
    <div class="raid-duel-head"><b>Raid duel</b><small>1v1 live</small></div>
    <div class="raid-duel-status">${status}</div>
    <div class="raid-duel-actions">
      <button type="button" class="btn gold" data-action="raid-duel-queue" ${gate.ok ? '' : 'disabled'}>Queue</button>
    </div>
  </div>`;
}

export function renderAdventure(ctx: UIContext): string {
  const g = ctx.game;
  const s = g.save;
  const diff = ctx.adventureDiff === 'ascended' ? 'ascended' : 'normal';
  const res = currencyStrip(ctx, { dust: true, keyTimer: true, seals: true });
  const power = g.stagePowerReadout(s.currentStage);
  const powerCls = power.underpowered ? 'low' : 'ok';
  const simplified = g.simplifiedMenus;
  const body =
    diff === 'ascended'
      ? `<div class="act-card ascended-only">
          <div class="act-head"><span>Ascended</span><small>Seal-gated endgame</small></div>
          ${renderAscendedNightscarRow(ctx)}
        </div>`
      : renderNormalAdventureActs(ctx);
  const titleLabel = diff === 'ascended' ? 'Ascended' : 'Normal';
  // Seal craft is Ascended-facing — keep it on Ascended (or always when legacy).
  const seals =
    !simplified || diff === 'ascended' ? renderSealCraftPanel(ctx) : '';
  return `<div class="pane-inner scroll">
    <div class="tab-title">Adventure <small>[${titleLabel}]</small></div>
    ${res}
    ${gearLoadoutQuickBar(ctx)}
    ${renderRaidDuelCard(ctx)}
    ${seals}
    <div class="cp-vs-stage ${powerCls}">
      <span>Your CP <b>${fmt(power.yourCp)}</b></span>
      <span>Stage rec <b>${fmt(power.recCp)}</b></span>
      <span class="delta">${power.underpowered ? 'Farm gear' : 'Ready to push'}</span>
    </div>
    ${adventureDiffTabs(diff)}
    ${body}
  </div>`;
}

function clanSubTabs(active: ClanPane, simplified: boolean): string {
  const tabs: { id: ClanPane; label: string }[] = simplified
    ? [
        { id: 'hall', label: 'Hall' },
        { id: 'town', label: 'Services' },
      ]
    : [
        { id: 'hall', label: 'Hall' },
        { id: 'board', label: 'Leaderboard' },
        { id: 'town', label: 'Town' },
      ];
  const cols = simplified ? 'clan-subs cols-2' : 'clan-subs';
  return `<div class="${cols}" role="tablist">${tabs
    .map(
      (t) =>
        `<button type="button" class="clan-sub ${t.id === active ? 'on' : ''}" data-action="clan-pane" data-pane="${t.id}" role="tab" aria-selected="${t.id === active}">${t.label}</button>`,
    )
    .join('')}</div>`;
}

/** Compact season board peek for simplified Hall (full board still on Services). */
function clanBoardPeek(ctx: UIContext, standingsPane: 'town' | 'board' = 'town'): string {
  const g = ctx.game;
  const seasonId = g.seasonNumber;
  const liveReady =
    ctx.clanBoardSource === 'live' &&
    ctx.clanBoardLive &&
    ctx.clanBoardSeasonId === seasonId &&
    ctx.clanBoardLive.length > 0;
  const board = g.seasonClanBoard(liveReady ? ctx.clanBoardLive : null);
  const you = board.find((e) => e.isPlayer);
  const top = board.slice(0, 3)
    .map(
      (e) =>
        `<span class="lb-peek-row${e.isPlayer ? ' mine' : ''}">#${e.rank} ${escapeHtml(e.name)} · ${fmt(e.score)}</span>`,
    )
    .join('');
  const rankLine = you
    ? `Your clan <b>#${you.rank}</b> · ${fmt(you.score)} · Humans ${you.humans ?? 0}`
    : 'No clan';
  const peekAct = g
    .livingAiActivityFeed()
    .slice(0, 2)
    .map((a) => {
      const cls = a.simulated ? 'sim' : 'played';
      return `<div class="lb-peek-act ${cls}"><span class="lb-activity-chip">${escapeHtml(a.chip)}</span><span>${escapeHtml(a.text)}</span></div>`;
    })
    .join('');
  return `<div class="clan-board-peek">
    <div class="clan-board-peek-head">
      <b>Season board</b>
      <button type="button" class="chip" data-action="clan-pane" data-pane="${standingsPane}">Full standings</button>
    </div>
    <p class="lb-you">${rankLine}</p>
    <div class="lb-peek-list">${top}</div>
    ${peekAct ? `<div class="lb-peek-acts">${peekAct}</div>` : ''}
  </div>`;
}

function clanMemberBadge(m: ClanMember): string {
  if (m.isPlayer) return '<span class="ai-pill you">YOU</span>';
  if (m.isAi) return '<span class="ai-pill">AI</span>';
  return '<span class="ai-pill real">REAL</span>';
}

const CLAN_HALL_SECTIONS: { id: ClanHallSection; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'battle', label: 'Battle' },
  { id: 'roster', label: 'Roster' },
  { id: 'season', label: 'Season' },
];

/** Small parchment glyphs for hall actions. Queue uses the shared sword / skull icons. */
const CLAN_ICO = {
  invite: `<svg viewBox="0 0 32 32"><rect x="5" y="9" width="22" height="15" rx="2" fill="#f4e6c4" stroke="#14110f" stroke-width="2"/><path d="M5 12l11 7 11-7" fill="none" stroke="#14110f" stroke-width="2"/></svg>`,
  copy: `<svg viewBox="0 0 32 32"><rect x="12" y="5" width="14" height="16" rx="2" fill="#d9d3c4" stroke="#14110f" stroke-width="2"/><rect x="6" y="11" width="14" height="16" rx="2" fill="#f4e6c4" stroke="#14110f" stroke-width="2"/></svg>`,
  leave: `<svg viewBox="0 0 32 32"><path d="M7 6h12v20H7z" fill="#8a6a3c" stroke="#14110f" stroke-width="2"/><circle cx="15" cy="16" r="1.3" fill="#f0c27a"/><path d="M21 16h7M24 13l4 3-4 3" fill="none" stroke="#14110f" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  fill: `<svg viewBox="0 0 32 32"><circle cx="11" cy="11" r="3.2" fill="#d6d2c4" stroke="#14110f" stroke-width="2"/><circle cx="21" cy="11" r="3.2" fill="#d6d2c4" stroke="#14110f" stroke-width="2"/><path d="M4 25c.8-5 3.6-7.2 7-7.2S17.2 20 18 25M14 25c.8-5 3.6-7.2 7-7.2S27.2 20 28 25" fill="#c9b48a" stroke="#14110f" stroke-width="2"/></svg>`,
};

function hallSection(ctx: UIContext): ClanHallSection {
  const id = ctx.clanHallSection;
  return CLAN_HALL_SECTIONS.some((s) => s.id === id) ? id : 'overview';
}

function clanSectionBar(active: ClanHallSection): string {
  return `<div class="clan-secs" role="tablist" aria-label="Hall sections">${CLAN_HALL_SECTIONS.map(
    (t) =>
      `<button type="button" class="btn ${t.id === active ? 'gold' : 'stone'} clan-sec" data-action="clan-section" data-section="${t.id}" role="tab" aria-selected="${t.id === active ? 'true' : 'false'}">${t.label}</button>`,
  ).join('')}</div>`;
}

function clanActButton(opts: {
  action: string;
  label: string;
  variant: string;
  icon: string;
  disabled?: boolean;
  extraClass?: string;
}): string {
  const dis = opts.disabled ? ' disabled' : '';
  const aria = opts.disabled ? ' aria-disabled="true"' : '';
  const extra = opts.extraClass ? ` ${opts.extraClass}` : '';
  return `<button type="button" class="btn ${opts.variant} clan-act${extra}${dis}" data-action="${opts.action}"${aria}><span class="clan-btn-ico" aria-hidden="true">${opts.icon}</span><span>${opts.label}</span></button>`;
}

function clanHallShell(section: ClanHallSection, enter: boolean, body: string): string {
  return `<div class="clan-panel">
    ${clanSectionBar(section)}
    <div class="clan-hall-body" data-section="${section}"${enter ? ' data-enter="1"' : ''}>${body}</div>
  </div>`;
}

function renderClanHallPane(ctx: UIContext): string {
  const g = ctx.game;
  g.syncClanFromHall();
  const clan = g.clan;
  const section = hallSection(ctx);
  const enter = ctx.clanHallEnter;
  if (!clan) {
    const body =
      section === 'battle'
        ? `<section class="clan-group">
            <h3 class="clan-group-label">Battle</h3>
            <p class="clan-kicker">Queue</p>
            <div class="clan-actions-row">
              ${clanActButton({ action: 'clan-practice', label: 'Queue vs AI', variant: 'stone', icon: ICON.skull })}
            </div>
          </section>`
        : section === 'roster'
          ? `<section class="clan-group"><h3 class="clan-group-label">Roster</h3><p class="clan-status">No clan</p></section>`
          : section === 'season'
            ? clanBoardPeek(ctx, g.simplifiedMenus ? 'town' : 'board')
            : `<div class="clan-forms">
                <section class="clan-form">
                  <h3>Create</h3>
                  <label class="field">Clan name<input id="clan-name" maxlength="24" placeholder="Nightscar Wolves" autocomplete="off" /></label>
                  <button type="button" class="btn red" data-action="clan-create">Create (−${CLAN_CREATE_COST} crystals)</button>
                </section>
                <section class="clan-form">
                  <h3>Join</h3>
                  <label class="field">Code<input id="clan-code" maxlength="12" placeholder="ABC123" style="text-transform:uppercase" autocomplete="off" /></label>
                  <button type="button" class="btn gold" data-action="clan-join">Join</button>
                  <button type="button" class="btn stone" data-action="clan-request">Request</button>
                </section>
              </div>`;
    return clanHallShell(section, enter, body);
  }

  const role = g.myClanRole();
  const officer = canApproveJoins(role);
  const kicker = canKickAi(role);
  const leader = canPromoteDemote(role);
  const pending = officer ? g.listPendingClanJoins() : [];
  const missing = g.clanMissingClasses();
  const rows = clan.members
    .map((m) => {
      const badge = clanMemberBadge(m);
      const actions: string[] = [];
      if (kicker && m.isAi) {
        actions.push(
          `<button type="button" class="btn tiny tan" data-action="clan-kick-ai" data-id="${escapeHtml(m.id)}">Kick</button>`,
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
      return `<div class="clan-member" role="listitem"><span>${badge} ${escapeHtml(m.name)} <small>${escapeHtml(m.role)}</small></span><b>${m.heroClass} · ${fmt(m.cp)} CP</b>${actions.length ? `<span class="clan-row-actions">${actions.join('')}</span>` : ''}</div>`;
    })
    .join('');
  const pendingRows = pending
    .map(
      (p) =>
        `<div class="clan-member pending"><span>${escapeHtml(p.name)} <small>${escapeHtml(p.heroClass)} · pending</small></span><span class="clan-row-actions"><button type="button" class="btn tiny gold" data-action="clan-approve" data-id="${escapeHtml(p.humanId)}">Approve</button><button type="button" class="btn tiny tan" data-action="clan-deny" data-id="${escapeHtml(p.humanId)}">Deny</button></span></div>`,
    )
    .join('');
  const classCheck = HERO_CLASSES.map((c) => {
    const ok = clan.members.some((m) => m.heroClass === c);
    return `<span class="class-pip ${ok ? 'on' : ''}" title="${c}">${c[0]}</span>`;
  }).join('');
  const ready = g.clanRosterReady();
  const bracket = g.clanBracketStatus();
  const win = BRACKET_TOKEN_WIN[bracket.bracket];
  const loss = BRACKET_TOKEN_LOSS[bracket.bracket];
  const floorBlock = !bracket.floorMet
    ? `<p class="clan-warn">${escapeHtml(bracket.floorMessage)}</p>`
    : '';
  const challengeBtn =
    bracket.canChallengeUp && bracket.nextLabel
      ? clanActButton({
          action: 'clan-queue-challenge',
          label: `Challenge up → ${escapeHtml(bracket.nextLabel)}`,
          variant: 'gold',
          icon: ICON.star,
          disabled: !ready,
        })
      : '';
  const humans = countHumanMembers(clan.members);
  const inviteBtn = officer
    ? clanActButton({ action: 'clan-invite', label: 'Invite', variant: 'gold', icon: CLAN_ICO.invite })
    : '';
  const mmrNote =
    bracket.bracket === 'nightscar' && g.save.clanNightscarMmr
      ? ` · Soft MMR ${fmt(g.save.clanNightscarMmr)}`
      : '';

  const raid = g.clanRaidStatus();
  const raidReady = raid.unlocked && raid.attemptsLeft > 0;
  const raidLockNote = !raid.unlocked
    ? 'Clear Nightscar Depths (Act 10) to unlock Clan Raid.'
    : raid.attemptsLeft <= 0
      ? `No attempts left this week (${CLAN_RAID_WEEKLY_ATTEMPTS}/${CLAN_RAID_WEEKLY_ATTEMPTS}).`
      : '';

  const playerRank = (() => {
    const board = g.localLivingClanBoard();
    return board.find((e) => e.isPlayer)?.rank ?? null;
  })();
  const hallForged = g.clanHasClanforgedBanner({
    code: clan.code,
    rank: playerRank,
    isPlayer: true,
  });
  const hallBanner = asset(g.clanBannerPath({ code: clan.code, rank: playerRank, isPlayer: true }));
  const banner = `<div class="clan-banner clan-banner-pane${hallForged ? ' clanforged' : ''}">
      ${safeImg(hallBanner, { fallback: 'crest', width: 168, height: 220 })}
      <div>
        <b>${escapeHtml(clan.name)}</b>
        <span>Code <em class="clan-code">${escapeHtml(clan.code)}</em> · Humans ${humans} · ${clan.members.length}/${CLAN_MAX_SIZE} · ${escapeHtml(role)}${hallForged ? ' · Crest' : ''}</span>
        <div class="class-pips">${classCheck}</div>
      </div>
    </div>`;
  const bracketCard = `<div class="clan-bracket-card">
      <span class="clan-bracket-pill ${bracket.bracket}">${escapeHtml(bracket.label)}</span>
      <div>
        <b>Team CP ${fmt(bracket.teamCp)}</b>
        <span>${escapeHtml(bracketRangeLabel(bracket.bracket))} · Challenge-up ${bracket.challengeUpLeft}/1 today${mmrNote}</span>
        <span class="clan-token-line">+${win} win / +${loss} loss · ${TOKEN_DAY_CAP}/day · ${g.save.clanScoreWinsToday}/${SEASON_WIN_DAY_CAP} score</span>
      </div>
    </div>`;
  const raidCard = `<div class="clan-raid-card">
      <div class="clan-raid-head">
        <span class="seal-ico">${ICON.seal}</span>
        <div>
          <b>Clan Raid</b>
          <span>${raid.attemptsLeft}/${raid.attemptsMax} attempts · Seals ${raid.seals} · Fragments ${raid.fragments}</span>
        </div>
      </div>
      ${raidLockNote ? `<p class="menu-note">${escapeHtml(raidLockNote)}</p>` : ''}
      <button type="button" class="btn red ${raidReady ? '' : 'disabled'}" data-action="clan-raid" ${raidReady ? '' : 'aria-disabled="true"'}>Start Clan Raid</button>
    </div>`;
  const dungeonRaid = g.clanDungeonRaidStatus();
  const dungeonRaidReady = dungeonRaid.unlocked && dungeonRaid.raidsLeft > 0 && g.save.keys >= dungeonRaid.keyCost;
  const dungeonRaidLockNote = !dungeonRaid.unlocked
    ? !g.save.clan
      ? 'Join a clan first.'
      : 'Clear Nightscar Depths (Act 10) to unlock Clan Dungeon Raid.'
    : dungeonRaid.raidsLeft <= 0
      ? 'Clan Dungeon Raid already used today (1/day).'
      : g.save.keys < dungeonRaid.keyCost
        ? `Need ${CLAN_DUNGEON_RAID_KEY_COST} Keys.`
        : '';
  const dungeonRaidCard = `<div class="clan-raid-card clan-dungeon-raid-card">
      <div class="clan-raid-head">
        <span class="seal-ico">${ICON.seal}</span>
        <div>
          <b>Clan Dungeon Raid</b>
          <span>${dungeonRaid.raidsLeft}/${dungeonRaid.raidsMax} today · ${CLAN_DUNGEON_RAID_KEY_COST} Keys · party of 4</span>
        </div>
      </div>
      ${dungeonRaidLockNote ? `<p class="menu-note">${escapeHtml(dungeonRaidLockNote)}</p>` : ''}
      <button type="button" class="btn red ${dungeonRaidReady ? '' : 'disabled'}" data-action="clan-dungeon-raid" ${dungeonRaidReady ? '' : 'aria-disabled="true"'}>Start Clan Dungeon Raid</button>
    </div>`;
  const rosterStatus = missing.length
    ? `<p class="clan-warn">Missing ${missing.map((c) => escapeHtml(c)).join(', ')}</p>`
    : `<p class="clan-ok">Roster ready</p>`;
  const queueReady = ready && bracket.floorMet;
  const body =
    section === 'battle'
      ? `<section class="clan-group">
          <h3 class="clan-group-label">Battle</h3>
          ${bracketCard}
          ${floorBlock}
          <p class="clan-kicker">Queue</p>
          <div class="clan-actions-row">
            ${clanActButton({
              action: 'clan-queue',
              label: 'Queue 4v4',
              variant: 'red',
              icon: ICON.swords,
              disabled: !queueReady,
            })}
            ${challengeBtn}
            ${clanActButton({ action: 'clan-practice', label: 'Queue vs AI', variant: 'stone', icon: ICON.skull })}
          </div>
          <p class="clan-kicker">Raid</p>
          ${raidCard}
          ${dungeonRaidCard}
          <p class="clan-kicker">Kits</p>
          ${gearLoadoutQuickBar(ctx)}
        </section>`
      : section === 'roster'
        ? `<section class="clan-group clan-roster-panel">
            <header class="clan-block-head">
              <h3 class="clan-group-label">Roster</h3>
              <span class="clan-count">${clan.members.length}/${CLAN_MAX_SIZE}</span>
            </header>
            <div class="class-pips">${classCheck}</div>
            ${rosterStatus}
            ${clanActButton({
              action: 'clan-recruit',
              label: 'Fill with AI',
              variant: 'stone',
              icon: CLAN_ICO.fill,
              extraClass: 'clan-fill-ai',
            })}
            ${pending.length ? `<div class="clan-pending"><b>Pending joins</b>${pendingRows}</div>` : ''}
            <div class="clan-roster" role="list">${rows}</div>
          </section>`
        : section === 'season'
          ? clanBoardPeek(ctx, g.simplifiedMenus ? 'town' : 'board')
          : `${banner}
            <section class="clan-group">
              <h3 class="clan-group-label">Clan</h3>
              <div class="clan-actions-row">
                ${inviteBtn}
                ${clanActButton({ action: 'clan-copy-code', label: 'Copy code', variant: 'stone', icon: CLAN_ICO.copy })}
                ${clanActButton({ action: 'clan-leave', label: 'Leave clan', variant: 'tan', icon: CLAN_ICO.leave })}
              </div>
            </section>`;
  return clanHallShell(section, enter, body);
}

function renderClanBoardPane(ctx: UIContext, opts: { embed?: boolean } = {}): string {
  const g = ctx.game;
  const seasonId = g.seasonNumber;
  const embed = !!opts.embed;

  // Live Postgres humans when fetched; always hybrid-fill with living AI dens
  // so a sparse cloud board (e.g. 3 player clans) still scrolls.
  const liveReady =
    ctx.clanBoardSource === 'live' &&
    ctx.clanBoardLive &&
    ctx.clanBoardSeasonId === seasonId &&
    ctx.clanBoardLive.length > 0;
  const board = g.seasonClanBoard(liveReady ? ctx.clanBoardLive : null);
  const hybridFill = liveReady && board.length > (ctx.clanBoardLive?.length ?? 0);

  const sourceLabel =
    ctx.clanBoardSource === 'loading'
      ? 'loading season standings…'
      : liveReady
        ? hybridFill
          ? 'live standings + local rivals'
          : 'live season standings'
        : 'local rival clans';

  const boardErr = ctx.clanBoardError
    ? `<p class="tagline clan-board-error" role="status">${escapeHtml(ctx.clanBoardError)}</p>`
    : '';

  const you = board.find((e) => e.isPlayer);
  const shown = board.slice(0, CLAN_BOARD_TOP_N);
  const rows = shown
    .map((e) => {
      const mine = e.isPlayer ? ' mine' : '';
      const losses = typeof e.losses === 'number' ? e.losses : 0;
      const forged = g.clanHasClanforgedBanner({
        code: e.code,
        rank: e.rank,
        isPlayer: e.isPlayer,
      })
        ? ' clanforged'
        : '';
      const codeAttr = e.code ? ` data-code="${escapeHtml(e.code)}"` : '';
      // Record = W–L only (member count used to leak into this cell and break alignment).
      return `<button type="button" class="lb-row tap${mine}${forged}" data-action="clan-inspect" data-rank="${e.rank}" data-name="${escapeHtml(e.name)}"${codeAttr} aria-label="Inspect ${escapeHtml(e.name)}">
        <span class="lb-rank">#${e.rank}</span>
        <span class="lb-name">${escapeHtml(e.name)}${e.isPlayer ? ' <em>you</em>' : ''}${forged ? ' <em class="crest">crest</em>' : ''}</span>
        <span class="lb-meta">${e.wins}W–${losses}L</span>
        <span class="lb-humans" title="Humans">${e.humans ?? 0}</span>
        <b class="lb-score">${fmt(e.score)}</b>
      </button>`;
    })
    .join('');
  const standings = you
    ? `<p class="lb-you">#${you.rank} · ${fmt(you.score)} · Humans ${you.humans ?? 0}</p>`
    : `<p class="lb-you">Create or join</p>`;

  const activity = g
    .livingAiActivityFeed()
    .slice(0, 6)
    .map((a) => {
      const cls = a.simulated ? 'sim' : 'played';
      return `<div class="lb-activity ${cls}"><span class="lb-activity-chip">${escapeHtml(a.chip)}</span><span>${escapeHtml(a.text)}</span></div>`;
    })
    .join('');
  const activityBlock = activity
    ? `<div class="lb-activity-list" aria-label="Recent clan fights"><b>Recent activity</b>${activity}</div>`
    : '';

  const wrapClass = embed ? 'clan-board-embed' : 'clan-panel';
  const rangeNote =
    shown.length > 0
      ? `Showing ranks 1–${shown[shown.length - 1]!.rank}${board.length > CLAN_BOARD_TOP_N ? ` of ${board.length}` : ''}.`
      : 'No clans on the board yet.';
  return `<div class="${wrapClass}">
    <div class="lb-hero">
      ${safeImg(asset('ui/season-board.webp'), { fallback: 'crest', width: 220, height: 220 })}
      <div>
        <b>Clan Leaderboard</b>
        <span>Season ${seasonId} · day ${g.seasonDay} · ${escapeHtml(sourceLabel)}</span>
      </div>
    </div>
    ${boardErr}
    ${standings}
    <div class="lb-list">
      <div class="lb-head" aria-hidden="true"><span class="lb-rank">#</span><span class="lb-name">Clan</span><span class="lb-meta">W–L</span><span class="lb-humans" title="Humans">Ppl</span><span class="lb-score">Score</span></div>
      <div class="lb-rows" role="list">${rows}</div>
    </div>
    ${activityBlock}
    <p class="menu-note">${escapeHtml(rangeNote)}</p>
  </div>`;
}

function nightscarPieces(g: UIContext['game']): number {
  let eq = 0;
  for (const slot of SLOTS) {
    if (g.save.gear[slot]?.setId === 'nightscar-regalia') eq += 1;
  }
  return Math.min(eq, 6);
}

type ServiceTile = {
  action: string;
  title: string;
  status: string;
  icon: string;
  featured?: boolean;
};

function serviceIcon(src: string, kind: 'glyph' | 'slim' | 'plate'): string {
  const className =
    kind === 'plate' ? 'svc-ico svc-ico-plate' : kind === 'slim' ? 'svc-ico svc-ico-slim' : 'svc-ico';
  return safeImg(src, {
    className,
    width: 64,
    height: 64,
    fallback: kind === 'plate' ? 'crest' : 'icon',
  });
}

function serviceTile(tile: ServiceTile, wide: boolean): string {
  const cls = ['btn', 'stone', 'svc-tile', tile.featured ? 'svc-featured' : '', wide ? 'svc-wide' : '']
    .filter(Boolean)
    .join(' ');
  return `<button type="button" class="${cls}" data-action="${tile.action}">
      <span class="svc-medal" aria-hidden="true">${tile.icon}</span>
      <span class="svc-copy"><b>${escapeHtml(tile.title)}</b><span class="svc-status">${escapeHtml(tile.status)}</span></span>
      <span class="svc-go" aria-hidden="true">${ICON.chevron}</span>
    </button>`;
}

/** Featured tiles span the row. An odd remainder spans the last cell so the grid has no hole. */
function serviceGrid(tiles: ServiceTile[]): string {
  const featured = tiles.filter((t) => t.featured);
  const rest = tiles.filter((t) => !t.featured);
  const lastWide = rest.length % 2 === 1;
  const html = [
    ...featured.map((t) => serviceTile(t, true)),
    ...rest.map((t, i) => serviceTile(t, lastWide && i === rest.length - 1)),
  ].join('');
  return `<section class="svc" aria-labelledby="svc-heading">
    <h3 id="svc-heading" class="clan-group-label">Services</h3>
    <div class="svc-grid">${html}</div>
  </section>`;
}

function renderClanTownPane(ctx: UIContext): string {
  const g = ctx.game;
  const day = g.seasonDay;
  const remain = fmtSeasonRemain(g.seasonRemainingMs);
  const tokens = g.save.clanTokens;
  const simplified = g.simplifiedMenus;
  const kits = g.gearPresets.filter(Boolean).length;
  const shopLeft = DAILY_SHOP_SIZE - g.save.shop.purchased.length;
  const ready = g.dailySlots().filter((s) => s.ready).length + (g.questReady() ? 1 : 0);
  const questStatus = ready > 0 ? `${ready} ready · Day ${day}/30` : `Day ${day}/30`;
  const nightscar = `Nightscar ${nightscarPieces(g)}/6`;

  const gearTiles: ServiceTile[] = simplified
    ? [
        {
          action: 'gear-hub',
          title: 'Arsenal',
          status: `${kits}/3 kits · ${nightscar} · ${fmt(g.save.dust)} dust`,
          icon: serviceIcon(asset('icons/gear-a/chest.webp'), 'glyph'),
          featured: true,
        },
      ]
    : [
        {
          action: 'blacksmith',
          title: 'Blacksmith',
          status: `${fmt(g.save.dust)} dust`,
          icon: serviceIcon(asset('icons/gear-a/weapon.webp'), 'slim'),
        },
        {
          action: 'gear-loadouts',
          title: 'Gear Loadouts',
          status: `${kits}/3 kits`,
          icon: serviceIcon(asset('icons/gear-a/chest.webp'), 'glyph'),
        },
        {
          action: 'set-progress',
          title: 'Set Tracker',
          status: nightscar,
          icon: serviceIcon(asset('icons/gear-j/chest.webp'), 'glyph'),
        },
      ];

  const tiles: ServiceTile[] = [
    ...gearTiles,
    {
      action: 'open-daily-shop',
      title: 'Daily Shop',
      status: `${shopLeft} left · ${fmt(g.save.gold)} gold`,
      icon: serviceIcon(navIcon('gold'), 'glyph'),
    },
    {
      action: 'season-board',
      title: 'Season Board',
      status: `Day ${day}/30 · ${remain}`,
      icon: serviceIcon(asset('ui/season-board.webp'), 'glyph'),
    },
    {
      action: 'clan-armorer',
      title: 'Clan Armorer',
      status: `${fmt(tokens)} tokens`,
      icon: serviceIcon(asset('icons/gear-k/weapon.webp'), 'slim'),
    },
    {
      action: 'quest-hub',
      title: 'Quest Hub',
      status: questStatus,
      icon: serviceIcon(asset('ui/quest-hub.webp'), 'plate'),
    },
  ];

  const boardBlock = simplified
    ? `<h3 class="pane-h">Leaderboard</h3>${renderClanBoardPane(ctx, { embed: true })}`
    : '';

  return `<div class="clan-panel">
    ${currencyStrip(ctx, { dust: false, keyTimer: false })}
    ${serviceGrid(tiles)}
    ${boardBlock}
    <button type="button" class="chip" data-action="settings" style="align-self:flex-start">Settings</button>
    <div class="tagline">Class locked: ${escapeHtml(g.save.heroClass)}</div>
  </div>`;
}

/** Clan tab — Hall / Leaderboard / Town services (or Hall | Services when simplified). */
export function renderClan(ctx: UIContext): string {
  const g = ctx.game;
  g.refreshClanTokenDay();
  const day = g.seasonDay;
  const remain = fmtSeasonRemain(g.seasonRemainingMs);
  const tokens = g.save.clanTokens;
  const earned = g.save.clanTokensEarnedToday;
  const simplified = g.simplifiedMenus;
  // Condensed shell folds Leaderboard into Services — don't leave a stranded board pane.
  const paneId = simplified && ctx.clanPane === 'board' ? 'town' : ctx.clanPane;
  if (paneId === 'board') ctx.refreshClanBoard();
  if (simplified && paneId === 'town') ctx.refreshClanBoard();
  if (paneId === 'hall' && hallSection(ctx) === 'season') ctx.refreshClanBoard();
  const pane =
    paneId === 'board'
      ? renderClanBoardPane(ctx)
      : paneId === 'town'
        ? renderClanTownPane(ctx)
        : renderClanHallPane(ctx);

  const standing = g.playerClanBoardStanding();
  return `<div class="pane-inner scroll clan-tab">
    <div class="tab-title">Clan <small>Season ${g.seasonNumber} · Day ${day}/30 · ${remain}</small></div>
    <div class="res-bar">
      <span class="res">${safeImg(asset('ui/clan-token.webp'), { width: 64, height: 64 })}${fmt(tokens)} <small>${earned}/${TOKEN_DAY_CAP} today · ${g.save.clanScoreWinsToday}/${SEASON_WIN_DAY_CAP} score</small></span>
      <span class="res">${safeImg(navIcon('crystal'), { width: 160, height: 118 })}${fmt(g.save.crystals)}</span>
      <span class="res">${standing?.wins ?? 0}W / ${standing?.losses ?? 0}L</span>
    </div>
    ${clanSubTabs(paneId === 'board' ? 'board' : paneId, simplified)}
    ${pane}
  </div>`;
}


export function actName(id: number): string {
  return getAct(id).name;
}

export function skillName(id: SkillId): string {
  return SKILL_BY_ID[id].name;
}
