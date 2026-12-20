import Phaser from 'phaser';
import type { BackgroundId } from '../data/acts';
import type { HeroClass, SkillId } from '../data/types';
import type { BattleEvent, Enemy, RaidAlly } from '../game/combat';
import { HERO_X } from '../game/combat';
import type { Game, PvpPlaybackFighter } from '../game/game';
import { CLAN_RAID_STAGE_FLOOR } from '../game/clanRaid';
import type { PvpEvent } from '../game/pvp';
import { ENEMY_SPRITES, SKILL_IDS, asset, heroSprite, skillIcon } from '../ui/assets';
import { footOriginY, groundLineY, spriteTopY } from './ground';
import { heroSpriteAspect } from '../ui/portrait';
import { isBackdropSource, paintFallbackMedallion } from './textureFallback';
import { retryImageUrl } from '../ui/safeImage';
import { campHeroVisual, enemyFaceTowardX, enemyFlipX } from './visual';
import {
  heldWeaponArt,
  heldWeaponCanvasSize,
  heldWeaponDisplayHeight,
  heldWeaponTextureKey,
  paintHeldWeapon,
  weaponTextureKey,
} from './heldWeapon';
import {
  BACKDROP_FILE,
  BG_FLOOR_ANCHOR,
  BG_GROUND_LINE,
  CAMP_FPS_LIMIT,
  FIGHT_FPS_LIMIT,
  frameLimitPeriod,
  backdropTextureKey,
  heroTextureKey,
  mirrorCanvasSize,
  mirrorNeedsRebuild,
  planStageTextures,
  shouldPaintSpriteFallback,
  skillTextureKey,
  texturePlanKey,
  type MirrorSize,
  type StageTexturePlanInput,
} from './stageBudget';

interface EnemyView {
  sprite: Phaser.GameObjects.Image;
  bar: Phaser.GameObjects.Graphics;
}

interface BuffChip {
  key: string;
  img: Phaser.GameObjects.Image;
}

interface PvpFighterView {
  sprite: Phaser.GameObjects.Image;
  bar: Phaser.GameObjects.Graphics;
  tag: Phaser.GameObjects.Text | null;
}

export class StageScene extends Phaser.Scene {
  private game_: Game;
  private bgSprites: Partial<Record<BackgroundId, Phaser.GameObjects.TileSprite>> = {};
  private currentBg: BackgroundId | null = null;
  private campProps!: Phaser.GameObjects.Image;
  private fireGlow!: Phaser.GameObjects.Arc;
  private hero!: Phaser.GameObjects.Image;
  private heroSleep!: Phaser.GameObjects.Image;
  private bubble!: Phaser.GameObjects.Arc;
  private fx!: Phaser.GameObjects.Graphics;
  private heroBar!: Phaser.GameObjects.Graphics;
  private tag!: Phaser.GameObjects.Text;
  private enemyViews = new Map<number, EnemyView>();
  private pvpViews = new Map<string, PvpFighterView>();
  private chips: BuffChip[] = [];
  private embers!: Phaser.GameObjects.Particles.ParticleEmitter;
  private burst!: Phaser.GameObjects.Particles.ParticleEmitter;
  private queue: BattleEvent[] = [];
  private pvpQueue: PvpEvent[] = [];
  private lastEnergyText = 0;
  private bgScroll = 0;
  private lastRunKey = '';
  private unsub: (() => void) | null = null;
  private clock = 0;
  private heroKey = 'hero-warrior';
  /** Composite key currently painted for the local player's equipped weapon. */
  private heldKey = '';
  private textureUrls = new Map<string, string>();
  private textureTries = new Map<string, number>();
  /** Keys that failed the one retry. Do not queue them again every frame. */
  private gaveUp = new Set<string>();
  /** Offsets damage numbers that land in the same frame so they don't stack. */
  private floatStack = 0;
  /** Combat numbers recycled instead of allocated per hit. */
  private floatPool: Phaser.GameObjects.Text[] = [];
  private floatLive = new Set<Phaser.GameObjects.Text>();
  private planSig = '';
  private keepKeys = new Set<string>();
  private mirrorSize = new Map<string, MirrorSize>();
  private fpsLimit = -1;

  constructor(game: Game) {
    super('stage');
    this.game_ = game;
  }

  preload(): void {
    // Decode through <img>, same as the UI, so a cancelled DOM fetch cannot
    // poison the XHR cache Phaser used to load from.
    this.load.imageLoadType = 'HTMLImageElement';
    this.load.on('loaderror', (file: { key?: string; type?: string; src?: string; url?: string }) => {
      this.onTextureError(file);
    });
    this.installCatalog();
    // Camp paint only. Enemies, skill icons, and the other plates load when
    // the view is about to show them (see refreshTexturePlan).
    const plan = planStageTextures(this.planInput());
    for (const key of plan.boot) this.enqueue(key);
  }

  /** URLs for every stage texture. Nothing here is fetched until enqueue. */
  private installCatalog(): void {
    if (this.textureUrls.size > 0) return;
    (Object.keys(BACKDROP_FILE) as BackgroundId[]).forEach((id) => {
      this.textureUrls.set(backdropTextureKey(id), asset(BACKDROP_FILE[id]));
    });
    for (const heroClass of ['Warrior', 'Mage', 'Ranger', 'Rogue'] as HeroClass[]) {
      this.textureUrls.set(heroTextureKey(heroClass), heroSprite(heroClass));
    }
    this.textureUrls.set('camp', asset('sprites/camp-tent-fire.webp'));
    for (const key of ENEMY_SPRITES) this.textureUrls.set(key, asset(`sprites/${key}.webp`));
    for (const id of SKILL_IDS) this.textureUrls.set(skillTextureKey(id), skillIcon(id));
  }

  /** Queue one image if it is not already resident or in flight. */
  private enqueue(key: string): boolean {
    if (!key || this.gaveUp.has(key) || this.textures.exists(key)) return false;
    const url = this.textureUrls.get(key);
    if (!url) return false;
    const before = this.load.list.size;
    this.load.image(key, url);
    return this.load.list.size > before;
  }

  private ensureTextures(keys: readonly string[]): void {
    let queued = false;
    for (const key of keys) if (this.enqueue(key)) queued = true;
    // start() is a no-op while a load is in flight, so this cannot cancel
    // the queue the way a loader restart used to.
    if (queued && this.load.isReady()) this.load.start();
  }

  private textureReady(key: string): boolean {
    if (!key || !this.textures.exists(key)) return false;
    const src = this.textures.get(key).getSourceImage() as { width?: number } | null;
    return (src?.width ?? 0) >= 8;
  }

  private planInput(): StageTexturePlanInput {
    const game = this.game_;
    const battle = game.battle;
    const inPvp = game.mode === 'pvp' && !!game.pvpPlayback;
    const heroes = new Set<HeroClass>([game.save.heroClass]);
    if (inPvp && game.pvpPlayback) {
      for (const fighter of game.pvpPlayback.fighters) heroes.add(fighter.heroClass);
    }
    if (battle?.isClanRaid) {
      for (const ally of battle.raidAllies) heroes.add(ally.heroClass);
    }
    return {
      heroClass: game.save.heroClass,
      bg: game.bg,
      actId: battle?.run.actId ?? game.currentAct,
      loadout: game.save.loadout,
      mode: game.mode,
      inBattle: inPvp || (game.mode !== 'camp' && !!battle),
      currentStage: game.save.currentStage,
      enemyIds: battle ? [...battle.run.trash, battle.run.elite, battle.run.boss] : [],
      heroClasses: [...heroes],
      prefetchRaid: game.save.stagesCleared >= CLAN_RAID_STAGE_FLOOR || !!battle?.isClanRaid,
    };
  }

  /** Ask for what this frame needs, and drop plates that are no longer on the lookahead. */
  private refreshTexturePlan(): void {
    const plan = planStageTextures(this.planInput());
    const sig = texturePlanKey(plan);
    const keep = new Set([...plan.now, ...plan.soon]);
    const art = heldWeaponArt(this.game_.save.gear.weapon);
    if (art) {
      keep.add(weaponTextureKey(art.rel));
      keep.add(heldWeaponTextureKey(this.game_.save.heroClass, art.rel));
    }
    this.keepKeys = keep;
    if (sig !== this.planSig) {
      this.planSig = sig;
      this.ensureTextures([...plan.now, ...plan.soon]);
    } else {
      this.ensureTextures(plan.now);
    }
    this.evictUnused(keep);
  }

  private textureInUse(key: string): boolean {
    if (this.campProps?.texture?.key === key) return true;
    if (this.hero?.texture?.key === key) return true;
    if (this.heroSleep?.texture?.key === key) return true;
    if (this.heldKey && key === this.heldKey) return true;
    for (const view of this.enemyViews.values()) if (view.sprite.texture.key === key) return true;
    for (const view of this.pvpViews.values()) if (view.sprite.texture.key === key) return true;
    for (const chip of this.chips) if (chip.img.texture.key === key) return true;
    for (const id of Object.keys(this.bgSprites) as BackgroundId[]) {
      const sprite = this.bgSprites[id];
      if (sprite && (sprite.texture.key === key || sprite.texture.key === `${key}-wide`)) return true;
    }
    return false;
  }

  private evictUnused(keep: Set<string>): void {
    for (const key of this.textureUrls.keys()) {
      if (keep.has(key) || !this.textures.exists(key) || this.textureInUse(key)) continue;
      if (key.startsWith('bg-')) this.releaseWideBg(key.slice(3) as BackgroundId);
      if (this.textures.exists(key)) this.textures.remove(key);
    }
  }

  /**
   * Camp idles at CAMP_FPS_LIMIT. The limiter is bound at boot (fps.limit),
   * so changing the rate does not rebuild the raf callback or skip a tick.
   * Fights run at FIGHT_FPS_LIMIT, which matches a 60Hz display.
   */
  private applyFrameBudget(inCamp: boolean): void {
    const limit = inCamp ? CAMP_FPS_LIMIT : FIGHT_FPS_LIMIT;
    if (limit === this.fpsLimit) return;
    this.fpsLimit = limit;
    const loop = this.game.loop as Phaser.Core.TimeStep & { _limitRate: number };
    loop.fpsLimit = limit;
    loop.hasFpsLimit = true;
    loop.smoothStep = false;
    loop._limitRate = frameLimitPeriod(limit);
  }

  /**
   * One retry, then a small medallion for sprites only.
   * Backdrops stay on the camera color — stretching the medallion to 1280×720
   * is the giant hooded face behind Clan 4v4.
   */
  private onTextureError(file: { key?: string; type?: string; src?: string; url?: string }): void {
    const key = file.key;
    if (!key || (file.type && file.type !== 'image')) return;
    const raw = String(file.src || file.url || this.textureUrls.get(key) || '');
    const tries = this.textureTries.get(key) ?? 0;
    if (raw && tries < 1) {
      this.textureTries.set(key, tries + 1);
      if (this.textures.exists(key)) this.textures.remove(key);
      const next = retryImageUrl(raw);
      this.textureUrls.set(key, next);
      this.load.image(key, next);
      if (this.load.isReady()) this.load.start();
      return;
    }
    this.gaveUp.add(key);
    if (!shouldPaintSpriteFallback(key, this.textures.exists(key))) return;
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    paintFallbackMedallion(ctx, 96);
    this.textures.addCanvas(key, canvas);
  }

  create(): void {
    this.cameras.main.setBackgroundColor('#0b0b12');
    this.heroKey = `hero-${this.game_.save.heroClass.toLowerCase()}`;

    const g = this.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(8, 8, 8);
    g.generateTexture('spark', 16, 16);
    g.destroy();

    this.campProps = this.add.image(0, 0, 'camp').setOrigin(0.5, footOriginY('camp')).setDepth(1);
    this.fireGlow = this.add.circle(0, 0, 40, 0xff8a24, 0.35).setDepth(2).setBlendMode(Phaser.BlendModes.ADD);
    const campHero = campHeroVisual(this.game_.save.heroClass);
    const sleepKey = this.textures.exists(campHero.key) ? campHero.key : this.heroKey;
    this.heroSleep = this.add.image(0, 0, sleepKey).setOrigin(0.5, footOriginY(sleepKey)).setDepth(6);
    this.bubble = this.add.circle(0, 0, 10, 0xcfe9ff, 0.55).setDepth(7);
    this.bubble.setStrokeStyle(2, 0xffffff, 0.7);
    this.hero = this.add.image(0, 0, this.heroKey).setOrigin(0.5, footOriginY(this.heroKey)).setDepth(6);
    this.fx = this.add.graphics().setDepth(10);
    this.heroBar = this.add.graphics().setDepth(11);
    this.tag = this.add
      .text(0, 0, '1P', {
        fontFamily: 'Inter, sans-serif',
        fontStyle: '800',
        fontSize: '12px',
        color: '#ffffff',
        backgroundColor: '#2a6fe0',
        padding: { x: 5, y: 2 },
      })
      .setOrigin(0.5, 1)
      .setDepth(12);

    this.embers = this.add
      .particles(0, 0, 'spark', {
        lifespan: { min: 700, max: 1400 },
        speedY: { min: -60, max: -25 },
        speedX: { min: -14, max: 14 },
        scale: { start: 0.35, end: 0 },
        alpha: { start: 0.9, end: 0 },
        tint: [0xffd36b, 0xff9a2e, 0xff6a1a],
        frequency: 90,
        blendMode: 'ADD',
      })
      .setDepth(3);
    this.burst = this.add
      .particles(0, 0, 'spark', {
        lifespan: { min: 400, max: 900 },
        speed: { min: 60, max: 220 },
        angle: { min: 200, max: 340 },
        gravityY: 360,
        scale: { start: 0.55, end: 0 },
        tint: [0xffe27a, 0xffffff, 0xffb02e],
        blendMode: 'ADD',
        emitting: false,
      })
      .setDepth(13);

    this.unsub = this.game_.on((e) => {
      if (e.t === 'battle') this.queue.push(e.ev);
      if (e.t === 'pvpFx') this.pvpQueue.push(e.ev);
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsub?.());
    // Camp is on screen. Warm the current act and the clan plate behind it.
    this.refreshTexturePlan();
  }

  private bgTextureKey(id: BackgroundId): string {
    return backdropTextureKey(id);
  }

  private backdropReady(id: BackgroundId): boolean {
    const key = this.bgTextureKey(id);
    if (!this.textureReady(key)) return false;
    const src = this.textures.get(key).getSourceImage() as { width?: number; height?: number };
    return isBackdropSource(src?.width ?? 0, src?.height ?? 0);
  }

  /** One mirrored backdrop, sized to the stage. A tiny fallback is never scaled up to fill it. */
  private ensureWideBg(id: BackgroundId, stageW: number, stageH: number): void {
    const texKey = this.bgTextureKey(id);
    if (!this.backdropReady(id)) return;
    const src = this.textures.get(texKey).getSourceImage() as CanvasImageSource;
    const size = mirrorCanvasSize(stageW, stageH);
    const wideKey = `${texKey}-wide`;
    let canvas = this.textures.exists(wideKey)
      ? (this.textures.get(wideKey) as Phaser.Textures.CanvasTexture)
      : null;
    const rebuild = mirrorNeedsRebuild(this.mirrorSize.get(id), size);
    if (!canvas) {
      canvas = this.textures.createCanvas(wideKey, size.w, size.h);
      if (!canvas) return;
      this.paintMirror(canvas, src, size);
      this.mirrorSize.set(id, size);
    } else if (rebuild) {
      canvas.setSize(size.w, size.h);
      this.paintMirror(canvas, src, size);
      this.mirrorSize.set(id, size);
    }
    let sprite = this.bgSprites[id];
    if (!sprite) {
      sprite = this.add.tileSprite(0, 0, 100, 100, wideKey).setOrigin(0, 0).setDepth(0);
      sprite.setVisible(false);
      this.bgSprites[id] = sprite;
    } else if (rebuild) {
      sprite.setTexture(wideKey);
    }
  }

  private paintMirror(canvas: Phaser.Textures.CanvasTexture, src: CanvasImageSource, size: MirrorSize): void {
    const ctx = canvas.getContext();
    const left = Math.floor(size.w / 2);
    const right = size.w - left;
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.drawImage(src, 0, 0, left, size.h);
    ctx.save();
    ctx.translate(size.w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(src, 0, 0, right, size.h);
    ctx.restore();
    canvas.refresh();
  }

  private releaseWideBg(id: BackgroundId): void {
    const sprite = this.bgSprites[id];
    if (sprite) {
      sprite.destroy();
      delete this.bgSprites[id];
    }
    this.mirrorSize.delete(id);
    const wide = `${this.bgTextureKey(id)}-wide`;
    if (this.textures.exists(wide)) this.textures.remove(wide);
  }

  /**
   * Local player texture: class sprite, or a composite with the equipped weapon
   * when that weapon has dedicated art. Missing art keeps the class default.
   */
  private playerTextureKey(): string {
    const heroClass = this.game_.save.heroClass;
    const base = heroTextureKey(heroClass);
    this.heroKey = base;
    const art = heldWeaponArt(this.game_.save.gear.weapon);
    if (!art) {
      this.heldKey = '';
      return base;
    }
    const weaponKey = weaponTextureKey(art.rel);
    if (!this.textureUrls.has(weaponKey)) this.textureUrls.set(weaponKey, asset(art.rel));
    this.ensureTextures([base, weaponKey]);
    if (!this.textureReady(base) || !this.textureReady(weaponKey)) {
      this.heldKey = '';
      return base;
    }
    const heldKey = heldWeaponTextureKey(heroClass, art.rel);
    if (this.heldKey !== heldKey || !this.textures.exists(heldKey)) {
      this.paintHeldTexture(heldKey, heroClass, base, weaponKey);
    }
    if (this.textureReady(heldKey)) {
      this.heldKey = heldKey;
      return heldKey;
    }
    this.heldKey = '';
    return base;
  }

  private paintHeldTexture(
    heldKey: string,
    heroClass: Game['save']['heroClass'],
    heroKey: string,
    weaponKey: string,
  ): void {
    const heroSrc = this.textures.get(heroKey).getSourceImage() as CanvasImageSource;
    const weaponSrc = this.textures.get(weaponKey).getSourceImage() as CanvasImageSource;
    const size = heldWeaponCanvasSize(heroClass);
    let canvas = this.textures.exists(heldKey)
      ? (this.textures.get(heldKey) as Phaser.Textures.CanvasTexture)
      : this.textures.createCanvas(heldKey, size.w, size.h);
    if (!canvas) return;
    if (canvas.width !== size.w || canvas.height !== size.h) canvas.setSize(size.w, size.h);
    const ctx = canvas.getContext();
    paintHeldWeapon(ctx, heroClass, heroSrc, weaponSrc);
    canvas.refresh();
  }

  private playerDisplaySize(bodyH: number): { w: number; h: number; key: string } {
    const key = this.playerTextureKey();
    const heroClass = this.game_.save.heroClass;
    const h = key.startsWith('held-') ? heldWeaponDisplayHeight(heroClass, bodyH) : bodyH;
    const aspect = key.startsWith('held-')
      ? heldWeaponCanvasSize(heroClass).w / heldWeaponCanvasSize(heroClass).h
      : heroSpriteAspect(heroClass);
    return { w: h * aspect, h, key };
  }

  /** Pick up a texture that finished after the sprite was created (retry after a failed decode). */
  private bindTexture(sprite: Phaser.GameObjects.Image, key: string): void {
    if (!key || sprite.texture.key === key) return;
    if (!this.textures.exists(key)) return;
    const src = this.textures.get(key).getSourceImage() as { width?: number };
    if ((src?.width ?? 0) < 8) return;
    sprite.setTexture(key);
    sprite.setOrigin(0.5, footOriginY(key));
  }

  /**
   * Living hit cue. setTintFill replaces every texel with white; combined with
   * the enemy preFX glow it can leave the WebGL pipeline stuck on that white shader.
   */
  private restTint(sprite: Phaser.GameObjects.Image, tint?: number): void {
    if (sprite.tintFill) sprite.resetPipeline();
    if (tint != null) sprite.setTint(tint);
    else sprite.clearTint();
  }

  // ---- frame --------------------------------------------------------------

  override update(_time: number, delta: number): void {
    const dt = delta / 1000;
    this.clock += dt;
    this.game_.tick(dt);

    const W = this.scale.width;
    const H = this.scale.height;
    if (W < 10 || H < 10) return;
    const game = this.game_;
    const battle = game.battle;
    const inPvp = game.mode === 'pvp' && !!game.pvpPlayback;
    const inBattle = game.mode !== 'camp' && !!battle && !inPvp;
    // Camp still animates (fire, embers). Cap it; fights stay at 60.
    this.applyFrameBudget(game.mode === 'camp' && !inPvp);
    this.refreshTexturePlan();

    const runKey = inPvp
      ? `pvp|${game.pvpPlayback!.result.duration}`
      : battle
        ? `${battle.run.title}|${game.mode}`
        : 'camp';
    if (runKey !== this.lastRunKey) {
      this.lastRunKey = runKey;
      this.resetViews();
    }

    this.layoutBg(W, H, game.bg);
    this.fx.clear();
    this.heroBar.clear();

    if (inPvp && game.pvpPlayback) this.renderPvp(game.pvpPlayback.fighters, W, H);
    else if (inBattle && battle) this.renderBattle(battle, W, H, dt);
    else this.renderCamp(W, H);

    this.floatStack = 0;
    const q = this.queue;
    this.queue = [];
    for (const ev of q) this.handleEvent(ev, W, H);

    this.floatStack = 0;
    const pq = this.pvpQueue;
    this.pvpQueue = [];
    for (const ev of pq) this.handlePvpEvent(ev, W, H);
  }

  private resetViews(): void {
    for (const v of this.enemyViews.values()) {
      v.sprite.destroy();
      v.bar.destroy();
    }
    this.enemyViews.clear();
    for (const v of this.pvpViews.values()) {
      v.sprite.destroy();
      v.bar.destroy();
      v.tag?.destroy();
    }
    this.pvpViews.clear();
    this.queue = [];
    this.pvpQueue = [];
    this.bgScroll = 0;
  }

  private layoutBg(W: number, H: number, bg: BackgroundId): void {
    this.ensureTextures([this.bgTextureKey(bg)]);
    // Keep the plate that's already up until the next one has real pixels,
    // so a demand load never flashes the camera color or a stretched medallion.
    if (this.currentBg !== bg && this.backdropReady(bg)) {
      const prev = this.currentBg;
      this.ensureWideBg(bg, W, H);
      if (this.bgSprites[bg]) {
        if (prev) this.releaseWideBg(prev);
        this.currentBg = bg;
      }
    } else if (this.currentBg === bg || (this.currentBg == null && this.backdropReady(bg))) {
      this.ensureWideBg(bg, W, H);
      if (this.bgSprites[bg]) this.currentBg = bg;
    }
    const shown = this.currentBg;
    const sprite = shown ? this.bgSprites[shown] : undefined;
    if (!sprite) return;
    const texH = this.mirrorSize.get(shown!)?.h ?? sprite.height;
    const scale = (BG_FLOOR_ANCHOR * H) / (BG_GROUND_LINE * texH);
    sprite.setVisible(true);
    sprite.setSize(W, H);
    sprite.setTileScale(scale, scale);
    sprite.tilePositionX = this.bgScroll / scale;
    sprite.tilePositionY = 0;
    // The old source can leave now that its sprite is gone.
    this.evictUnused(this.keepKeys);
  }

  private renderCamp(W: number, H: number): void {
    const groundY = groundLineY(H);
    this.hero.setVisible(false);
    this.heroBar.clear();
    for (const c of this.chips) c.img.setVisible(false);

    const propW = Math.min(W * 0.82, H * 1.15);
    this.campProps.setVisible(true);
    this.campProps.setDisplaySize(propW, propW * (224 / 520));
    this.campProps.setPosition(W * 0.68, groundY);

    const fireX = this.campProps.x - propW * 0.5 + propW * 0.18;
    const fireY = this.campProps.getBottomCenter().y - propW * 0.08;
    this.fireGlow.setVisible(true);
    this.fireGlow.setPosition(fireX, fireY);
    this.fireGlow.setRadius(H * 0.11 * (1 + 0.1 * Math.sin(this.clock * 9)));
    this.fireGlow.setAlpha(0.32 + 0.12 * Math.sin(this.clock * 13));
    this.embers.setPosition(fireX, fireY - H * 0.03).setVisible(true);
    this.embers.emitting = true;

    const sh = H * 0.34;
    const campHero = campHeroVisual(this.game_.save.heroClass);
    this.ensureTextures([campHero.key]);
    const shown = this.playerDisplaySize(sh);
    this.bindTexture(this.heroSleep, shown.key);
    this.heroSleep.setOrigin(0.5, footOriginY(this.heroSleep.texture.key));
    this.heroSleep.setVisible(true);
    this.heroSleep.setDisplaySize(shown.w, shown.h);
    const hx = W * 0.28;
    this.heroSleep.setPosition(hx, groundY);
    this.heroSleep.y += Math.sin(this.clock * 1.6) * 0.8;

    const pulse = 0.7 + 0.3 * Math.sin(this.clock * 1.6);
    this.bubble.setVisible(true);
    this.bubble.setPosition(hx + sh * campHero.aspect * 0.4, groundY - sh * 0.9);
    this.bubble.setRadius(H * 0.028 * pulse + H * 0.01);
    this.tag.setVisible(true);
    this.tag.setText('Zzz');
    this.tag.setStyle({
      fontFamily: '"Lilita One", Impact, sans-serif',
      fontStyle: 'normal',
      fontSize: `${Math.round(H * 0.055)}px`,
      color: '#cfe9ff',
      backgroundColor: 'transparent',
      stroke: '#1a3048',
      strokeThickness: Math.max(2, Math.round(H * 0.01)),
      padding: { x: 0, y: 0 },
    });
    this.tag.setPosition(hx + sh * campHero.aspect * 0.2, groundY - sh * 1.04 + Math.sin(this.clock * 2.2) * H * 0.008);
    this.tag.setAlpha(0.85 + 0.15 * Math.sin(this.clock * 2.2));
  }

  private renderBattle(b: NonNullable<Game['battle']>, W: number, H: number, dt: number): void {
    const groundY = groundLineY(H);
    this.heroSleep.setVisible(false);
    this.bubble.setVisible(false);

    const walkPx = H * 0.5;
    if (b.state === 'walk') this.bgScroll += walkPx * dt * this.game_.speed;

    const showCamp = b.nodeIndex <= 1 && (b.state === 'rest' || (b.state === 'walk' && b.nodeIndex === 1 && b.run.nodes[0]?.type === 'camp'));
    const propW = Math.min(W * 0.82, H * 1.15);
    if (showCamp) {
      const slide = b.state === 'walk' ? b.stateT * walkPx * this.game_.speed : 0;
      const px = W * 0.68 - slide;
      this.campProps.setVisible(true);
      this.campProps.setDisplaySize(propW, propW * (224 / 520));
      this.campProps.setPosition(px, groundY);
      const fireX = px - propW * 0.5 + propW * 0.18;
      const fireY = this.campProps.getBottomCenter().y - propW * 0.08;
      this.fireGlow.setVisible(true).setPosition(fireX, fireY);
      this.fireGlow.setRadius(H * 0.11 * (1 + 0.1 * Math.sin(this.clock * 9)));
      this.fireGlow.setAlpha(0.32 + 0.12 * Math.sin(this.clock * 13));
      this.embers.setPosition(fireX, fireY - H * 0.03).setVisible(true);
      this.embers.emitting = true;
    } else {
      this.campProps.setVisible(false);
      this.fireGlow.setVisible(false);
      this.embers.emitting = false;
      this.embers.setVisible(false);
    }

    // Clan Raid: 4v4-style party lanes (you + 3 AI) vs boss on the right.
    if (b.isClanRaid && b.raidAllies.length) {
      this.renderRaidParty(b, W, H, groundY);
      this.syncEnemies(b, W, H, groundY);
      return;
    }

    this.clearRaidAllyViews();
    this.hero.setVisible(true);
    const want = `hero-${this.game_.save.heroClass.toLowerCase()}`;
    if (want !== this.heroKey) {
      this.ensureTextures([want]);
      if (this.textureReady(want)) this.heroKey = want;
    }
    const shown = this.playerDisplaySize(H * 0.34);
    this.bindTexture(this.hero, shown.key);

    const hH = shown.h;
    const hW = shown.w;
    this.hero.setDisplaySize(hW, hH);
    let hx = HERO_X * W;
    let hy = groundY;
    let rot = 0;
    if (b.state === 'walk') {
      const t = this.clock * 11 * this.game_.speed;
      hy -= Math.abs(Math.sin(t)) * H * 0.012;
      rot = Math.sin(t) * 0.04;
    } else if (b.state === 'rest') {
      hy -= Math.sin(this.clock * 2) * H * 0.003;
    }
    if (b.heroSwingAnim > 0) {
      const p = 1 - b.heroSwingAnim / 0.3;
      hx += Math.sin(Math.PI * Math.min(1, p)) * W * 0.05;
      rot = Math.sin(Math.PI * Math.min(1, p)) * 0.22;
    }
    if (b.buffs.spinT > 0) rot = this.clock * 18;
    this.hero.setPosition(hx, hy);
    this.hero.setRotation(b.buffs.spinT > 0 ? 0 : rot);
    this.hero.setOrigin(0.5, footOriginY(this.hero.texture.key));
    if (b.heroHitFlash > 0) this.hero.setTint(0xff7777);
    else this.hero.clearTint();
    this.hero.setAlpha(b.state === 'defeat' ? 0.5 : 1);

    const heroTop = spriteTopY(hy, hH, this.hero.texture.key);
    this.drawHeroBar(b, hx, heroTop, H);
    this.drawBuffs(b, hx, heroTop, H);
    this.drawHeroFx(b, hx, hy, hH, W, H);

    this.syncEnemies(b, W, H, groundY);
  }

  private clearRaidAllyViews(): void {
    // Reuse pvpViews for raid allies; clear when leaving raid layout.
    if (!this.game_.battle?.isClanRaid) {
      for (const v of this.pvpViews.values()) {
        v.sprite.destroy();
        v.bar.destroy();
        v.tag?.destroy();
      }
      this.pvpViews.clear();
    }
  }

  private renderRaidParty(
    b: NonNullable<Game['battle']>,
    W: number,
    H: number,
    groundY: number,
  ): void {
    this.hideSoloActors();
    const seen = new Set<string>();
    const player = b.raidAllies.find((a) => a.isPlayer);
    for (const a of b.raidAllies) {
      seen.add(a.id);
      let view = this.pvpViews.get(a.id);
      if (!view) {
        const key = `hero-${a.heroClass.toLowerCase()}`;
        if (!this.textureReady(key)) {
          this.ensureTextures([key]);
          continue;
        }
        const sprite = this.add.image(0, 0, key).setOrigin(0.5, footOriginY(key)).setDepth(6);
        const bar = this.add.graphics().setDepth(11);
        let tag: Phaser.GameObjects.Text | null = null;
        if (a.isPlayer) {
          tag = this.add
            .text(0, 0, '1P', {
              fontFamily: 'Inter, sans-serif',
              fontStyle: '800',
              fontSize: '11px',
              color: '#ffffff',
              backgroundColor: '#2a6fe0',
              padding: { x: 4, y: 1 },
            })
            .setOrigin(0.5, 1)
            .setDepth(12);
        }
        view = { sprite, bar, tag };
        this.pvpViews.set(a.id, view);
      }
      this.updateRaidAllyView(view, a, W, H, groundY);
    }
    for (const [id, view] of this.pvpViews) {
      if (!seen.has(id)) {
        view.sprite.destroy();
        view.bar.destroy();
        view.tag?.destroy();
        this.pvpViews.delete(id);
      }
    }
    // Buff chips / FX anchored on the player lane.
    if (player) {
      const hx = player.x * W;
      const hH = H * 0.22;
      const hy = groundY;
      this.drawBuffs(b, hx, spriteTopY(hy, hH, `hero-${player.heroClass.toLowerCase()}`), H);
      this.drawHeroFx(b, hx, hy, hH, W, H);
    }
  }

  private updateRaidAllyView(
    view: PvpFighterView,
    a: RaidAlly,
    W: number,
    H: number,
    groundY: number,
  ): void {
    const bodyH = H * 0.22;
    const shown = a.isPlayer
      ? this.playerDisplaySize(bodyH)
      : { w: bodyH * heroSpriteAspect(a.heroClass), h: bodyH, key: `hero-${a.heroClass.toLowerCase()}` };
    const hH = shown.h;
    const hW = shown.w;
    let x = a.x * W;
    let y = groundY;
    let rot = 0;
    if (!a.dead) {
      y -= Math.abs(Math.sin(this.clock * 9 + a.x * 20)) * H * 0.006;
      if (a.swingAnim > 0) {
        const p = 1 - a.swingAnim / 0.28;
        x += Math.sin(Math.PI * Math.min(1, p)) * W * 0.035;
        rot = Math.sin(Math.PI * Math.min(1, p)) * 0.18;
      }
    }
    const s = view.sprite;
    this.bindTexture(s, shown.key);
    s.setDisplaySize(hW, hH);
    s.setPosition(x, y);
    s.setRotation(rot);
    if (a.dead) {
      const p = Math.min(1, a.deathT / 0.7);
      s.setAlpha(1 - p);
      s.setRotation(p * 0.7);
      s.x += p * W * 0.03;
      s.y -= Math.sin(p * Math.PI) * H * 0.025;
      this.restTint(s);
      view.bar.clear();
      view.tag?.setVisible(false);
      return;
    }
    s.setAlpha(1);
    if (a.hitFlash > 0) s.setTint(0xfff0dc);
    else this.restTint(s);

    const bar = view.bar;
    bar.clear();
    const bw = Math.max(H * 0.11, hW * 0.72);
    const bh = H * 0.018;
    const bx = x - bw / 2;
    const by = spriteTopY(y, hH, s.texture.key) - H * 0.015;
    bar.fillStyle(0x120808, 0.92);
    bar.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    bar.fillStyle(0xd23030, 1);
    bar.fillRect(bx, by, bw * Math.max(0, a.hp / a.maxHp), bh);
    bar.lineStyle(1, 0xffffff, 0.3);
    for (let i = 1; i < 4; i++) bar.lineBetween(bx + (bw * i) / 4, by, bx + (bw * i) / 4, by + bh);

    if (view.tag) {
      view.tag.setVisible(true);
      view.tag.setPosition(x, by - H * 0.008);
    }
  }

  private drawHeroBar(b: NonNullable<Game['battle']>, x: number, topY: number, H: number): void {
    const w = H * 0.16;
    const h = H * 0.02;
    const y = topY + H * 0.045;
    const pct = Math.max(0, b.hero.hp / b.hero.maxHp);
    this.heroBar.fillStyle(0x120808, 0.9);
    this.heroBar.fillRect(x - w / 2 - 1, y - 1, w + 2, h + 2);
    this.heroBar.fillStyle(0xd23030, 1);
    this.heroBar.fillRect(x - w / 2, y, w * pct, h);
    if (b.buffs.shield > 0) {
      const sp = Math.min(1, b.buffs.shield / b.hero.maxHp);
      this.heroBar.fillStyle(0x6db8ff, 0.95);
      this.heroBar.fillRect(x - w / 2, y - h * 0.5, w * sp, h * 0.5);
    }
    this.heroBar.lineStyle(1, 0xffffff, 0.35);
    for (let i = 1; i < 4; i++) {
      this.heroBar.lineBetween(x - w / 2 + (w * i) / 4, y, x - w / 2 + (w * i) / 4, y + h);
    }
    this.tag.setVisible(true);
    this.tag.setText('1P');
    this.tag.setStyle({
      fontFamily: 'Inter, sans-serif',
      fontStyle: '800',
      fontSize: `${Math.max(9, Math.round(H * 0.04))}px`,
      color: '#ffffff',
      backgroundColor: '#2a6fe0',
      stroke: '#000000',
      strokeThickness: 0,
      padding: { x: 5, y: 2 },
    });
    this.tag.setAlpha(1);
    this.tag.setPosition(x, y - H * 0.012);
  }

  private drawBuffs(b: NonNullable<Game['battle']>, x: number, topY: number, H: number): void {
    const active: SkillId[] = [];
    if (b.buffs.bannerT > 0) active.push('war-banner');
    if (b.buffs.shield > 0) active.push(b.buffs.glacial ? 'glacial-armor' : 'iron-skin');
    if (b.buffs.guardT > 0) active.push('executioners-guard');
    if (b.buffs.rallyT > 0) active.push('rally');
    if (b.buffs.cleaveStacks > 0) active.push('cleave');
    if (b.buffs.smokeT > 0) active.push('smoke-bomb');
    if (b.buffs.immuneT > 0) active.push('cloak-of-shadows');
    if (b.buffs.stealthT > 0) active.push('ambush');
    if (b.buffs.huntWindowT > 0) active.push('scent');
    const size = H * 0.055;
    const need = new Set(active);
    for (const c of this.chips) {
      if (!need.has(c.key.slice(0) as SkillId)) c.img.setVisible(false);
    }
    for (let i = 0; i < active.length; i++) {
      const id = active[i];
      let chip = this.chips.find((c) => c.key === id);
      if (!chip) {
        const key = `skill-${id}`;
        if (!this.textureReady(key)) {
          this.ensureTextures([key]);
          continue;
        }
        const img = this.add.image(0, 0, key).setDepth(12);
        chip = { key: id, img };
        this.chips.push(chip);
      }
      chip.img.setVisible(true);
      chip.img.setDisplaySize(size, size);
      chip.img.setPosition(x + H * 0.1 + i * (size + 3), topY + H * 0.06);
    }
  }

  private drawHeroFx(
    b: NonNullable<Game['battle']>,
    hx: number,
    hy: number,
    hH: number,
    W: number,
    H: number,
  ): void {
    const cy = hy - hH * 0.42;
    const g = this.fx;
    if (b.buffs.spinT > 0) {
      const rx = W * 0.24;
      const ry = H * 0.12;
      const t = this.clock * 18;
      // Warm underglow matching ref Bladestorm ring
      g.fillStyle(0xff9a2e, 0.18);
      g.fillEllipse(hx, cy, rx * 2.05, ry * 2.05);
      g.fillStyle(0xffe39a, 0.1);
      g.fillEllipse(hx, cy, rx * 1.35, ry * 1.35);
      for (let k = 0; k < 4; k++) {
        const base = t + (k * Math.PI * 2) / 4;
        for (let s = 0; s < 18; s++) {
          const a0 = base - s * 0.12;
          const a1 = base - (s + 1) * 0.12;
          const alpha = (1 - s / 18) * 0.98;
          const w = H * (0.042 - s * 0.0014);
          g.lineStyle(Math.max(1.5, w), s < 4 ? 0xfff0b8 : s < 10 ? 0xffb03a : 0xff6a12, alpha);
          g.lineBetween(
            hx + Math.cos(a0) * rx,
            cy + Math.sin(a0) * ry,
            hx + Math.cos(a1) * rx,
            cy + Math.sin(a1) * ry,
          );
        }
      }
    }
    if (b.buffs.shield > 0) {
      g.fillStyle(0x66b6ff, 0.16);
      g.fillCircle(hx, cy, hH * 0.55);
      g.lineStyle(2, 0x9fd4ff, 0.7);
      g.strokeCircle(hx, cy, hH * 0.55);
    }
    if (b.buffs.guardT > 0) {
      g.lineStyle(3, 0xf4e07a, 0.6 + 0.3 * Math.sin(this.clock * 12));
      g.strokeCircle(hx, cy, hH * 0.6);
    }
    if (b.buffs.bannerT > 0) {
      g.fillStyle(0xff4a2a, 0.1 + 0.05 * Math.sin(this.clock * 8));
      g.fillCircle(hx, cy, hH * 0.65);
    }
    if (b.buffs.huntWindowT > 0) {
      g.lineStyle(2, 0xe8a23a, 0.55 + 0.25 * Math.sin(this.clock * 10));
      g.strokeCircle(hx, cy, hH * 0.48);
    }
    if (b.buffs.rallyT > 0 && Math.random() < 0.3) {
      this.floatText(hx + (Math.random() - 0.5) * hH * 0.5, cy, '+', {
        color: '#7dff8b',
        size: H * 0.06,
        rise: H * 0.1,
        life: 700,
      });
    }
  }

  /**
   * Act trash/boss walk-in, dungeon packs, and Clan Raid adds all render here.
   * Left-facing art + east spawn → unflipped while approaching the party.
   */
  private syncEnemies(b: NonNullable<Game['battle']>, W: number, H: number, groundY: number): void {
    const faceX = enemyFaceTowardX({
      heroX: HERO_X,
      raidAllies: b.isClanRaid ? b.raidAllies : undefined,
    });
    const seen = new Set<number>();
    for (const e of b.enemies) {
      seen.add(e.id);
      let view = this.enemyViews.get(e.id);
      if (!view) {
        if (!this.textureReady(e.def.sprite)) {
          this.ensureTextures([e.def.sprite]);
          continue;
        }
        const sprite = this.add.image(0, 0, e.def.sprite).setOrigin(0.5, footOriginY(e.def.sprite)).setDepth(5);
        this.applyEnemyFacing(sprite, e.x, faceX);
        sprite.preFX?.addGlow(0xffe0b0, 1.6, 0, false, 0.1, 6);
        sprite.setInteractive({ useHandCursor: true });
        sprite.on('pointerdown', () => {
          const battle = this.game_.battle;
          if (!battle || this.game_.mode === 'camp' || this.game_.mode === 'pvp') return;
          battle.setFocusTarget(e.id);
        });
        const bar = this.add.graphics().setDepth(11);
        view = { sprite, bar };
        this.enemyViews.set(e.id, view);
      }
      this.updateEnemyView(view, e, W, H, groundY, faceX);
    }
    for (const [id, view] of this.enemyViews) {
      if (!seen.has(id)) {
        view.sprite.destroy();
        view.bar.destroy();
        this.enemyViews.delete(id);
      }
    }
  }

  /** Apply left-facing enemy art flip so the sprite looks toward `faceTowardX`. */
  private applyEnemyFacing(
    sprite: Phaser.GameObjects.Image,
    enemyX: number,
    faceTowardX: number,
  ): void {
    sprite.setFlipX(enemyFlipX(enemyX, faceTowardX));
  }

  private updateEnemyView(
    view: EnemyView,
    e: Enemy,
    W: number,
    H: number,
    groundY: number,
    faceTowardX = HERO_X,
  ): void {
    const tex = this.textures.get(e.def.sprite).getSourceImage() as HTMLImageElement;
    const h = H * e.def.size;
    const w = h * (tex.width / tex.height);
    let x = e.x * W;
    let y = groundY;
    if (!e.dead) {
      const walking = e.x > HERO_X + 0.2 && e.stunT <= 0;
      if (walking) y -= Math.abs(Math.sin(this.clock * 12 + e.id)) * H * 0.012;
      else y -= Math.abs(Math.sin(this.clock * 3 + e.id)) * H * 0.003;
      if (e.attackAnim > 0) x -= Math.sin(Math.PI * (1 - e.attackAnim / 0.25)) * W * 0.035;
    }
    const s = view.sprite;
    this.bindTexture(s, e.def.sprite);
    s.setDisplaySize(w, h);
    s.setPosition(x, y);
    this.applyEnemyFacing(s, e.x, faceTowardX);
    if (e.dead) {
      const p = Math.min(1, e.deathT / 0.7);
      s.setAlpha(1 - p);
      s.setRotation(p * 0.7);
      s.x += p * W * 0.04;
      s.y -= Math.sin(p * Math.PI) * H * 0.03;
      this.restTint(s);
      if (s.input?.enabled) s.disableInteractive();
      view.bar.clear();
      return;
    }
    if (!s.input?.enabled) s.setInteractive({ useHandCursor: true });
    if (e.windup) {
      s.setRotation(-0.22);
      s.y -= H * 0.02;
    } else {
      s.setRotation(e.stunT > 0 ? Math.sin(this.clock * 30) * 0.05 : 0);
    }
    if (e.hitFlash > 0) s.setTint(0xfff0dc);
    else if (e.shredT > 0) this.restTint(s, 0xffb0b0);
    else if (e.hunt > 0) this.restTint(s, 0xffc56a);
    else this.restTint(s);

    const bar = view.bar;
    bar.clear();
    const focused = this.game_.battle?.focusEnemyId === e.id;
    if (focused) {
      const pulse = 0.55 + 0.25 * Math.sin(this.clock * 8);
      bar.lineStyle(2, 0xffe27a, pulse);
      bar.strokeCircle(x, y - h * 0.35, Math.max(h * 0.28, w * 0.42));
    }
    const bw = Math.max(H * 0.14, w * 0.7);
    const bh = H * (e.def.role === 'trash' ? 0.016 : 0.022);
    const bx = x - bw / 2;
    const by = spriteTopY(y, h, e.def.sprite) - H * 0.02;
    bar.fillStyle(0x120808, 0.92);
    bar.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    bar.fillStyle(e.def.role === 'trash' ? 0xd23030 : 0xe8742a, 1);
    bar.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), bh);
    bar.lineStyle(1, 0xffffff, 0.3);
    for (let i = 1; i < 4; i++) bar.lineBetween(bx + (bw * i) / 4, by, bx + (bw * i) / 4, by + bh);
    if (e.stunT > 0) {
      bar.fillStyle(0xfff27a, 0.9);
      bar.fillCircle(x - h * 0.15, by - H * 0.022, H * 0.011);
      bar.fillCircle(x, by - H * 0.03, H * 0.011);
      bar.fillCircle(x + h * 0.15, by - H * 0.022, H * 0.011);
    }
    if (e.hunt > 0) {
      const n = Math.min(3, e.hunt);
      for (let i = 0; i < n; i++) {
        bar.fillStyle(0xe8a23a, 1);
        bar.fillCircle(bx + bw + H * 0.014 + i * H * 0.016, by + bh / 2, H * 0.006);
      }
    }
  }

  // ---- clan 4v4 stage -----------------------------------------------------

  private hideSoloActors(): void {
    this.hero.setVisible(false);
    this.heroSleep.setVisible(false);
    this.bubble.setVisible(false);
    this.campProps.setVisible(false);
    this.fireGlow.setVisible(false);
    this.embers.emitting = false;
    this.embers.setVisible(false);
    this.tag.setVisible(false);
    this.heroBar.clear();
    for (const c of this.chips) c.img.setVisible(false);
  }

  private renderPvp(fighters: PvpPlaybackFighter[], W: number, H: number): void {
    this.hideSoloActors();
    const groundY = groundLineY(H);
    const seen = new Set<string>();
    for (const f of fighters) {
      seen.add(f.id);
      let view = this.pvpViews.get(f.id);
      if (!view) {
        const key = `hero-${f.heroClass.toLowerCase()}`;
        if (!this.textureReady(key)) {
          this.ensureTextures([key]);
          continue;
        }
        const sprite = this.add.image(0, 0, key).setOrigin(0.5, footOriginY(key)).setDepth(f.team === 'ally' ? 6 : 5);
        if (f.team === 'enemy') {
          sprite.setFlipX(true);
          sprite.setTint(0xffc0c0);
        }
        const bar = this.add.graphics().setDepth(11);
        let tag: Phaser.GameObjects.Text | null = null;
        if (f.isPlayer) {
          tag = this.add
            .text(0, 0, '1P', {
              fontFamily: 'Inter, sans-serif',
              fontStyle: '800',
              fontSize: '11px',
              color: '#ffffff',
              backgroundColor: '#2a6fe0',
              padding: { x: 4, y: 1 },
            })
            .setOrigin(0.5, 1)
            .setDepth(12);
        }
        view = { sprite, bar, tag };
        this.pvpViews.set(f.id, view);
      }
      this.updatePvpFighterView(view, f, W, H, groundY);
    }
    for (const [id, view] of this.pvpViews) {
      if (!seen.has(id)) {
        view.sprite.destroy();
        view.bar.destroy();
        view.tag?.destroy();
        this.pvpViews.delete(id);
      }
    }
  }

  private updatePvpFighterView(
    view: PvpFighterView,
    f: PvpPlaybackFighter,
    W: number,
    H: number,
    groundY: number,
  ): void {
    const bodyH = H * 0.22;
    const shown = f.isPlayer
      ? this.playerDisplaySize(bodyH)
      : { w: bodyH * heroSpriteAspect(f.heroClass), h: bodyH, key: `hero-${f.heroClass.toLowerCase()}` };
    const hH = shown.h;
    const hW = shown.w;
    let x = f.x * W;
    let y = groundY;
    let rot = 0;
    if (!f.dead) {
      y -= Math.abs(Math.sin(this.clock * 9 + f.x * 20)) * H * 0.006;
      if (f.swingAnim > 0) {
        const p = 1 - f.swingAnim / 0.28;
        const dir = f.team === 'ally' ? 1 : -1;
        x += Math.sin(Math.PI * Math.min(1, p)) * W * 0.035 * dir;
        rot = Math.sin(Math.PI * Math.min(1, p)) * 0.18 * dir;
      }
    }
    const s = view.sprite;
    this.bindTexture(s, shown.key);
    s.setDisplaySize(hW, hH);
    s.setPosition(x, y);
    s.setRotation(rot);
    if (f.dead) {
      const p = Math.min(1, f.deathT / 0.7);
      s.setAlpha(1 - p);
      s.setRotation(p * 0.7 * (f.team === 'ally' ? -1 : 1));
      s.x += p * W * 0.03 * (f.team === 'ally' ? -1 : 1);
      s.y -= Math.sin(p * Math.PI) * H * 0.025;
      this.restTint(s, f.team === 'enemy' ? 0xffc0c0 : undefined);
      view.bar.clear();
      view.tag?.setVisible(false);
      return;
    }
    s.setAlpha(1);
    if (f.hitFlash > 0) s.setTint(0xfff0dc);
    else if (f.team === 'enemy') this.restTint(s, 0xffc0c0);
    else this.restTint(s);

    const bar = view.bar;
    bar.clear();
    const bw = Math.max(H * 0.11, hW * 0.72);
    const bh = H * 0.018;
    const bx = x - bw / 2;
    const by = spriteTopY(y, hH, s.texture.key) - H * 0.015;
    bar.fillStyle(0x120808, 0.92);
    bar.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    bar.fillStyle(f.team === 'ally' ? 0xd23030 : 0xe8742a, 1);
    bar.fillRect(bx, by, bw * Math.max(0, f.hp / f.maxHp), bh);
    bar.lineStyle(1, 0xffffff, 0.3);
    for (let i = 1; i < 4; i++) bar.lineBetween(bx + (bw * i) / 4, by, bx + (bw * i) / 4, by + bh);

    if (view.tag) {
      view.tag.setVisible(true);
      view.tag.setPosition(x, by - H * 0.008);
    }
  }

  private pvpFighterPos(
    name: string | undefined,
    team: 'ally' | 'enemy' | undefined,
    W: number,
    H: number,
  ): { x: number; y: number } {
    const pb = this.game_.pvpPlayback;
    const groundY = groundLineY(H);
    if (!pb || !name) return { x: W * 0.5, y: groundY - H * 0.12 };
    const f = pb.fighters.find((x) => x.name === name && (!team || x.team === team));
    if (!f) return { x: W * 0.5, y: groundY - H * 0.12 };
    const view = this.pvpViews.get(f.id);
    if (view) return { x: view.sprite.x, y: view.sprite.y - view.sprite.displayHeight * 0.55 };
    return { x: f.x * W, y: groundY - H * 0.14 };
  }

  private handlePvpEvent(ev: PvpEvent, W: number, H: number): void {
    // Longer float lives than adventure combat so hits stay readable at clan pace.
    switch (ev.t) {
      case 'skill': {
        const actor = this.pvpFighterPos(ev.actor, ev.team, W, H);
        const target = this.pvpFighterPos(ev.target, ev.targetTeam, W, H);
        const t = this.floatText(actor.x, actor.y - H * 0.12, ev.skillName ?? 'Skill', {
          color: '#e8c48a',
          size: H * 0.07,
          rise: H * 0.04,
          life: 1300,
          stroke: '#2a1408',
          family: '"Playfair Display", serif',
          weight: '900',
          pop: true,
        });
        t.setDepth(25);
        if (ev.dmg != null) {
          this.floatText(target.x + (Math.random() - 0.5) * W * 0.04, target.y, String(ev.dmg), {
            color: ev.crit ? '#ffe14a' : '#ff9a1f',
            size: H * (ev.crit ? 0.11 : 0.09),
            rise: H * 0.16,
            life: 1200,
            stroke: '#2a0c00',
          });
          if (ev.crit) this.cameras.main.shake(60, 0.002);
          this.burst.explode(6, target.x, target.y);
        }
        break;
      }
      case 'hit': {
        const target = this.pvpFighterPos(ev.target, ev.targetTeam, W, H);
        if (ev.dmg != null) {
          this.floatText(target.x + (Math.random() - 0.5) * W * 0.04, target.y, String(ev.dmg), {
            color: ev.crit ? '#ffe14a' : '#ff9a1f',
            size: H * (ev.crit ? 0.1 : 0.075),
            rise: H * 0.14,
            life: 1100,
            stroke: '#2a0c00',
          });
        }
        break;
      }
      case 'kill': {
        const target = this.pvpFighterPos(ev.target, ev.targetTeam, W, H);
        this.burst.explode(14, target.x, target.y);
        this.cameras.main.shake(100, 0.0035);
        this.floatText(target.x, target.y - H * 0.06, 'Fallen!', {
          color: '#ffb199',
          size: H * 0.065,
          rise: H * 0.06,
          life: 1300,
          stroke: '#3a0a0a',
        });
        break;
      }
      case 'end': {
        const t = this.floatText(W * 0.5, H * 0.22, ev.text, {
          color: this.game_.pvpPlayback?.result.won ? '#ffe9a8' : '#ffb199',
          size: H * 0.09,
          rise: H * 0.03,
          life: 1600,
          stroke: '#2a1408',
          family: '"Playfair Display", serif',
          weight: '900',
          pop: true,
        });
        t.setDepth(25);
        break;
      }
      default:
        break;
    }
  }

  // ---- events -------------------------------------------------------------

  private enemyPos(id: number, W: number, H: number): { x: number; y: number } {
    const v = this.enemyViews.get(id);
    const groundY = groundLineY(H);
    if (v) return { x: v.sprite.x, y: v.sprite.y - v.sprite.displayHeight * 0.55 };
    return { x: W * 0.5, y: groundY - H * 0.12 };
  }

  private handleEvent(ev: BattleEvent, W: number, H: number): void {
    const b = this.game_.battle;
    const heroX = HERO_X * W;
    const heroTop = groundLineY(H) - H * 0.34;
    switch (ev.t) {
      case 'hit': {
        const p = this.enemyPos(ev.enemyId, W, H);
        const big = ev.crit || !!ev.skill;
        this.floatText(p.x + (Math.random() - 0.5) * W * 0.05, p.y - H * 0.02, String(ev.dmg), {
          color: ev.crit ? '#ffe14a' : '#ff9a1f',
          size: H * (ev.crit ? 0.125 : big ? 0.105 : 0.088),
          rise: H * 0.18,
          life: 900,
          stroke: '#2a0c00',
        });
        if (ev.crit || (ev.skill && !ev.aoe)) this.cameras.main.shake(70, 0.0025);
        break;
      }
      case 'heroHit':
        this.floatText(heroX + W * 0.02, heroTop + H * 0.06, `-${ev.dmg}`, {
          color: ev.absorbed ? '#8fd0ff' : '#ff4b4b',
          size: H * 0.06,
          rise: H * 0.1,
          life: 700,
          stroke: '#240606',
        });
        break;
      case 'skill': {
        const ult = ev.ultimate;
        const t = this.floatText(heroX + W * 0.04, heroTop - H * 0.04, ev.name, {
          color: ult ? '#ffe9a8' : '#e8c48a',
          size: H * (ult ? 0.12 : 0.075),
          rise: H * 0.04,
          life: ult ? 1400 : 1000,
          stroke: '#2a1408',
          family: '"Playfair Display", serif',
          weight: '900',
          pop: true,
        });
        t.setDepth(25);
        break;
      }
      case 'energy': {
        if (this.clock - this.lastEnergyText < 0.35) break;
        this.lastEnergyText = this.clock;
        this.floatText(heroX - W * 0.07, heroTop + H * 0.2, `+${ev.amount}`, {
          color: '#ff9a1f',
          size: H * 0.06,
          rise: H * 0.07,
          life: 650,
          stroke: '#4a1700',
        });
        break;
      }
      case 'blocked':
        this.floatText(heroX + W * 0.05, heroTop + H * 0.05, 'Blocked!', {
          color: '#bfe6ff',
          size: H * 0.07,
          rise: H * 0.08,
          life: 700,
          stroke: '#10304a',
        });
        break;
      case 'heal':
        this.floatText(heroX, heroTop, `+${ev.amount} HP`, {
          color: '#7dff8b',
          size: H * 0.07,
          rise: H * 0.1,
          life: 900,
          stroke: '#0b3a14',
        });
        break;
      case 'kill': {
        const p = this.enemyPos(ev.enemyId, W, H);
        if (ev.role !== 'trash') {
          this.burst.explode(ev.role === 'boss' ? 34 : 16, p.x, p.y);
          this.cameras.main.shake(140, 0.004);
        }
        this.floatText(p.x, p.y - H * 0.08, `+${ev.xp} XP`, {
          color: '#ffe9a8',
          size: H * 0.045,
          rise: H * 0.07,
          life: 800,
          stroke: '#2a1a00',
        });
        break;
      }
      case 'shout': {
        const t = this.floatText(W * 0.5, H * 0.22, ev.text, {
          color: '#ffb199',
          size: H * 0.11,
          rise: H * 0.03,
          life: 1500,
          stroke: '#3a0a0a',
          family: '"Playfair Display", serif',
          weight: '900',
          pop: true,
        });
        t.setDepth(25);
        break;
      }
      case 'stun': {
        const p = this.enemyPos(ev.enemyId, W, H);
        this.burst.explode(8, p.x, p.y);
        break;
      }
      default:
        break;
    }
    void b;
  }

  private floatText(
    x: number,
    y: number,
    text: string,
    o: {
      color: string;
      size: number;
      rise: number;
      life: number;
      stroke?: string;
      family?: string;
      weight?: string;
      pop?: boolean;
    },
  ): Phaser.GameObjects.Text {
    const slot = this.floatStack++;
    // Same-frame 4v4 casts share a point. Step a full line so the words don't occupy the same pixels.
    const line = Math.max(16, Math.round(o.size));
    const row = slot === 0 ? 0 : 1 + ((slot - 1) % 4);
    const col = slot === 0 ? 0 : ((slot - 1) % 3) - 1;
    const x0 = x + col * Math.round(line * 0.55);
    const y0 = y - row * line;
    const t = this.obtainFloat();
    t.setStyle({
      fontFamily: o.family ?? '"Lilita One", Impact, sans-serif',
      fontStyle: o.weight ?? 'normal',
      fontSize: `${Math.round(o.size)}px`,
      color: o.color,
      stroke: o.stroke ?? '#2a1300',
      strokeThickness: Math.max(4, Math.round(o.size * 0.22)),
    });
    t.setText(text).setPosition(x0, y0).setDepth(20);
    if (o.pop) {
      t.setScale(0.4);
      this.tweens.add({ targets: t, scale: 1, duration: 160, ease: 'Back.Out' });
    }
    this.tweens.add({
      targets: t,
      y: y0 - o.rise,
      alpha: { from: 1, to: 0 },
      duration: o.life,
      delay: o.pop ? 250 : 0,
      ease: 'Cubic.Out',
      onComplete: () => this.recycleFloat(t),
    });
    return t;
  }

  private obtainFloat(): Phaser.GameObjects.Text {
    const pooled = this.floatPool.pop();
    const t =
      pooled ??
      this.add
        .text(0, 0, '', {
          fontFamily: '"Lilita One", Impact, sans-serif',
          fontSize: '16px',
          color: '#ffffff',
        })
        .setOrigin(0.5)
        .setDepth(20);
    this.tweens.killTweensOf(t);
    t.setActive(true).setVisible(true).setAlpha(1).setScale(1).setAngle(0).setDepth(20);
    this.floatLive.add(t);
    return t;
  }

  private recycleFloat(t: Phaser.GameObjects.Text): void {
    if (!this.floatLive.has(t)) return;
    this.floatLive.delete(t);
    this.tweens.killTweensOf(t);
    t.setVisible(false).setActive(false).setAlpha(0).setScale(1);
    this.floatPool.push(t);
  }
}
