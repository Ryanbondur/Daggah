import { SKILL_BY_ID } from '../data/skills';
import { defaultPrimary } from '../data/skills';
import { getDungeon, type NodeType } from '../data/acts';
import { xpToNext } from '../data/xp';
import { playSfx, unlockAudio } from '../game/audio';
import { hudEnergyValues } from './hudEnergy';
import { createHudDpsTracker } from './hudDps';
import { clearCastSkillBar, patchCastSkillBar } from './hudCastBar';
import { patchBattleSkillsControls, patchBattleSkillsPanel } from './battleSkillsPanel';
import { battleControlKind, bindBattleControl } from './battleControl';
import type { SkillId } from '../data/types';
import type { ClanLeaderboardEntry } from '../game/clan';
import {
  fetchLiveClanBoard,
  mergePlayerOntoBoard,
  type ClanBoardSource,
} from '../game/clanBoardClient';
import type { Game, RunResult } from '../game/game';
import { dpsBoardFromPlayback } from '../game/pvp';
import { formatKeyRegenLabel } from '../game/state';
import {
  claimApiErrorAnnounce,
  friendlyApiError,
  shouldAnnounceApiFailure,
} from '../util/apiErrors';
import { asset, heroSprite, itemIcon, navIcon, skillIcon } from './assets';
import type { AdventureDiff, CampPane, ClanHallSection, ClanPane, ModalOpts, Tab, UIContext } from './context';
import { fmt } from './context';
import { CLASS_PLAYSTYLES } from '../data/skills';
import type { PlaystyleId } from '../data/types';
import {
  showBag,
  showBlacksmith,
  showChat,
  showClanArmorer,
  showClanInspect,
  showClanQueueWait,
  showClassPick,
  showCompare,
  showDungeonKeyBuy,
  showGearHub,
  showGearLoadouts,
  showHero,
  showItemInfo,
  showLogin,
  showLastFight,
  showPvpResult,
  showResult,
  showSeasonBoard,
  showQuestHub,
  showSetProgress,
  showSettings,
  showRaidDuelQueue,
  maybeShowLoginGate,
  maybeShowWhatsNew,
} from './modals';
import { showSeasonCeremony } from './seasonCeremonyModal';
import { copyTextToClipboard } from './clipboard';
import { escapeHtml } from './escape';
import { activateModalFocus, type ModalFocusHandle } from './modalFocus';
import { renderAdventure, renderCamp, renderClan, renderSkill } from './panes';
import { ICON } from './svg';
import { portraitImgStyle } from './portrait';
import { tutorialHomeTab, tutorialTargetSelector } from '../data/tutorial';
import { tutorialCoachHtml } from './tutorialCoach';
import { HERO_CLASSES } from '../data/types';
import {
  assignSafeSrc,
  battleResultImageUrls,
  iconFallbackUri,
  installSafeImageHandler,
  portraitFallbackStyle,
  portraitFallbackUri,
  portraitImg,
  preloadImages,
  safeImg,
} from './safeImage';
import { prefetchHeavyScene } from './loadingScreen';

const NODE_ICON: Record<NodeType, string> = {
  camp: ICON.camp,
  trash: ICON.swords,
  elite: ICON.skull,
  miniboss: ICON.skull,
  boss: ICON.boss,
};

/** Skip a DOM write when the value already applied. Used for per-frame HUD styles. */
export function assignIfChanged(
  cache: Map<string, string>,
  key: string,
  value: string,
  apply: () => void,
): boolean {
  if (cache.get(key) === value) return false;
  cache.set(key, value);
  apply();
  return true;
}

export interface FightTrackNode {
  className: string;
  iconHtml: string;
  /** Null when the node has no percent label. Presence is part of the structure. */
  pct: string | null;
}

export interface FightTrack {
  mode: 'stage' | 'pvp';
  portalHtml: string | null;
  nodes: FightTrackNode[];
  score: string;
  dpsHtml: string | null;
  dpsText: string | null;
}

const trackStructure = new WeakMap<HTMLElement, string>();

export function fightTrackSignature(view: FightTrack): string {
  if (view.mode === 'pvp') return `pvp|${view.dpsHtml ? 1 : 0}`;
  return `stage|${view.portalHtml ? 1 : 0}|${view.nodes
    .map((n) => `${n.pct != null ? 'p' : 'n'}${n.className.split(' ').includes('boss') ? 'b' : ''}`)
    .join(',')}`;
}

export function fightTrackHtml(view: FightTrack): string {
  if (view.mode === 'pvp') {
    return `${view.portalHtml ?? ''}<span class="pvp-score">${view.score}</span>${view.dpsHtml ?? ''}`;
  }
  return (
    (view.portalHtml ?? '') +
    view.nodes
      .map(
        (n) =>
          `<span class="${n.className}">${n.iconHtml}${n.pct != null ? `<span class="pct">${n.pct}</span>` : ''}</span>`,
      )
      .join('')
  );
}

/**
 * Update the fight track without replacing its nodes when only classes,
 * the boss percent, or the 4v4 score text changed.
 */
export function applyFightTrack(track: HTMLElement, view: FightTrack): 'patched' | 'replaced' {
  const sig = fightTrackSignature(view);
  if (trackStructure.get(track) !== sig || track.childElementCount === 0) {
    track.innerHTML = fightTrackHtml(view);
    trackStructure.set(track, sig);
    return 'replaced';
  }
  if (view.mode === 'pvp') {
    const score = track.querySelector('.pvp-score');
    if (score && score.textContent !== view.score) score.textContent = view.score;
    const dps = track.querySelector('.pvp-dps-live');
    if (dps && view.dpsText != null && dps.textContent !== view.dpsText) dps.textContent = view.dpsText;
    return 'patched';
  }
  const nodes = track.querySelectorAll('.node');
  view.nodes.forEach((n, i) => {
    const el = nodes[i] as HTMLElement | undefined;
    if (!el) return;
    if (el.className !== n.className) el.className = n.className;
    const pct = el.querySelector('.pct');
    if (pct && n.pct != null && pct.textContent !== n.pct) pct.textContent = n.pct;
  });
  return 'patched';
}

export type PaneCommit = 'unchanged' | 'patched' | 'replaced';

function paneContentNodes(parent: Node): ChildNode[] {
  return [...parent.childNodes].filter((n) => !(n instanceof HTMLElement && n.id === 'tut-coach'));
}

function samePaneShape(a: Node, b: Node): boolean {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== Node.ELEMENT_NODE) return true;
  const ae = a as Element;
  const be = b as Element;
  if (ae.tagName !== be.tagName) return false;
  const ac = paneContentNodes(ae);
  const bc = paneContentNodes(be);
  if (ac.length !== bc.length) return false;
  for (let i = 0; i < ac.length; i++) {
    if (!samePaneShape(ac[i]!, bc[i]!)) return false;
  }
  return true;
}

const SAFE_IMG_LOAD_ATTRS = new Set(['src', 'data-ok', 'data-retry', 'data-gave-up', 'data-hydrating']);

function isSafeImg(el: Element): el is HTMLImageElement {
  return el instanceof HTMLImageElement && el.classList.contains('safe-img');
}

/** Apply markup attribute diffs without resetting live-only state such as image decode flags. */
function syncPaneAttrs(live: Element, prev: Element, next: Element): void {
  const safeImg = isSafeImg(live);
  const nextSrc = next.getAttribute('data-src') ?? '';
  const srcChanged = safeImg && (live.getAttribute('data-src') ?? '') !== nextSrc;

  for (const attr of [...live.attributes]) {
    if (safeImg && SAFE_IMG_LOAD_ATTRS.has(attr.name)) continue;
    if (!next.hasAttribute(attr.name) && prev.hasAttribute(attr.name)) live.removeAttribute(attr.name);
  }
  for (const attr of [...next.attributes]) {
    if (safeImg && SAFE_IMG_LOAD_ATTRS.has(attr.name)) continue;
    if (prev.getAttribute(attr.name) === attr.value) continue;
    if (attr.name === 'class') {
      const prevTokens = new Set((prev.getAttribute('class') ?? '').split(/\s+/).filter(Boolean));
      const nextTokens = attr.value.split(/\s+/).filter(Boolean);
      const extras = (live.getAttribute('class') ?? '')
        .split(/\s+/)
        .filter((token) => token && !prevTokens.has(token) && !nextTokens.includes(token));
      live.setAttribute('class', [...nextTokens, ...extras].join(' '));
      continue;
    }
    live.setAttribute(attr.name, attr.value);
  }

  if (srcChanged && live instanceof HTMLImageElement) {
    assignSafeSrc(live, nextSrc, next.getAttribute('data-fallback') || live.dataset.fallback || '');
  }
}

function patchPaneNode(live: Node, prev: Node, next: Node): void {
  if (live.nodeType === Node.TEXT_NODE) {
    if (live.textContent !== next.textContent) live.textContent = next.textContent;
    return;
  }
  if (live.nodeType !== Node.ELEMENT_NODE || prev.nodeType !== Node.ELEMENT_NODE || next.nodeType !== Node.ELEMENT_NODE) {
    return;
  }
  syncPaneAttrs(live as Element, prev as Element, next as Element);
  const liveKids = paneContentNodes(live);
  const prevKids = paneContentNodes(prev);
  const nextKids = paneContentNodes(next);
  for (let i = 0; i < liveKids.length; i++) patchPaneNode(liveKids[i]!, prevKids[i]!, nextKids[i]!);
}

function patchPaneDom(pane: HTMLElement, previousHtml: string, html: string): boolean {
  const prevTpl = document.createElement('template');
  prevTpl.innerHTML = previousHtml;
  const nextTpl = document.createElement('template');
  nextTpl.innerHTML = html;
  const live = paneContentNodes(pane);
  const prev = paneContentNodes(prevTpl.content);
  const next = paneContentNodes(nextTpl.content);
  if (live.length === 0 || live.length !== next.length || prev.length !== next.length) return false;
  for (let i = 0; i < live.length; i++) {
    if (!samePaneShape(live[i]!, next[i]!) || !samePaneShape(prev[i]!, next[i]!)) return false;
  }
  for (let i = 0; i < live.length; i++) patchPaneNode(live[i]!, prev[i]!, next[i]!);
  return true;
}

function paneScrollers(pane: HTMLElement): { sc: HTMLElement | null; lb: HTMLElement | null } {
  return {
    sc: pane.querySelector('.pane-inner.scroll'),
    lb: pane.querySelector('.lb-rows'),
  };
}

function readPaneScroll(pane: HTMLElement): { top: number; lb: number } {
  const { sc, lb } = paneScrollers(pane);
  return { top: sc?.scrollTop ?? 0, lb: lb?.scrollTop ?? 0 };
}

function writePaneScroll(pane: HTMLElement, pos: { top: number; lb: number }, reset: boolean): void {
  const { sc, lb } = paneScrollers(pane);
  if (sc) sc.scrollTop = reset ? 0 : pos.top;
  if (lb) lb.scrollTop = reset ? 0 : pos.lb;
}

/**
 * Apply pane markup without tearing down the DOM when nothing structural changed.
 * Identical markup is a no-op (no scroll read). Text and attribute changes patch
 * existing nodes so gear art, scroll, focus, inputs, tooltips, and the tutorial
 * plaque stay put. Camp chest gold updates aria-label every accrue tick; replacing
 * the pane for that hid every safe-img until decode and made equipped gear blink.
 */
export function commitPaneHtml(
  pane: HTMLElement,
  html: string,
  opts: { previous: string | null; keepScroll: boolean; resetScroll: boolean },
): PaneCommit {
  if (opts.previous === html && !opts.resetScroll) return 'unchanged';
  const canPatch = opts.previous !== null && pane.childNodes.length > 0;
  if (canPatch && patchPaneDom(pane, opts.previous!, html)) {
    if (opts.resetScroll) writePaneScroll(pane, { top: 0, lb: 0 }, true);
    return 'patched';
  }
  const scroll = opts.keepScroll && !opts.resetScroll ? readPaneScroll(pane) : null;
  const coach = pane.querySelector('#tut-coach');
  pane.innerHTML = html;
  if (coach instanceof HTMLElement && !pane.querySelector('#tut-coach')) {
    pane.insertBefore(coach, pane.firstChild);
  }
  if (opts.resetScroll) writePaneScroll(pane, { top: 0, lb: 0 }, true);
  else if (scroll) writePaneScroll(pane, scroll, false);
  return 'replaced';
}

/**
 * Reference popups close with one corner X. A "Close" footer button or a back chevron that only
 * closes is redundant once the X exists, so it is hidden (kept in the DOM for existing handlers).
 */
function addSheetCloseX(dim: HTMLElement): void {
  const sheet = dim.querySelector<HTMLElement>(':scope > .sheet');
  if (!sheet || sheet.querySelector('.close-x')) return;
  const closers = [...sheet.querySelectorAll<HTMLElement>('[data-action="close"], [data-action="bag-close"]')].filter(
    (el) => el.classList.contains('sheet-back') || el.textContent?.trim() === 'Close',
  );
  if (!closers.length) return;
  for (const el of closers) {
    el.classList.add('redundant-close');
    const btns = el.parentElement;
    if (btns?.classList.contains('btns') && btns.children.length === 1) btns.classList.add('solo-close');
  }
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'close-x';
  x.setAttribute('data-action', closers[0]!.getAttribute('data-action') ?? 'close');
  x.setAttribute('aria-label', 'Close');
  x.textContent = '×';
  sheet.appendChild(x);
}

export function mountUI(
  game: Game,
  root: HTMLElement,
  opts: { ensureStage: () => Promise<void> },
): { phaserParent: HTMLElement } {
  installSafeImageHandler();
  // Playtest/debug hook (Settings Playtest tools also cover most flows).
  (window as unknown as { __daggahGame?: Game }).__daggahGame = game;
  root.innerHTML = `
  <div id="frame">
    <section id="stage">
      <div id="phaser"></div>
      <div class="stage-vignette"></div>
      <button type="button" id="floor-drop" class="floor-drop" hidden aria-hidden="true" data-action="pickup-floor-drop"></button>
      <div class="stage-chrome">
        <div class="plate">
          <button type="button" class="avatar" data-action="hero" aria-label="Hero stats" title="Hero stats" style="${portraitFallbackStyle(game.save.heroClass)}">${portraitImg(game.save.heroClass, { id: 'hero-avatar' })}</button>
          ${safeImg(asset('ui/medallion.webp'), { className: 'avatar-ring', width: 112, height: 112 })}
          <div class="name">${safeImg(asset('ui/ribbon.webp'), { className: 'name-ribbon', width: 112, height: 40 })}<span>Adventurer I</span></div>
          <div class="power">${ICON.swords}<span id="cp">0</span></div>
          <div class="cp-rec" id="cp-rec"></div>
        </div>
        <div class="stage-title" id="stage-title"></div>
        <div class="track" id="track"></div>
        <div class="boss-bar" id="boss-bar" aria-hidden="true">
          <b class="boss-name" id="boss-name"></b>
          <div class="boss-hp"><span class="boss-skull">${ICON.boss}</span><i id="boss-fill"></i><em id="boss-pct"></em></div>
        </div>
        <button type="button" class="hud-cog" data-action="settings" aria-label="Settings" title="Settings">${safeImg(asset('ui/settings.webp'), { width: 64, height: 64 })}</button>
      </div>
      <button type="button" id="pvp-skip" class="pvp-skip" data-action="pvp-skip" hidden aria-label="Skip to end">Skip to end</button>
    </section>
    <section id="hud">
      <button type="button" class="hud-btn chat" data-action="chat" aria-label="Chat" title="Chat">${ICON.chat}</button>
      <button type="button" class="hud-btn fight" id="fight-toggle" data-action="toggle-battle" aria-label="Battle" title="Battle">${ICON.swords}</button>
      <div class="cast-skillbar" id="cast-skillbar" hidden aria-label="Equipped skills"></div>
      <div class="orb hp"><div class="ring"><div class="liquid"><div class="fill" id="hp-fill"></div></div></div><span class="val" id="hp-val"></span>${safeImg(asset('ui/gargoyle.webp'), { className: 'guard', fallback: 'crest', width: 415, height: 420 })}</div>
      <div class="orb en"><div class="ring"><div class="liquid"><div class="fill" id="en-fill"></div></div></div><span class="val" id="en-val"></span>${safeImg(asset('ui/hooded-statue.webp'), { className: 'guard', fallback: 'crest', width: 343, height: 420 })}</div>
      <span class="stack-pip" id="stack-pip" hidden></span>
      <div class="lvl-badge">${ICON.hex}<span id="lvl">1</span></div>
      <div class="xpbar"><div class="fill" id="xp-fill"></div><i class="notch" style="left:33%"></i><i class="notch" style="left:66%"></i><div class="txt" id="xp-txt"></div></div>
      <button type="button" class="speed-btn" id="speed" data-action="speed" aria-label="Battle speed" title="Battle speed">1x</button>
    </section>
    <div class="crystal-wallet" id="crystal-wallet" aria-live="polite">
      <span class="wallet-pill" title="Crystals">${safeImg(navIcon('crystal'), { width: 160, height: 118 })}<b id="crystal-val">0</b><button type="button" class="wallet-plus" data-action="wallet-crystals" aria-label="Earn crystals in Quests" title="Earn crystals">${safeImg(asset('ui/plus.webp'), { width: 48, height: 48 })}</button></span>
      <span class="wallet-pill" title="Gold">${safeImg(navIcon('gold'), { width: 160, height: 118 })}<b id="gold-val">0</b><button type="button" class="wallet-plus" data-action="wallet-gold" aria-label="Spend gold in the Shop" title="Spend gold in the Shop">${safeImg(asset('ui/plus.webp'), { width: 48, height: 48 })}</button></span>
    </div>
    <div class="quest-stack" id="quest-stack">
      <button type="button" class="quest-fab" id="quest-fab" data-action="quest-hub" aria-label="Quests" title="Quests">
        <span class="quest-fab-face" aria-hidden="true">
          <span class="quest-fab-glyph">${ICON.quest}</span>
          <span class="quest-fab-shine"></span>
        </span>
        <span class="quest-fab-bang" id="quest-fab-bang" hidden>!</span>
      </button>
      <button type="button" class="quest-fab camp-chest-fab" id="camp-chest-fab" data-action="camp-chest" aria-label="Camp chest" title="Camp chest">
        <span class="quest-fab-face" aria-hidden="true">
          <span class="quest-fab-glyph">${ICON.chest}</span>
          <span class="quest-fab-shine"></span>
        </span>
        <span class="quest-fab-bang" id="camp-chest-bang" hidden>!</span>
      </button>
      <span class="hud-dps" id="hud-dps" aria-hidden="true">0.0</span>
    </div>
    <section id="pane"></section>
    <nav id="nav">
      <button class="nav-btn" data-tab="camp">${safeImg(navIcon('camp'), { width: 160, height: 118 })}Camp</button>
      <button class="nav-btn" data-tab="skill">${safeImg(navIcon('skill'), { width: 160, height: 118 })}Skill<span class="new" id="new-badge" hidden>New</span></button>
      <div></div>
      <button class="nav-btn" data-tab="adventure">${safeImg(navIcon('adventure'), { width: 160, height: 118 })}Adventure</button>
      <button class="nav-btn" data-tab="clan">${safeImg(navIcon('clan'), { width: 160, height: 118 })}Clan</button>
      <button type="button" class="battle-btn" id="battle-btn" data-action="battle" aria-label="Battle" title="Battle">
        ${safeImg(asset('ui/battle-button.webp'), { className: 'frame-img', fallback: 'crest', width: 278, height: 320 })}
        <span class="skill-face">${safeImg(iconFallbackUri(), { id: 'battle-skill', width: 64, height: 64 })}</span>
        <span class="auto-lock" hidden aria-hidden="true">${ICON.lock}</span>
        <span class="cost" id="battle-cost">Battle</span>
      </button>
    </nav>
    <div id="toasts"></div>
    <div id="modal-root"></div>
  </div>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const frame = $('#frame');
  const pane = $('#pane');
  const modalRoot = $('#modal-root');
  const toasts = $('#toasts');

  let modalEl: HTMLElement | null = null;
  let modalOpts: ModalOpts = {};
  let modalFocus: ModalFocusHandle | null = null;
  const resultQueue: RunResult[] = [];
  let flash: string | null = null;
  let renderQueued = false;
  /** Only preserve scroll when re-rendering the same tab (equip/swap), not across tab switches. */
  let scrollTab: Tab | null = null;
  let clanBoardLive: ClanLeaderboardEntry[] | null = null;
  let clanBoardSource: ClanBoardSource = 'local';
  let clanBoardSeasonId: number | null = null;
  let clanBoardError: string | null = null;
  let clanBoardLoading = false;
  let clanBoardFetchedAt = 0;

  const ctx: UIContext = {
    game,
    tab: 'camp',
    clanPane: 'hall',
    clanHallSection: 'overview',
    clanHallEnter: false,
    campPane: 'gear',
    adventureDiff: 'normal',
    adventureFocusAct: null,
    skillStyle: CLASS_PLAYSTYLES[game.save.heroClass][0],
    skillBarFocus: null,
    skillSelected: null,
    skillStyleOpen: false,
    clanCreateOpen: false,
    get clanBoardLive() {
      return clanBoardLive;
    },
    get clanBoardSource() {
      return clanBoardSource;
    },
    get clanBoardSeasonId() {
      return clanBoardSeasonId;
    },
    get clanBoardError() {
      return clanBoardError;
    },
    refreshClanBoard(force = false) {
      const seasonId = game.seasonNumber;
      if (clanBoardSeasonId !== null && clanBoardSeasonId !== seasonId) {
        clanBoardLive = null;
        clanBoardSource = 'local';
        clanBoardError = null;
      }
      // Throttle retries with clanBoardFetchedAt. Do NOT treat source==='local' as
      // forever-stale — a failed live fetch + render() would otherwise storm the API.
      const stale =
        force ||
        clanBoardSeasonId !== seasonId ||
        Date.now() - clanBoardFetchedAt > 60_000;
      if (!stale || clanBoardLoading) return;
      clanBoardLoading = true;
      clanBoardSource = 'loading';
      const code = game.clan?.code ?? null;
      void fetchLiveClanBoard(seasonId, code).then((result) => {
        clanBoardLoading = false;
        clanBoardFetchedAt = Date.now();
        if (result.ok && result.entries.length > 0) {
          const player = game.playerClanBoardStanding();
          clanBoardLive = mergePlayerOntoBoard(result.entries, player);
          clanBoardSeasonId = seasonId;
          clanBoardSource = 'live';
          clanBoardError = null;
        } else if (clanBoardLive && clanBoardSeasonId === seasonId && clanBoardLive.length > 0) {
          // Keep last good live snapshot for this season.
          clanBoardSource = 'live';
          if (!result.ok && shouldAnnounceApiFailure({ error: result.reason, status: result.status })) {
            clanBoardError = friendlyApiError({
              error: result.reason,
              status: result.status,
              surface: 'leaderboard',
            });
            if (claimApiErrorAnnounce('leaderboard')) game.toast(clanBoardError, 'bad');
          }
        } else {
          clanBoardLive = null;
          clanBoardSeasonId = seasonId;
          clanBoardSource = 'local';
          if (!result.ok && shouldAnnounceApiFailure({ error: result.reason, status: result.status })) {
            clanBoardError = friendlyApiError({
              error: result.reason,
              status: result.status,
              surface: 'leaderboard',
            });
            if (claimApiErrorAnnounce('leaderboard')) game.toast(clanBoardError, 'bad');
          } else {
            clanBoardError = null;
          }
        }
        if (
          ctx.tab === 'clan' &&
          (ctx.clanPane === 'board' || (game.simplifiedMenus && ctx.clanPane === 'town'))
        ) {
          ctx.render();
        }
      });
    },
    get modalOpen() {
      return !!modalEl;
    },
    setTab(tab: Tab) {
      ctx.tab = tab;
      if (tab !== 'skill') ctx.skillBarFocus = null;
      if (tab === 'skill') game.markSkillsSeen();
      // Camp is the home stage; Adventure often leads to combat — warm Phaser for both.
      if (tab === 'camp' || tab === 'adventure') void opts.ensureStage();
      // Battle / Adventure loop lands on gear; Shop stays sticky until left intentionally.
      if (tab !== 'camp') ctx.campPane = 'gear';
      if (
        tab === 'clan' &&
        (ctx.clanPane === 'board' || (game.simplifiedMenus && ctx.clanPane === 'town'))
      ) {
        ctx.refreshClanBoard();
      }
      ctx.render();
    },
    ensureStage: () => opts.ensureStage(),
    openDailyShop() {
      ctx.campPane = 'shop';
      ctx.setTab('camp');
    },
    render() {
      if (renderQueued) return;
      renderQueued = true;
      requestAnimationFrame(() => {
        renderQueued = false;
        renderNow();
      });
    },
    openModal(html, opts = {}) {
      if (modalEl) closeModalInternal(false, { restoreFocus: false });
      // Level-up banners sit under the dim and read as garbled overlays on compare/sheets.
      frame.querySelectorAll('.levelup').forEach((el) => el.remove());
      const dim = document.createElement('div');
      dim.className = `dim ${opts.className ?? ''}`;
      dim.innerHTML = html;
      addSheetCloseX(dim);
      dim.addEventListener('click', (ev) => {
        if (ev.target === dim || (ev.target as HTMLElement).classList.contains('cmp') || (ev.target as HTMLElement).classList.contains('cmp-wrap')) {
          opts.onDismiss?.();
        }
      });
      modalRoot.appendChild(dim);
      modalEl = dim;
      modalOpts = opts;
      game.paused = true;
      clearTutorialCoach();
      // Focus first control, trap Tab, Escape dismisses when onDismiss is set.
      modalFocus = activateModalFocus(dim, { onEscape: opts.onDismiss });
      return dim;
    },
    closeModal() {
      closeModalInternal(true);
    },
    showCompare: (id, src) => showCompare(ctx, id, src),
    showBag: () => showBag(ctx),
    showHero: () => showHero(ctx),
    showSettings: () => showSettings(ctx),
    showLogin: (opts) => showLogin(ctx, opts),
    showChat: () => showChat(ctx),
    showItemInfo: (slot) => showItemInfo(ctx, slot),
    showClassPick: () => showClassPick(ctx),
    showClanHall: () => {
      ctx.clanPane = 'hall';
      ctx.setTab('clan');
    },
    showSeasonBoard: () => showSeasonBoard(ctx),
    showQuestHub: (tab) => showQuestHub(ctx, tab),
    showClanInspect: (entry) => showClanInspect(ctx, entry),
    showClanArmorer: () => showClanArmorer(ctx),
    showBlacksmith: () => showBlacksmith(ctx),
    showSetProgress: () => showSetProgress(ctx),
    showGearLoadouts: () => showGearLoadouts(ctx),
    showGearHub: (tab) => showGearHub(ctx, tab),
    flashSlot(slot) {
      flash = slot;
    },
  };

  function closeModalInternal(resume: boolean, focusOpts: { restoreFocus?: boolean } = {}): void {
    if (!modalEl) return;
    const restoreFocus = focusOpts.restoreFocus !== false;
    modalFocus?.release({ restore: restoreFocus });
    modalFocus = null;
    modalEl.remove();
    modalEl = null;
    modalOpts.onClose?.();
    modalOpts = {};
    if (resume) game.paused = false;
    ctx.render();
  }

  // ---- rendering ----------------------------------------------------------

  function syncLandscapePhoneClass(): void {
    frame.classList.toggle('landscape-phone', game.landscapePhoneUi);
  }

  /** Step id we already snapped a tab for. Later navigation stays with the player. */
  let coachStepId: string | null = null;

  function clearTutorialCoach(): void {
    frame.classList.remove('tut-on');
    frame.querySelector('#tut-coach')?.remove();
    frame.querySelector('#tut-ring')?.remove();
    frame.querySelectorAll('.tut-spot').forEach((el) => el.classList.remove('tut-spot'));
  }

  /** Gold ring that is not clipped by the parchment. Landscape nav uses the icon so it misses the quest button. */
  function placeTutorialRing(target: Element | null): void {
    if (!target) return;
    const landscape = frame.classList.contains('landscape-phone');
    const nav = target.classList.contains('nav-btn');
    const round = target.classList.contains('round-btn');
    if (!round && !(landscape && nav)) return;
    const focus = nav ? (target.querySelector('img') ?? target) : target;
    const r = focus.getBoundingClientRect();
    const host = frame.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const ring = document.createElement('div');
    ring.id = 'tut-ring';
    if (round) ring.classList.add('round');
    const pad = 3;
    ring.style.left = `${r.left - host.left - pad}px`;
    ring.style.top = `${r.top - host.top - pad}px`;
    ring.style.width = `${r.width + pad * 2}px`;
    ring.style.height = `${r.height + pad * 2}px`;
    frame.appendChild(ring);
  }

  function prepareTutorialTab(): void {
    const step = game.save.classPicked && !modalEl ? game.tutorialStep : null;
    if (!step || coachStepId === step.id) return;
    coachStepId = step.id;
    ctx.tab = tutorialHomeTab(step);
  }

  function paintTutorialCoach(): void {
    /* Keep the plaque off the fight plane — combat chrome already owns the mid strip. */
    const fighting = game.inBattle || game.mode === 'pvp';
    const step = game.save.classPicked && !modalEl && !fighting ? game.tutorialStep : null;
    clearTutorialCoach();
    if (!step) {
      if (!game.tutorialIsActive) coachStepId = null;
      return;
    }
    frame.classList.add('tut-on');
    pane.insertAdjacentHTML('afterbegin', tutorialCoachHtml(step, game.save.tutorial.step));
    const spot = frame.querySelector(tutorialTargetSelector(step.target));
    spot?.classList.add('tut-spot');
    if (step.target === 'arsenal' && spot instanceof HTMLElement) {
      spot.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    placeTutorialRing(spot);
  }

  /** Avoid clearing the plaque (and measuring the ring) when the step did not change. */
  let coachPaintKey: string | null = null;
  function paintTutorialCoachIfNeeded(): void {
    const fighting = game.inBattle || game.mode === 'pvp';
    const step = game.save.classPicked && !modalEl && !fighting ? game.tutorialStep : null;
    const key = step
      ? `${step.id}|${game.save.tutorial.step}|${ctx.tab}|${frame.classList.contains('landscape-phone') ? 1 : 0}`
      : fighting
        ? 'hidden-fight'
        : '';
    const alive = !!frame.querySelector('#tut-coach');
    if (coachPaintKey === key && (key === '' || key === 'hidden-fight' ? !alive : alive)) return;
    coachPaintKey = key;
    paintTutorialCoach();
  }

  let lastPaneHtml: string | null = null;

  function paneMarkup(): string {
    switch (ctx.tab) {
      case 'camp':
        return renderCamp(ctx);
      case 'skill':
        return renderSkill(ctx);
      case 'adventure':
        return renderAdventure(ctx);
      case 'clan':
        return renderClan(ctx);
    }
  }

  function renderNow(): void {
    game.syncGlobalSeason();
    syncLandscapePhoneClass();
    prepareTutorialTab();
    const wide = ctx.tab !== 'camp';
    pane.classList.toggle('wide', wide);
    const clanEnter = ctx.clanHallEnter;
    const keepScroll = scrollTab === ctx.tab && !clanEnter;
    const html = paneMarkup();
    const paneAction = commitPaneHtml(pane, html, {
      previous: lastPaneHtml,
      keepScroll,
      resetScroll: clanEnter,
    });
    lastPaneHtml = html;
    scrollTab = ctx.tab;
    ctx.clanHallEnter = false;
    if (flash) {
      pane.querySelector(`.slot[data-slot="${flash}"]`)?.classList.add('flash');
      flash = null;
    }
    root.querySelectorAll<HTMLElement>('.nav-btn[data-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === ctx.tab);
    });
    paintTutorialCoachIfNeeded();
    updateStageChrome(paneAction !== 'unchanged');
    if (paneAction === 'replaced') warmVisibleImages();
  }

  let pvpArtKey = '';
  function warmVisibleImages(): void {
    const gearUrls = Object.values(game.save.gear).flatMap((item) => (item ? [itemIcon(item)] : []));
    const skillUrls = game.save.loadout.map((id) => skillIcon(id));
    const roster = game.save.clan?.members.map((m) => heroSprite(m.heroClass)) ?? [];
    void preloadImages([
      ...HERO_CLASSES.map((heroClass) => heroSprite(heroClass)),
      asset('bg/bg-clan-arena.jpg'),
      asset('ui/clan-hall.webp'),
      asset('ui/clanforged-banner.webp'),
      ...gearUrls,
      ...skillUrls,
      ...roster,
    ]);
  }

  function warmPvpArt(): void {
    const pb = game.pvpPlayback;
    if (game.mode !== 'pvp' || !pb) return;
    const key = pb.fighters.map((f) => f.heroClass).join(',');
    if (key === pvpArtKey) return;
    pvpArtKey = key;
    void preloadImages(battleResultImageUrls(pb.fighters.map((f) => f.heroClass), asset('bg/bg-clan-arena.jpg')));
  }

  let lastTrackKey = '';
  function updateStageChrome(force = false): void {
    const title = game.title;
    const titleEl = $('#stage-title');
    const m = title.match(/^(\[[^\]]+\])\s+(.*?)\s+(\d+-\d+)$/);
    const html = m
      ? `${escapeHtml(m[1]!)} ${escapeHtml(m[2]!)}<br />${escapeHtml(m[3]!)}`
      : escapeHtml(title);
    if (titleEl.innerHTML !== html) titleEl.innerHTML = html;
    setText('#cp', fmt(game.cp));
    const power = game.stagePowerReadout();
    const recEl = $('#cp-rec');
    const recHtml = `vs ${fmt(power.recCp)}${power.underpowered ? ' · farm' : ''}`;
    if (recEl.textContent !== recHtml) {
      recEl.textContent = recHtml;
      recEl.classList.toggle('low', power.underpowered);
    }
    const av = $('#hero-avatar') as HTMLImageElement | null;
    if (av && av.dataset.src !== heroSprite(game.save.heroClass)) {
      assignSafeSrc(av, heroSprite(game.save.heroClass), portraitFallbackUri(game.save.heroClass));
      av.setAttribute('style', `${portraitImgStyle(game.save.heroClass)};height:auto`);
      av.parentElement?.style.setProperty('--portrait-fallback', `url('${portraitFallbackUri(game.save.heroClass)}')`);
    }

    const nodes = game.trackNodes;
    const cur = game.currentNodeIndex;
    const pct = game.progressPct;
    const pb = game.pvpPlayback;
    const pvpScore = pb ? `${pb.result.allyKills}-${pb.result.enemyKills}@${pb.nextIdx}` : '';
    const key = `${nodes.join(',')}|${cur}|${pct}|${game.inBattle}|${game.mode}|${pvpScore}`;
    if (key === lastTrackKey && !force) return;
    lastTrackKey = key;
    const track = $('#track');
    if (game.mode === 'pvp' && pb) {
      // Count kills already applied in playback for a live score pip + top DPS.
      let allyK = 0;
      let enemyK = 0;
      for (let i = 0; i < pb.nextIdx; i++) {
        const ev = pb.result.playback[i];
        if (ev?.t !== 'kill') continue;
        if (ev.team === 'ally') allyK += 1;
        else enemyK += 1;
      }
      const board = dpsBoardFromPlayback(pb.result.fighters, pb.result.playback, pb.nextIdx, Math.max(0.1, pb.t));
      const lead = board.find((e) => e.team === 'ally' && e.damage > 0);
      const dpsText = lead ? `MVP ${lead.name} · ${fmt(lead.damage)}` : null;
      applyFightTrack(track, {
        mode: 'pvp',
        portalHtml: `<span class="portal">${ICON.swords}</span>`,
        nodes: [],
        score: `${allyK}–${enemyK}`,
        dpsHtml: dpsText
          ? `<span class="pvp-dps-live" title="Top ally DPS">${escapeHtml(dpsText)}</span>`
          : null,
        dpsText,
      });
      return;
    }
    applyFightTrack(track, {
      mode: 'stage',
      portalHtml: game.inBattle ? `<span class="portal">${ICON.portal}</span>` : null,
      nodes: nodes.map((n, i) => {
        const className = ['node', n === 'boss' ? 'boss' : '', i === cur && game.inBattle ? 'cur' : '', i < cur ? 'done' : '']
          .filter(Boolean)
          .join(' ');
        const showPct = n === 'boss' && pct > 0 && pct < 100;
        return { className, iconHtml: NODE_ICON[n], pct: showPct ? `${pct}%` : null };
      }),
      score: '',
      dpsHtml: null,
      dpsText: null,
    });
  }

  function updateHud(): void {
    warmPvpArt();
    const b = game.battle;
    const inPvp = game.mode === 'pvp';
    const inBattle = (game.inBattle && !!b) || inPvp;
    frame.classList.toggle('idle', !inBattle);
    frame.classList.toggle('fighting', inBattle);
    const totals = game.totals;
    const playerF = inPvp ? game.pvpPlayback?.fighters.find((f) => f.isPlayer) : null;
    const hpMax = inBattle && b ? b.hero.maxHp : playerF ? playerF.maxHp : totals.stats.hp;
    const hp = inBattle && b ? Math.max(0, b.hero.hp) : playerF ? Math.max(0, playerF.hp) : hpMax;
    // Camp / idle: Energy tops off like HP.
    // PvP playback snaps have no Energy field — fall through to full orb while the fight HUD focuses HP.
    const { energy: en, maxEnergy: enMax } = hudEnergyValues({
      battle: b && game.inBattle ? b.hero : null,
      level: game.save.level,
    });
    const hpFill = $('#hp-fill');
    const enFill = $('#en-fill');
    const xpFill = $('#xp-fill');
    const hpPct = `${(hp / hpMax) * 100}%`;
    const enPct = `${(en / enMax) * 100}%`;
    assignIfChanged(hudStyle, 'hp', hpPct, () => {
      hpFill.style.height = hpPct;
    });
    assignIfChanged(hudStyle, 'en', enPct, () => {
      enFill.style.height = enPct;
    });
    setText('#hp-val', fmt(hp));
    setText('#en-val', fmt(en));
    const need = xpToNext(game.save.level);
    setText('#lvl', String(game.save.level));
    setText('#xp-txt', need ? `${fmt(game.save.xp)}/${fmt(need)}` : 'MAX');
    const xpPct = need ? `${(game.save.xp / need) * 100}%` : '100%';
    assignIfChanged(hudStyle, 'xp', xpPct, () => {
      xpFill.style.width = xpPct;
    });
    const bossFoe = inBattle && !inPvp && b ? b.alive.find((e) => e.def.role === 'boss' && e.maxHp > 0) : undefined;
    frame.classList.toggle('boss-fight', !!bossFoe);
    if (bossFoe) {
      const bossPct = Math.max(0, Math.min(100, (bossFoe.hp / bossFoe.maxHp) * 100));
      setText('#boss-name', bossFoe.def.name);
      setText('#boss-pct', `${bossPct.toFixed(1)}%`);
      assignIfChanged(hudStyle, 'boss-fill', bossPct.toFixed(2), () => {
        $('#boss-fill').style.width = `${bossPct}%`;
      });
    }
    const fightBtn = $('#fight-toggle');
    fightBtn.classList.toggle('on', inBattle);
    let fightLabel = 'Battle';
    let fightIcon = ICON.swords;
    if (inPvp) {
      fightLabel = game.canSkipPvpPlayback ? 'Skip to end' : 'Skip locked';
      fightIcon = ICON.skip;
    } else if (inBattle) {
      // Stage and dungeon share this control: leave the run and return to camp.
      fightLabel = 'Retreat';
      fightIcon = ICON.retreat;
    }
    if (fightBtn.dataset.glyph !== fightLabel) {
      fightBtn.dataset.glyph = fightLabel;
      fightBtn.setAttribute('aria-label', fightLabel);
      fightBtn.title = fightLabel;
      fightBtn.innerHTML = fightIcon;
    }
    const speedBtn = $('#speed');
    setText('#speed', `${game.speed}x`);
    const speedLabel = game.clanFightSpeedLocked ? 'Clan 4v4 locked to 1x' : `Battle speed ${game.speed}x`;
    speedBtn.classList.toggle('locked', game.clanFightSpeedLocked);
    assignIfChanged(hudStyle, 'speed-label', speedLabel, () => {
      speedBtn.title = speedLabel;
      speedBtn.setAttribute('aria-label', speedLabel);
    });
    const speedDisabled = game.clanFightSpeedLocked ? 'true' : 'false';
    assignIfChanged(hudStyle, 'speed-dis', speedDisabled, () => {
      speedBtn.setAttribute('aria-disabled', speedDisabled);
    });
    setText('#crystal-val', fmt(game.save.crystals));
    setText('#gold-val', fmt(game.save.gold));
    const newSkills = !game.newSkillsAvailable;
    assignIfChanged(hudStyle, 'new-badge', newSkills ? '1' : '0', () => {
      $('#new-badge').hidden = newSkills;
    });
    const questFab = $('#quest-fab');
    /* Stage discs stay off. Quests live on Camp and Clan Services; chest lives on Camp. */
    const hideQuestFab = true;
    assignIfChanged(hudStyle, 'quest-hide', hideQuestFab ? '1' : '0', () => {
      questFab.hidden = hideQuestFab;
      questFab.setAttribute('aria-hidden', hideQuestFab ? 'true' : 'false');
    });
    const questPing = game.questReady() || game.dailyReady();
    const bang = $('#quest-fab-bang');
    assignIfChanged(hudStyle, 'quest-bang', questPing ? '1' : '0', () => {
      bang.hidden = !questPing;
    });
    questFab.classList.toggle('ready', questPing);

    const chestFab = $('#camp-chest-fab');
    const hideChestFab = true;
    assignIfChanged(hudStyle, 'chest-hide', hideChestFab ? '1' : '0', () => {
      chestFab.hidden = hideChestFab;
      chestFab.setAttribute('aria-hidden', hideChestFab ? 'true' : 'false');
    });
    const chestReady = game.campChestGoldPreview > 0;
    const chestBang = $('#camp-chest-bang');
    assignIfChanged(hudStyle, 'chest-bang', chestReady ? '1' : '0', () => {
      chestBang.hidden = !chestReady;
    });
    chestFab.classList.toggle('ready', chestReady);
    const chestTitle = chestReady
      ? `Camp chest · ${fmt(game.campChestGoldPreview)} gold`
      : 'Camp chest';
    assignIfChanged(hudStyle, 'chest-title', chestTitle, () => {
      chestFab.title = chestTitle;
      chestFab.setAttribute('aria-label', chestTitle);
    });

    const dpsEl = $('#hud-dps');
    const liveDmg = liveHeroDamage();
    const dpsActive = !!liveDmg;
    const dpsRun = liveDmg?.run ?? null;
    // Reset when a run/match starts or ends. Wave walks keep the same run object.
    if (dpsRun !== hudDpsRun || dpsActive !== hudDpsCombat) {
      hudDps.reset();
      hudDpsRun = dpsRun;
      hudDpsCombat = dpsActive;
      if (dpsRun) hudDpsRunSeq += 1;
    }
    const dpsView = liveDmg
      ? hudDps.sample(liveDmg.t, liveDmg.dmg, true, hudDpsRunSeq)
      : hudDps.sample(0, 0, false);
    assignIfChanged(hudStyle, 'dps-text', dpsView.text, () => {
      dpsEl.textContent = dpsView.text;
    });
    assignIfChanged(hudStyle, 'dps-live', dpsView.live ? '1' : '0', () => {
      dpsEl.classList.toggle('live', dpsView.live);
    });

    const btn = $('#battle-btn');
    const liveFight = !!(game.inBattle && b) && !inPvp;
    btn.classList.toggle('fighting', liveFight || inPvp);
    const loadout = game.heroInput().loadout;
    const prim = game.save.primary && loadout.includes(game.save.primary) ? game.save.primary : defaultPrimary(loadout);
    const bracing = !!(liveFight && b && b.bracing);
    const cleaning = !!(liveFight && b && b.cleanSecondsLeft > 0 && !bracing);
    const autoOn = game.autoCast;
    const autoLocked = liveFight && !game.autoCastUnlocked;
    let battleLabel = 'Battle';
    if (inPvp) battleLabel = game.canSkipPvpPlayback ? 'Skip to end' : 'Watch fight';
    else if (bracing) battleLabel = 'Brace';
    else if (liveFight) battleLabel = autoLocked ? 'AUTO locked' : autoOn ? 'AUTO on' : 'AUTO off';
    const pip = $('#stack-pip');
    const pipLabel = liveFight && b ? (b.stackLabel ?? '') : '';
    if (pip.textContent !== pipLabel) pip.textContent = pipLabel;
    pip.hidden = !pipLabel;
    if (btn.getAttribute('aria-label') !== battleLabel) {
      btn.setAttribute('aria-label', battleLabel);
      btn.title = battleLabel;
    }
    const pvpSkipBtn = $('#pvp-skip');
    const canSkipPvp = inPvp && game.canSkipPvpPlayback;
    assignIfChanged(hudStyle, 'pvp-skip', canSkipPvp ? '1' : '0', () => {
      pvpSkipBtn.hidden = !canSkipPvp;
    });
    const setCd = (value: string) => {
      assignIfChanged(hudStyle, 'cd', value, () => {
        btn.style.setProperty('--cd', value);
      });
    };
    btn.classList.toggle('auto-on', liveFight && !bracing && autoOn && !autoLocked);
    btn.classList.toggle('auto-off', liveFight && !bracing && !autoOn && !autoLocked);
    btn.classList.toggle('auto-locked', autoLocked && !bracing);
    btn.setAttribute('aria-disabled', autoLocked && !bracing ? 'true' : 'false');
    const navLock = btn.querySelector('.auto-lock');
    if (navLock instanceof HTMLElement) navLock.hidden = !(autoLocked && !bracing);
    if (inPvp) {
      btn.classList.remove('ready', 'clean', 'brace', 'auto-on', 'auto-off');
      setCd('0%');
      const costEl = $('#battle-cost');
      const skipLabel = canSkipPvp ? 'Skip' : 'Watch';
      if (costEl.textContent !== skipLabel) costEl.textContent = skipLabel;
    } else if (liveFight && b) {
      setCd('0%');
      const costEl = $('#battle-cost');
      if (bracing) {
        btn.classList.remove('auto-on', 'auto-off');
        if (costEl.textContent !== 'Brace') costEl.textContent = 'Brace';
      } else {
        const label = 'AUTO';
        if (costEl.textContent !== label) costEl.textContent = label;
      }
      btn.classList.remove('ready', 'clean');
      btn.classList.toggle('brace', bracing);
    } else {
      btn.classList.remove('ready', 'clean', 'brace', 'auto-on', 'auto-off', 'auto-locked', 'fighting');
      btn.setAttribute('aria-disabled', 'false');
      const idleLock = btn.querySelector('.auto-lock');
      if (idleLock instanceof HTMLElement) idleLock.hidden = true;
      setCd('0%');
      const costEl = $('#battle-cost');
      if (costEl.textContent !== 'Battle') costEl.textContent = 'Battle';
    }

    // Equipped skills: patch cooldown/ready in place (never rebuild per tick).
    // Camp fight pane already shows the castable row, so the HUD strip stays
    // for Skill / Adventure / Clan tabs where that pane is covered.
    const skillBar = $('#cast-skillbar');
    const paneSkills = pane.querySelector('#battle-skills');
    const paneHasSkills = paneSkills instanceof HTMLElement;
    const showHudSkills = liveFight && !paneHasSkills;
    assignIfChanged(hudStyle, 'skillbar-hide', showHudSkills ? '0' : '1', () => {
      skillBar.hidden = !showHudSkills;
    });
    if (liveFight && b) {
      if (showHudSkills) patchCastSkillBar(skillBar, loadout, b, prim, cleaning);
      else clearCastSkillBar(skillBar);
      if (paneHasSkills) {
        patchBattleSkillsPanel(paneSkills, loadout, b, prim, cleaning, game.save.level);
        patchBattleSkillsControls(pane, {
          speed: game.speed,
          speedLocked: game.clanFightSpeedLocked,
          autoOn,
          autoLocked,
        });
      }
    } else {
      clearCastSkillBar(skillBar);
    }
    updateStageChrome();
    syncFloorDrop();
  }

  let floorDropId: string | null = null;
  function syncFloorDrop(): void {
    const host = $('#floor-drop');
    const item = game.floorDrop;
    if (!item) {
      if (floorDropId) {
        host.hidden = true;
        host.setAttribute('aria-hidden', 'true');
        host.removeAttribute('aria-label');
        host.replaceChildren();
        host.className = 'floor-drop';
        delete host.dataset.itemId;
        floorDropId = null;
      }
      return;
    }
    if (floorDropId === item.id && !host.hidden) return;
    floorDropId = item.id;
    host.hidden = false;
    host.setAttribute('aria-hidden', 'false');
    host.setAttribute('aria-label', `Pick up ${item.name}`);
    host.className = `floor-drop r-${item.rarity}`;
    host.dataset.itemId = item.id;
    host.innerHTML = safeImg(itemIcon(item), {
      className: 'floor-drop-art',
      fallback: 'icon',
      width: 96,
      height: 96,
      alt: '',
    });
  }

  const hudStyle = new Map<string, string>();
  const textCache = new Map<string, string>();
  const hudDps = createHudDpsTracker();
  let hudDpsCombat = false;
  let hudDpsRun: object | null = null;
  let hudDpsRunSeq = 0;
  function setText(sel: string, v: string): void {
    if (textCache.get(sel) === v) return;
    textCache.set(sel, v);
    $(sel).textContent = v;
  }

  /**
   * Run-scoped damage for the HUD DPS meter (stage/dungeon/raid or 4v4).
   * `t` / `dmg` accumulate across waves; a new Battle or playback is a new run.
   */
  function liveHeroDamage(): { t: number; dmg: number; run: object } | null {
    if (game.mode === 'pvp' && game.pvpPlayback) {
      const pb = game.pvpPlayback;
      const me = pb.fighters.find((f) => f.isPlayer);
      if (!me) return { t: pb.t, dmg: 0, run: pb };
      let dmg = 0;
      const end = Math.min(pb.nextIdx, pb.result.playback.length);
      for (let i = 0; i < end; i++) {
        const ev = pb.result.playback[i]!;
        if ((ev.t !== 'hit' && ev.t !== 'skill') || ev.dmg == null) continue;
        if (ev.team !== me.team || ev.actor !== me.name) continue;
        dmg += ev.dmg;
      }
      // One 4v4 playback = one match; a new match creates a new playback.
      return { t: Math.max(0, pb.t), dmg, run: pb };
    }
    const b = game.battle;
    // Keep metering through walk/rest between waves until the run ends.
    if (game.inBattle && b) {
      return {
        t: b.runFightElapsed,
        dmg: b.heroDamageDealt,
        run: b,
      };
    }
    return null;
  }

  // ---- events -------------------------------------------------------------

  game.on((e) => {
    switch (e.t) {
      case 'change':
      case 'run':
        ctx.render();
        break;
      case 'season-reset':
        if (game.pendingSeasonCeremony()) showSeasonCeremony(ctx);
        else if (!game.save.classPicked) showClassPick(ctx);
        break;
      case 'character-reset':
        if (!game.save.classPicked) showClassPick(ctx);
        break;
      case 'chat':
        // System feed left the HUD; full log stays in the chat modal.
        break;
      case 'battle': {
        const ev = e.ev;
        if (ev.t === 'hit') playSfx(ev.crit ? 'crit' : 'hit', game.muted);
        else if (ev.t === 'skill') playSfx('skill', game.muted);
        else if (ev.t === 'heroHit') playSfx('heroHit', game.muted);
        break;
      }
      case 'pvpFx': {
        if (e.ev.t === 'skill') playSfx('skill', game.muted);
        else if (e.ev.t === 'hit' || e.ev.t === 'kill') playSfx(e.ev.crit ? 'crit' : 'hit', game.muted);
        break;
      }
      case 'toast': {
        const t = document.createElement('div');
        t.className = `toast ${e.kind}`;
        t.textContent = e.text;
        toasts.appendChild(t);
        setTimeout(() => t.remove(), 2700);
        while (toasts.children.length > 3) toasts.firstElementChild?.remove();
        break;
      }
      case 'levelUp': {
        if (modalEl) break;
        const el = document.createElement('div');
        el.className = 'levelup';
        const skills = e.newSkills.map((id) => escapeHtml(SKILL_BY_ID[id].name));
        el.innerHTML = `<b>Level ${e.level}!</b>${skills.length ? `<span>New skill: ${skills.join(', ')}</span>` : ''}`;
        frame.appendChild(el);
        setTimeout(() => el.remove(), 3300);
        break;
      }
      case 'result':
        resultQueue.push(e.result);
        break;
      case 'pvp':
        if (modalEl) closeModalInternal(false, { restoreFocus: false });
        // Victory sheet first; Clan chest auto-claims ~2s later (no tap).
        showPvpResult(ctx, e.result, e.tokens);
        break;
      default:
        break;
    }
  });

  // ---- input --------------------------------------------------------------

  /** Await Phaser boot before combat; toast if the chunk is still downloading. */
  async function withStage(run: () => void): Promise<void> {
    const tip = window.setTimeout(() => game.toast('Loading combat…', 'info'), 180);
    try {
      await opts.ensureStage();
    } finally {
      window.clearTimeout(tip);
    }
    run();
  }

  frame.addEventListener('pointerdown', () => unlockAudio(), { once: true });

  let gearStatTipTimer = 0;
  function clearGearStatTip(): void {
    if (gearStatTipTimer) {
      window.clearTimeout(gearStatTipTimer);
      gearStatTipTimer = 0;
    }
    frame.querySelectorAll('.gear-combat-readout .gcr-tip').forEach((n) => n.remove());
  }
  function showGearStatTip(host: HTMLElement, text: string): void {
    const tipText = text.trim();
    if (!tipText) return;
    const root = host.closest('.gear-combat-readout');
    if (!root) return;
    clearGearStatTip();
    const tip = document.createElement('div');
    tip.className = 'gcr-tip';
    tip.setAttribute('role', 'status');
    tip.textContent = tipText;
    root.appendChild(tip);
    gearStatTipTimer = window.setTimeout(() => {
      tip.remove();
      gearStatTipTimer = 0;
    }, 2200);
  }

  let statTipHoldTimer = 0;
  const cancelStatTipHold = (): void => {
    if (statTipHoldTimer) {
      window.clearTimeout(statTipHoldTimer);
      statTipHoldTimer = 0;
    }
  };
  frame.addEventListener('pointerdown', (ev) => {
    const host = (ev.target as HTMLElement).closest(
      '[data-action="stat-tip"]',
    ) as HTMLElement | null;
    if (!host) return;
    cancelStatTipHold();
    statTipHoldTimer = window.setTimeout(() => {
      statTipHoldTimer = 0;
      showGearStatTip(host, host.dataset.tip ?? '');
    }, 420);
  });
  frame.addEventListener('pointerup', cancelStatTipHold);
  frame.addEventListener('pointercancel', cancelStatTipHold);

  /**
   * AUTO / Battle / Brace on #battle-btn: pointerup on the stable #frame
   * (never rebuilt per tick). A mid-gesture HUD class patch must not drop taps.
   */
  const activateBattleControl = (): void => {
    if (modalEl) return;
    const kind = battleControlKind({
      mode: game.mode === 'pvp' ? 'pvp' : game.inBattle ? 'battle' : 'idle',
      bracing: !!game.battle?.bracing,
      canSkipPvp: game.canSkipPvpPlayback,
      autoLocked: game.inBattle && game.mode !== 'pvp' && !game.autoCastUnlocked,
    });
    switch (kind) {
      case 'pvp-skip':
        game.finishPvpPlayback();
        break;
      case 'pvp-locked':
        game.toast('Skip unlocks after 15s', 'info');
        break;
      case 'brace':
        game.brace();
        break;
      case 'toggle-auto':
        game.toggleAutoCast();
        break;
      case 'auto-locked':
        break;
      case 'start':
        void withStage(() => {
          game.startBattle();
          // Wide tabs cover the HUD; Camp gear restores HP/EN orbs + retreat.
          ctx.campPane = 'gear';
          if (ctx.tab !== 'camp') ctx.setTab('camp');
          else ctx.render();
        });
        break;
    }
  };
  bindBattleControl({
    host: frame,
    isBattleTarget: (t) => {
      const el = t as HTMLElement | null;
      if (!el?.closest) return false;
      if (el.closest('#modal-root')) return false;
      return !!el.closest('#battle-btn, [data-action="battle"]');
    },
    activate: activateBattleControl,
  });

  frame.addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement;
    if (target.closest('#modal-root')) return;
    // Battle control is handled by bindBattleControl (pointerup + click capture).
    if (target.closest('#battle-btn, [data-action="battle"]')) return;
    // Sheet tabs (Arsenal Craft/Sets, Quest Hub Daily/Season) also use data-tab.
    // After those sheets replace themselves, the clicked node is detached, so
    // closest('#modal-root') misses and a bare [data-tab] would call setTab('craft').
    const tabBtn = target.closest('.nav-btn[data-tab]') as HTMLElement | null;
    if (tabBtn) {
      ctx.setTab(tabBtn.dataset.tab as Tab);
      return;
    }
    const el = target.closest('[data-action]') as HTMLElement | null;
    if (!el) {
      clearGearStatTip();
      return;
    }
    const d = el.dataset;
    switch (d.action) {
      case 'pickup-floor-drop':
        game.pickupFloorDrop();
        break;
      case 'stat-tip':
        showGearStatTip(el, d.tip ?? '');
        break;
      case 'cast-skill': {
        const id = d.id as SkillId | undefined;
        if (!id || !game.inBattle) break;
        if (game.battle?.bracing) {
          game.brace();
          break;
        }
        if (!game.castSkill(id)) {
          const def = SKILL_BY_ID[id];
          game.toast(def ? `${def.name} not ready` : 'Skill not ready', 'info');
        }
        break;
      }
      case 'pvp-skip':
        if (game.canSkipPvpPlayback) game.finishPvpPlayback();
        break;
      case 'toggle-battle':
        if (game.mode === 'pvp') {
          if (game.canSkipPvpPlayback) game.finishPvpPlayback();
          else game.toast('Skip unlocks after 15s', 'info');
        } else if (game.inBattle) game.retreat();
        else {
          void withStage(() => {
            game.startBattle();
            ctx.campPane = 'gear';
            if (ctx.tab !== 'camp') ctx.setTab('camp');
            else ctx.render();
          });
        }
        break;
      case 'chat':
        showChat(ctx);
        break;
      case 'toggle-auto':
        game.toggleAutoCast();
        break;
      case 'speed':
        if (game.clanFightSpeedLocked) {
          game.toast('Clan 4v4 runs at 1x only', 'info');
        } else if (game.save.level < 5) {
          game.toast('1.5x speed unlocks at Lv.5', 'info');
        } else {
          game.cycleSpeed();
        }
        break;
      case 'slot':
        showItemInfo(ctx, d.slot!);
        break;
      case 'bag':
        showBag(ctx);
        break;
      case 'gear-loadouts':
        game.advanceTutorial('gear');
        if (game.simplifiedMenus) showGearHub(ctx, 'loadouts');
        else showGearLoadouts(ctx);
        break;
      case 'gear-hub':
        game.advanceTutorial('gear');
        showGearHub(ctx);
        break;
      case 'hero':
        showHero(ctx);
        break;
      case 'settings':
        showSettings(ctx);
        break;
      case 'quest-hub':
      case 'wallet-crystals':
        showQuestHub(ctx);
        break;
      case 'wallet-gold':
        ctx.campPane = 'shop';
        if (ctx.tab !== 'camp') ctx.setTab('camp');
        else ctx.render();
        break;
      case 'quest':
        showQuestHub(ctx, 'season');
        break;
      case 'daily-quest':
        showQuestHub(ctx, 'daily');
        break;
      case 'tut-skip':
        game.skipTutorial();
        ctx.render();
        maybeShowWhatsNew(ctx);
        break;
      case 'tut-go': {
        const step = game.tutorialStep;
        if (!step) break;
        if (step.id === 'battle') {
          void withStage(() => {
            game.startBattle();
            ctx.campPane = 'gear';
            if (ctx.tab !== 'camp') ctx.setTab('camp');
            else ctx.render();
          });
          break;
        }
        if (step.id === 'gear') {
          game.advanceTutorial('gear');
          showGearHub(ctx);
          break;
        }
        game.advanceTutorial(step.id);
        break;
      }
      case 'tutorial':
        ctx.render();
        break;
      case 'last-fight':
        showLastFight(ctx);
        break;
      case 'style':
        ctx.skillStyle = d.id as PlaystyleId;
        ctx.skillStyleOpen = false;
        ctx.skillSelected = null;
        ctx.render();
        break;
      case 'style-toggle':
        ctx.skillStyleOpen = !ctx.skillStyleOpen;
        ctx.render();
        break;
      case 'skill-select':
        ctx.skillSelected = d.id as SkillId;
        ctx.render();
        break;
      case 'skill-slot': {
        const i = Number(d.i);
        if (!Number.isFinite(i) || i < 0 || i >= 4) break;
        ctx.skillBarFocus = ctx.skillBarFocus === i ? null : i;
        ctx.render();
        break;
      }
      case 'toggle-skill': {
        const id = d.id as never;
        const equipped = game.save.loadout.includes(id);
        const replace =
          !equipped && game.save.loadout.length >= 4 && ctx.skillBarFocus !== null
            ? ctx.skillBarFocus
            : undefined;
        const msg = game.toggleSkill(id, replace);
        if (msg) game.toast(msg, 'bad');
        else ctx.skillBarFocus = null;
        break;
      }
      case 'primary': {
        ev.stopPropagation();
        const cur = game.save.primary;
        const msg = game.setPrimary(cur === d.id ? null : (d.id as never));
        if (msg) game.toast(msg, 'bad');
        break;
      }
      case 'repeat-stage':
        game.toggleRepeatStage();
        break;
      case 'stage': {
        const i = Number(d.i);
        if (game.selectStage(i)) {
          void withStage(() => {
            if (!game.inBattle) game.startBattle();
            ctx.setTab('camp');
          });
        }
        break;
      }
      case 'dungeon-enter': {
        const id = d.id!;
        const dungeon = getDungeon(id);
        if (game.canAffordDungeonKeys(dungeon.actId)) {
          // Warm textures in the background. Never reopen the cold-boot plate.
          prefetchHeavyScene('dungeon', id);
          void withStage(() => {
            if (game.startDungeon(id)) ctx.setTab('camp');
          });
        } else {
          showDungeonKeyBuy(ctx, { dungeonId: id, intent: 'enter' });
        }
        break;
      }
      case 'dungeon-sweep': {
        const id = d.id!;
        const dungeon = getDungeon(id);
        if (!game.dungeonSweepUnlocked(dungeon)) {
          game.sweepDungeon(id);
          break;
        }
        if (game.canAffordDungeonKeys(dungeon.actId)) {
          game.sweepDungeon(id);
        } else {
          showDungeonKeyBuy(ctx, { dungeonId: id, intent: 'sweep' });
        }
        break;
      }
      case 'craft-seal': {
        const err = game.craftAllAscendedSeals();
        if (err) game.toast(err, 'info');
        ctx.render();
        break;
      }
      case 'clan-raid': {
        prefetchHeavyScene('raid');
        void withStage(() => {
          const err = game.startClanRaid();
          if (err) game.toast(err, 'bad');
          else ctx.setTab('camp');
        });
        break;
      }
      case 'clan-dungeon-raid': {
        prefetchHeavyScene('raid');
        void withStage(() => {
          const err = game.startClanDungeonRaid(Number(d.tier) || 1);
          if (err) game.toast(err, 'bad');
          else ctx.setTab('camp');
        });
        break;
      }
      case 'adventure-diff': {
        const diff = d.diff as AdventureDiff;
        if (diff === 'normal' || diff === 'ascended') {
          ctx.adventureDiff = diff;
          ctx.render();
        }
        break;
      }
      case 'act-expand': {
        const act = Number(d.act);
        if (Number.isFinite(act) && act >= 1 && act <= 10) {
          ctx.adventureFocusAct = act;
          ctx.render();
        }
        break;
      }
      case 'camp-pane': {
        const paneId = d.pane as CampPane;
        if (paneId === 'gear' || paneId === 'shop') {
          ctx.campPane = paneId;
          ctx.render();
        }
        break;
      }
      case 'camp-chest': {
        const gold = game.openCampChest();
        if (gold <= 0) game.toast('Camp chest is empty', 'info');
        ctx.render();
        break;
      }
      case 'open-daily-shop':
        ctx.openDailyShop();
        break;
      case 'shop-buy': {
        const err = game.buyDailyShop(Number(d.i));
        if (err) game.toast(err, 'bad');
        else ctx.render();
        break;
      }
      case 'shop-clan-chest': {
        void game.buyShopClanChest().then((err) => {
          if (err) game.toast(err, 'bad');
          else ctx.render();
        });
        break;
      }
      case 'raid-duel-queue':
        showRaidDuelQueue(ctx);
        break;
      case 'clan-pane': {
        const paneId = d.pane as ClanPane;
        if (paneId === 'hall' || paneId === 'board' || paneId === 'town') {
          ctx.clanPane = paneId;
          ctx.clanHallEnter = true;
          if (paneId === 'board' || (game.simplifiedMenus && paneId === 'town')) {
            ctx.refreshClanBoard();
          }
          ctx.render();
        }
        break;
      }
      case 'clan-section': {
        const section = d.section as ClanHallSection;
        if (
          section === 'overview' ||
          section === 'battle' ||
          section === 'roster' ||
          section === 'season' ||
          section === 'manage'
        ) {
          if (ctx.clanHallSection !== section) {
            ctx.clanHallSection = section;
            ctx.clanHallEnter = true;
            if (section === 'season') ctx.refreshClanBoard();
            ctx.render();
          }
        }
        break;
      }
      case 'clan-back':
        ctx.clanPane = 'hall';
        ctx.clanHallSection = 'overview';
        ctx.clanHallEnter = true;
        ctx.render();
        break;
      case 'clan-create-toggle':
        ctx.clanCreateOpen = !ctx.clanCreateOpen;
        ctx.render();
        if (ctx.clanCreateOpen) {
          setTimeout(() => pane.querySelector('.clan-create-form')?.scrollIntoView({ block: 'nearest' }), 80);
        }
        break;
      case 'clan-hall':
        ctx.clanPane = 'hall';
        ctx.setTab('clan');
        break;
      case 'clan-create': {
        const name = (pane.querySelector('#clan-name') as HTMLInputElement | null)?.value ?? '';
        void game.createClan(name).then((err) => {
          // createClan already returns friendly copy (incl. retry-after).
          if (err) game.toast(err, 'bad');
          else {
            ctx.clanPane = 'hall';
            ctx.render();
          }
        });
        break;
      }
      case 'clan-join': {
        const code = (pane.querySelector('#clan-code') as HTMLInputElement | null)?.value ?? '';
        void game.joinClan(code).then((err) => {
          if (err) game.toast(err, 'bad');
          else {
            ctx.clanPane = 'hall';
            ctx.render();
          }
        });
        break;
      }
      case 'clan-request': {
        const code = (pane.querySelector('#clan-code') as HTMLInputElement | null)?.value ?? '';
        const err = game.requestClanJoin(code);
        if (err) game.toast(err, 'bad');
        break;
      }
      case 'clan-copy-code': {
        const code = game.clan?.code ?? '';
        if (!code) break;
        void copyTextToClipboard(code).then((ok) => {
          game.toast(ok ? `Code copied: ${code}` : `Code: ${code}`, ok ? 'good' : 'info');
        });
        break;
      }
      case 'clan-invite': {
        const res = game.createOfficerInvite();
        if (typeof res === 'string') game.toast(res, 'bad');
        else {
          void copyTextToClipboard(res.token).then((ok) => {
            game.toast(ok ? `Invite copied: ${res.token}` : `Invite: ${res.token}`, ok ? 'good' : 'info');
          });
        }
        break;
      }
      case 'clan-kick-ai': {
        const err = game.kickClanAi(String(d.id ?? ''));
        if (err) game.toast(err, 'bad');
        ctx.render();
        break;
      }
      case 'clan-promote': {
        const err = game.setClanMemberRole(String(d.id ?? ''), 'officer');
        if (err) game.toast(err, 'bad');
        ctx.render();
        break;
      }
      case 'clan-demote': {
        const err = game.setClanMemberRole(String(d.id ?? ''), 'member');
        if (err) game.toast(err, 'bad');
        ctx.render();
        break;
      }
      case 'clan-approve': {
        const err = game.approveClanJoin(String(d.id ?? ''));
        if (err) game.toast(err, 'bad');
        ctx.render();
        break;
      }
      case 'clan-deny': {
        const err = game.denyClanJoin(String(d.id ?? ''));
        if (err) game.toast(err, 'bad');
        ctx.render();
        break;
      }
      case 'clan-recruit': {
        const err = game.fillAiClanRoster();
        if (err) game.toast(err, err.includes('already') ? 'info' : 'bad');
        ctx.render();
        break;
      }
      case 'clan-practice': {
        prefetchHeavyScene('clan');
        showClanQueueWait(ctx, { practice: true });
        break;
      }
      case 'clan-queue': {
        if (!game.clanRosterReady()) {
          game.toast('Need one of each class', 'bad');
          break;
        }
        prefetchHeavyScene('clan');
        showClanQueueWait(ctx);
        break;
      }
      case 'clan-queue-challenge': {
        if (!game.clanRosterReady()) {
          game.toast('Need one of each class', 'bad');
          break;
        }
        prefetchHeavyScene('clan');
        showClanQueueWait(ctx, { challengeUp: true });
        break;
      }
      case 'clan-leave':
        void game.leaveClan().then(() => {
          ctx.clanPane = 'hall';
          ctx.clanHallSection = 'overview';
          ctx.clanHallEnter = true;
          ctx.render();
        });
        break;
      case 'season-board':
        showSeasonBoard(ctx);
        break;
      case 'clan-inspect': {
        const name = String(d.name ?? '').trim();
        const code = String(d.code ?? '').trim();
        const rank = Number(d.rank);
        if (!name || !Number.isFinite(rank)) break;
        const seasonId = game.seasonNumber;
        const liveReady =
          ctx.clanBoardSource === 'live' &&
          ctx.clanBoardLive &&
          ctx.clanBoardSeasonId === seasonId &&
          ctx.clanBoardLive.length > 0;
        const board = game.seasonClanBoard(liveReady ? ctx.clanBoardLive : null);
        const entry =
          board.find(
            (e) =>
              (code && e.code && e.code.toUpperCase() === code.toUpperCase()) ||
              e.name === name ||
              e.rank === rank,
          ) ?? null;
        if (!entry) {
          game.toast('Clan not found on this board.', 'info');
          break;
        }
        showClanInspect(ctx, entry);
        break;
      }
      case 'clan-armorer':
        showClanArmorer(ctx);
        break;
      case 'blacksmith':
        if (game.simplifiedMenus) showGearHub(ctx, 'craft');
        else showBlacksmith(ctx);
        break;
      case 'set-progress':
        if (game.simplifiedMenus) showGearHub(ctx, 'sets');
        else showSetProgress(ctx);
        break;
      case 'loadout-apply': {
        const i = Number(d.i);
        if (Number.isFinite(i)) game.applyGearPreset(i);
        break;
      }
      default:
        break;
    }
  });

  // dim background dismissal for the modal is handled in openModal

  // Pending pickups and queued results open as modals when nothing else is up.
  setInterval(() => {
    if (modalEl) return;
    const r = resultQueue.shift();
    if (r) {
      showResult(ctx, r);
      return;
    }
    const next = game.save.pending[0];
    if (next) showCompare(ctx, next.id, 'pending');
  }, 120);

  let keyTick = 0;
  function frameLoop(): void {
    updateHud();
    keyTick += 1;
    if (keyTick % 30 === 0 && ctx.tab === 'adventure' && !modalEl) {
      const before = game.save.keys;
      game.refreshKeys();
      if (game.save.keys !== before) {
        game.changed();
      } else {
        const regen = pane.querySelector('.res-keys .keys-regen');
        if (regen) regen.textContent = formatKeyRegenLabel(game.save.keys, game.nextKeyInMs());
      }
    }
    requestAnimationFrame(frameLoop);
  }

  renderNow();
  if (maybeShowLoginGate(ctx)) {
    // Class pick / tutorial / what's-new run after login or guest continue.
  } else if (game.pendingSeasonCeremony()) showSeasonCeremony(ctx);
  else if (!game.save.classPicked) showClassPick(ctx);
  else maybeShowWhatsNew(ctx);
  requestAnimationFrame(frameLoop);

  return { phaserParent: $('#phaser') };
}
