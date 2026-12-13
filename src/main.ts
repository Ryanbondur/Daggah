import './style.css';
import './fonts.css';
import { fetchMe, readAuthSession } from './game/authSession';
import { getCloudLinkStatus, syncCloudSave } from './game/cloudSave';
import { Game } from './game/game';
import { refreshSeasonClock } from './game/seasonAuthority';
import { ensurePhaser, syncStageProgress } from './stage/bootPhaser';
import { mountUI } from './ui';
import {
  BOOT_WEIGHT,
  campUrls,
  classArtUrls,
  criticalUiUrls,
  openBootScreen,
} from './ui/loadingScreen';

/**
 * Phaser draws names and combat text once, so those faces need to be ready
 * before the canvas starts. The login sheet does not wait on this.
 */
function canvasFontsReady(): Promise<void> {
  const loads = Promise.all([
    document.fonts.load('900 16px "Playfair Display"'),
    document.fonts.load('800 16px "Playfair Display"'),
    document.fonts.load('700 16px "Playfair Display"'),
    document.fonts.load('500 16px Inter'),
    document.fonts.load('600 16px Inter'),
    document.fonts.load('700 16px Inter'),
    document.fonts.load('800 16px Inter'),
    document.fonts.load('400 16px "Lilita One"'),
  ]).then(
    () => undefined,
    () => undefined,
  );
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, 1500);
    loads.then(() => {
      window.clearTimeout(timer);
      resolve();
    });
  });
}

async function boot(): Promise<void> {
  const screen = openBootScreen();
  const storage = (() => {
    try {
      return window.localStorage;
    } catch {
      return undefined;
    }
  })();
  const game = new Game(storage);
  screen.settle('save', BOOT_WEIGHT.save);

  // Refresh session username if logged in; drop stale tokens.
  if (readAuthSession(storage)) {
    screen.watch('session', BOOT_WEIGHT.session, () => fetchMe(storage).then(() => undefined));
  } else {
    screen.settle('session', BOOT_WEIGHT.session);
  }

  // Pull on boot when linked (username session / account code) or when identity may be present.
  const linked = getCloudLinkStatus(storage).linked;
  screen.watch('cloud', BOOT_WEIGHT.cloud, () =>
    syncCloudSave(storage, game.save, Date.now(), { askOnConflict: linked }).then(({ save, result }) => {
      if (result.status === 'pulled') {
        game.replaceSave(save);
        game.toast('Restored newer cloud save', 'good');
        return;
      }
      if (result.status === 'conflict' && linked) {
        const cloudNewer = (result.cloud.savedAt ?? 0) > (result.local.savedAt ?? 0);
        // Newer wins automatically on boot; Settings → Sync now can ask.
        if (cloudNewer) {
          game.replaceSave(result.cloud);
          game.toast('Loaded newer cloud save', 'good');
        }
      }
    }),
  );

  screen.watch('season', BOOT_WEIGHT.season, () =>
    refreshSeasonClock().then((ok) => {
      if (!ok) return;
      game.syncGlobalSeason();
      game.emit({ t: 'change' });
    }),
  );

  screen.watch('fonts', BOOT_WEIGHT.fonts, () => {
    const fonts = document.fonts;
    if (!fonts?.load) return Promise.resolve();
    return Promise.all([
      fonts.load('900 20px "Playfair Display"'),
      fonts.load('400 20px "Lilita One"'),
      fonts.load('700 20px "Inter"'),
    ]).then(() => undefined);
  });

  screen.preload('ui', BOOT_WEIGHT.ui, criticalUiUrls());
  screen.preload('classes', BOOT_WEIGHT.classes, classArtUrls());
  screen.preload('camp', BOOT_WEIGHT.camp, campUrls());
  screen.armStage();

  // Prefetch the lazy Phaser chunk while the shell paints. Fonts preload from index.html.
  void Promise.all([import('phaser'), import('./stage/StageScene')]).catch(() => undefined);
  const fontsReady = canvasFontsReady();

  const root = document.getElementById('app')!;
  let phaserParent: HTMLElement | null = null;

  const ensureStage = async (): Promise<void> => {
    if (!phaserParent) return;
    await fontsReady;
    const phaser = await ensurePhaser(game, phaserParent);
    (window as unknown as { __daggah: unknown }).__daggah = { game, phaser };
  };

  ({ phaserParent } = mountUI(game, root, { ensureStage }));

  // Camp is the cold-start home screen — mount the stage so backdrop/fire/tent/hero
  // paint without requiring a Battle round-trip first (keeps Phaser lazy-chunked).
  void ensureStage().catch(() => screen.fail('stage'));

  (window as unknown as { __daggah: unknown }).__daggah = { game, phaser: null };

  screen.setRetryHook(async () => {
    syncStageProgress();
    await ensureStage();
  });

  await screen.finish();

  // While the app is open, the season end (timer at zero) uses the same rollover as boot.
  window.setInterval(() => {
    game.syncGlobalSeason();
    game.persist();
  }, 5000);

  // iPhone Safari freezes rAF/Phaser while backgrounded — catch up on resume via sim ticks.
  let backgroundedAt: number | null = null;
  const markBackgrounded = () => {
    if (backgroundedAt == null) backgroundedAt = Date.now();
    game.persist();
  };
  const applyResumeCatchUp = () => {
    if (backgroundedAt == null) return;
    const elapsed = Date.now() - backgroundedAt;
    backgroundedAt = null;
    game.syncGlobalSeason();
    game.applyOffline(elapsed);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) markBackgrounded();
    else applyResumeCatchUp();
  });
  // Page Lifecycle (Safari): freeze ≈ background kill of timers/rAF.
  document.addEventListener('freeze', markBackgrounded);
  document.addEventListener('resume', applyResumeCatchUp);
  window.addEventListener('pagehide', markBackgrounded);
  window.addEventListener('pageshow', applyResumeCatchUp);
}

void boot();
