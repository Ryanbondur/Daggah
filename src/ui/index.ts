import { SKILL_BY_ID } from '../data/skills';
import { defaultPrimary } from '../data/skills';
import { getDungeon, type NodeType } from '../data/acts';
import { xpToNext } from '../data/xp';
import { playSfx, unlockAudio } from '../game/audio';
import { hudEnergyValues } from './hudEnergy';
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

const NODE_ICON: Record<NodeType, string> = {
  camp: ICON.camp,
  trash: ICON.swords,
  elite: ICON.skull,
  miniboss: ICON.skull,
  boss: ICON.boss,
};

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
      <div class="stage-chrome">
        <div class="plate">
          <div class="avatar" style="${portraitFallbackStyle(game.save.heroClass)}">${portraitImg(game.save.heroClass, { id: 'hero-avatar' })}</div>
          <div class="name">Adventurer I</div>
          <div class="power">${ICON.star}<span id="cp">0</span></div>
          <div class="cp-rec" id="cp-rec"></div>
        </div>
        <div class="stage-title" id="stage-title"></div>
        <div class="track" id="track"></div>
      </div>
      <button type="button" id="pvp-skip" class="pvp-skip" data-action="pvp-skip" hidden aria-label="Skip to end">Skip to end</button>
    </section>
    <section id="hud">
      <button type="button" class="hud-btn chat" data-action="chat" aria-label="Chat" title="Chat">${ICON.chat}</button>
      <button type="button" class="hud-btn fight" id="fight-toggle" data-action="toggle-battle" aria-label="Battle" title="Battle">${ICON.swords}</button>
      <div class="chat-log" id="chat-log"></div>
      <div class="orb hp"><div class="ring"><div class="liquid"><div class="fill" id="hp-fill"></div></div></div><span class="val" id="hp-val"></span>${safeImg(asset('ui/gargoyle.webp'), { className: 'guard', fallback: 'crest', width: 415, height: 420 })}</div>
      <div class="orb en"><div class="ring"><div class="liquid"><div class="fill" id="en-fill"></div></div></div><span class="val" id="en-val"></span>${safeImg(asset('ui/hooded-statue.webp'), { className: 'guard', fallback: 'crest', width: 343, height: 420 })}</div>
      <span class="stack-pip" id="stack-pip" hidden></span>
      <div class="lvl-badge">${ICON.hex}<span id="lvl">1</span></div>
      <div class="xpbar"><div class="fill" id="xp-fill"></div><i class="notch" style="left:33%"></i><i class="notch" style="left:66%"></i><div class="txt" id="xp-txt"></div></div>
      <button type="button" class="speed-btn" id="speed" data-action="speed" aria-label="Battle speed" title="Battle speed">1x</button>
    </section>
    <div class="crystal-wallet" id="crystal-wallet" aria-live="polite" title="Crystals">
      ${safeImg(navIcon('crystal'), { width: 160, height: 118 })}
      <b id="crystal-val">0</b>
    </div>
    <button type="button" class="quest-fab" id="quest-fab" data-action="quest-hub" aria-label="Quests" title="Quests">
      <span class="quest-fab-face" aria-hidden="true">
        <span class="quest-fab-glyph">${ICON.quest}</span>
        <span class="quest-fab-shine"></span>
      </span>
      <span class="quest-fab-bang" id="quest-fab-bang" hidden>!</span>
    </button>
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
    const step = game.save.classPicked && !modalEl ? game.tutorialStep : null;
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

  function renderNow(): void {
    game.syncGlobalSeason();
    syncLandscapePhoneClass();
    prepareTutorialTab();
    const wide = ctx.tab !== 'camp';
    pane.classList.toggle('wide', wide);
    const clanEnter = ctx.clanHallEnter;
    const keepScroll = scrollTab === ctx.tab && !clanEnter;
    const scroll = keepScroll ? (pane.querySelector('.pane-inner.scroll')?.scrollTop ?? 0) : 0;
    // Clan board ranks live in a nested scroller — keep that offset across modal close/re-render.
    const lbScroll = keepScroll ? (pane.querySelector('.lb-rows')?.scrollTop ?? 0) : 0;
    scrollTab = ctx.tab;
    switch (ctx.tab) {
      case 'camp':
        pane.innerHTML = renderCamp(ctx);
        break;
      case 'skill':
        pane.innerHTML = renderSkill(ctx);
        break;
      case 'adventure':
        pane.innerHTML = renderAdventure(ctx);
        break;
      case 'clan':
        pane.innerHTML = renderClan(ctx);
        break;
    }
    const sc = pane.querySelector('.pane-inner.scroll');
    if (sc) sc.scrollTop = clanEnter ? 0 : scroll;
    ctx.clanHallEnter = false;
    const lb = pane.querySelector('.lb-rows');
    if (lb) lb.scrollTop = lbScroll;
    if (flash) {
      pane.querySelector(`.slot[data-slot="${flash}"]`)?.classList.add('flash');
      flash = null;
    }
    root.querySelectorAll<HTMLElement>('.nav-btn[data-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === ctx.tab);
    });
    paintTutorialCoach();
    updateStageChrome(true);
    warmVisibleImages();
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
    $('#cp').textContent = fmt(game.cp);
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
      const dpsPip = lead
        ? `<span class="pvp-dps-live" title="Top ally DPS">MVP ${escapeHtml(lead.name)} · ${fmt(lead.damage)}</span>`
        : '';
      $('#track').innerHTML = `<span class="portal">${ICON.swords}</span><span class="pvp-score">${allyK}–${enemyK}</span>${dpsPip}`;
      return;
    }
    const portal = game.inBattle ? `<span class="portal">${ICON.portal}</span>` : '';
    $('#track').innerHTML =
      portal +
      nodes
        .map((n, i) => {
          const cls = ['node', n === 'boss' ? 'boss' : '', i === cur && game.inBattle ? 'cur' : '', i < cur ? 'done' : '']
            .filter(Boolean)
            .join(' ');
          const showPct = n === 'boss' && pct > 0 && pct < 100;
          return `<span class="${cls}">${NODE_ICON[n]}${showPct ? `<span class="pct">${pct}%</span>` : ''}</span>`;
        })
        .join('');
  }

  function updateHud(): void {
    warmPvpArt();
    const b = game.battle;
    const inPvp = game.mode === 'pvp';
    const inBattle = (game.inBattle && !!b) || inPvp;
    const totals = game.totals;
    const playerF = inPvp ? game.pvpPlayback?.fighters.find((f) => f.isPlayer) : null;
    const hpMax = inBattle && b ? b.hero.maxHp : playerF ? playerF.maxHp : totals.stats.hp;
    const hp = inBattle && b ? Math.max(0, b.hero.hp) : playerF ? Math.max(0, playerF.hp) : hpMax;
    // Camp / idle: Energy tops off like HP. (Was hardcoded to 50% — mirrored stage startEnergy.)
    // PvP playback snaps have no Energy field — fall through to full orb while the fight HUD focuses HP.
    const { energy: en, maxEnergy: enMax } = hudEnergyValues({
      battle: b && game.inBattle ? b.hero : null,
      level: game.save.level,
    });
    $('#hp-fill').style.height = `${(hp / hpMax) * 100}%`;
    $('#en-fill').style.height = `${(en / enMax) * 100}%`;
    setText('#hp-val', fmt(hp));
    setText('#en-val', fmt(en));
    const need = xpToNext(game.save.level);
    setText('#lvl', String(game.save.level));
    setText('#xp-txt', need ? `${fmt(game.save.xp)}/${fmt(need)}` : 'MAX');
    $('#xp-fill').style.width = need ? `${(game.save.xp / need) * 100}%` : '100%';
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
    speedBtn.title = speedLabel;
    speedBtn.setAttribute('aria-label', speedLabel);
    speedBtn.setAttribute('aria-disabled', game.clanFightSpeedLocked ? 'true' : 'false');
    setText('#crystal-val', fmt(game.save.crystals));
    $('#new-badge').hidden = !game.newSkillsAvailable;
    const questFab = $('#quest-fab');
    const hideQuestFab = inBattle || ctx.modalOpen;
    questFab.hidden = hideQuestFab;
    questFab.setAttribute('aria-hidden', hideQuestFab ? 'true' : 'false');
    const questPing = game.questReady() || game.dailyReady();
    const bang = $('#quest-fab-bang');
    bang.hidden = !questPing;
    questFab.classList.toggle('ready', questPing);

    const btn = $('#battle-btn');
    btn.classList.toggle('fighting', inBattle);
    const loadout = game.heroInput().loadout;
    const prim = game.save.primary && loadout.includes(game.save.primary) ? game.save.primary : defaultPrimary(loadout);
    const bracing = !!(inBattle && b && b.bracing);
    const cleaning = !!(inBattle && b && b.cleanSecondsLeft > 0 && !bracing);
    let battleLabel = 'Battle';
    if (inPvp) battleLabel = game.canSkipPvpPlayback ? 'Skip to end' : 'Watch fight';
    else if (bracing) battleLabel = 'Brace';
    else if (inBattle && prim && SKILL_BY_ID[prim]) battleLabel = `Cast ${SKILL_BY_ID[prim].name}`;
    const pip = $('#stack-pip');
    const pipLabel = inBattle && b ? (b.stackLabel ?? '') : '';
    if (pip.textContent !== pipLabel) pip.textContent = pipLabel;
    pip.hidden = !pipLabel;
    if (btn.getAttribute('aria-label') !== battleLabel) {
      btn.setAttribute('aria-label', battleLabel);
      btn.title = battleLabel;
    }
    const pvpSkipBtn = $('#pvp-skip');
    const canSkipPvp = inPvp && game.canSkipPvpPlayback;
    pvpSkipBtn.hidden = !canSkipPvp;
    if (inPvp) {
      btn.classList.remove('ready', 'clean', 'brace');
      btn.style.setProperty('--cd', '0%');
      const costEl = $('#battle-cost');
      const skipLabel = canSkipPvp ? 'Skip' : 'Watch';
      if (costEl.textContent !== skipLabel) costEl.textContent = skipLabel;
    } else if (inBattle && b && prim) {
      const img = $('#battle-skill') as unknown as HTMLImageElement;
      assignSafeSrc(img, skillIcon(prim), iconFallbackUri());
      const cost = b.skillCost(prim);
      const costEl = $('#battle-cost');
      if (bracing) {
        if (costEl.textContent !== 'Brace') costEl.textContent = 'Brace';
      } else if (cleaning) {
        if (costEl.textContent !== 'Clean') costEl.textContent = 'Clean';
      } else {
        const html = `${ICON.droplet}${cost}`;
        if (costEl.innerHTML !== html) costEl.innerHTML = html;
      }
      const cd = b.cdFraction(prim);
      btn.style.setProperty('--cd', `${cd * 100}%`);
      btn.classList.toggle('ready', !bracing && !cleaning && cd === 0 && b.hero.energy >= cost && b.state === 'fight');
      btn.classList.toggle('clean', cleaning);
      btn.classList.toggle('brace', bracing);
    } else {
      btn.classList.remove('ready', 'clean', 'brace');
      btn.style.setProperty('--cd', '0%');
      const costEl = $('#battle-cost');
      if (costEl.textContent !== 'Battle') costEl.textContent = 'Battle';
      btn.classList.remove('fighting');
    }
    updateStageChrome();
  }

  const textCache = new Map<string, string>();
  function setText(sel: string, v: string): void {
    if (textCache.get(sel) === v) return;
    textCache.set(sel, v);
    $(sel).textContent = v;
  }

  function renderChat(): void {
    // HUD band only fits ~2 lines at 390×844; more stacks into unreadable overlap.
    const lines = game.chat.slice(-2);
    $('#chat-log').innerHTML = lines.map((l) => `<div><b>System:</b> ${escapeHtml(l)}</div>`).join('');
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
      case 'chat':
        renderChat();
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

  frame.addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement;
    if (target.closest('#modal-root')) return;
    const tabBtn = target.closest('[data-tab]') as HTMLElement | null;
    if (tabBtn) {
      ctx.setTab(tabBtn.dataset.tab as Tab);
      return;
    }
    const el = target.closest('[data-action]') as HTMLElement | null;
    if (!el) return;
    const d = el.dataset;
    switch (d.action) {
      case 'battle':
        if (game.mode === 'pvp') {
          if (game.canSkipPvpPlayback) game.finishPvpPlayback();
          else game.toast('Skip unlocks after 15s', 'info');
        } else if (game.inBattle) {
          if (game.battle?.bracing) game.brace();
          else if (!game.forceCast()) game.toast('Primary skill not ready', 'info');
        } else {
          void withStage(() => {
            game.startBattle();
            // Wide tabs cover the HUD; Camp gear restores HP/EN orbs + retreat.
            ctx.campPane = 'gear';
            if (ctx.tab !== 'camp') ctx.setTab('camp');
            else ctx.render();
          });
        }
        break;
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
        showQuestHub(ctx);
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
        void withStage(() => {
          const err = game.startClanRaid();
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
      case 'open-daily-shop':
        ctx.openDailyShop();
        break;
      case 'shop-buy': {
        const err = game.buyDailyShop(Number(d.i));
        if (err) game.toast(err, 'bad');
        else ctx.render();
        break;
      }
      case 'clan-pane': {
        const paneId = d.pane as ClanPane;
        if (paneId === 'hall' || paneId === 'board' || paneId === 'town') {
          ctx.clanPane = paneId;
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
          section === 'season'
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
        showClanQueueWait(ctx, { practice: true });
        break;
      }
      case 'clan-queue': {
        if (!game.clanRosterReady()) {
          game.toast('Need one of each class', 'bad');
          break;
        }
        showClanQueueWait(ctx);
        break;
      }
      case 'clan-queue-challenge': {
        if (!game.clanRosterReady()) {
          game.toast('Need one of each class', 'bad');
          break;
        }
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

  renderChat();
  renderNow();
  if (maybeShowLoginGate(ctx)) {
    // Class pick / tutorial / what's-new run after login or guest continue.
  } else if (game.pendingSeasonCeremony()) showSeasonCeremony(ctx);
  else if (!game.save.classPicked) showClassPick(ctx);
  else maybeShowWhatsNew(ctx);
  requestAnimationFrame(frameLoop);

  return { phaserParent: $('#phaser') };
}
