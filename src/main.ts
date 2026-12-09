import '@fontsource/playfair-display/700.css';
import '@fontsource/playfair-display/800.css';
import '@fontsource/playfair-display/900.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import '@fontsource/lilita-one/400.css';
import './style.css';
import { fetchMe, readAuthSession } from './game/authSession';
import { getCloudLinkStatus, syncCloudSave } from './game/cloudSave';
import { Game } from './game/game';
import { refreshSeasonClock } from './game/seasonAuthority';
import { ensurePhaser } from './stage/bootPhaser';
import { mountUI } from './ui';

async function boot(): Promise<void> {
  const storage = (() => {
    try {
      return window.localStorage;
    } catch {
      return undefined;
    }
  })();
  const game = new Game(storage);

  // Refresh session username if logged in; drop stale tokens.
  if (readAuthSession(storage)) {
    void fetchMe(storage);
  }

  // Pull on boot when linked (username session / account code) or when identity may be present.
  const linked = getCloudLinkStatus(storage).linked;
  void syncCloudSave(storage, game.save, Date.now(), { askOnConflict: linked }).then(({ save, result }) => {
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
  });

  void refreshSeasonClock().then((ok) => {
    if (!ok) return;
    game.syncGlobalSeason();
    game.emit({ t: 'change' });
  });

  // Prefetch the lazy Phaser chunk while fonts warm so Camp cold-start paints sooner.
  void Promise.all([import('phaser'), import('./stage/StageScene')]).catch(() => undefined);

  await Promise.all([
    document.fonts.load('900 20px "Playfair Display"'),
    document.fonts.load('400 20px "Lilita One"'),
    document.fonts.load('700 20px "Inter"'),
  ]).catch(() => undefined);

  const root = document.getElementById('app')!;
  let phaserParent: HTMLElement | null = null;

  const ensureStage = async (): Promise<void> => {
    if (!phaserParent) return;
    const phaser = await ensurePhaser(game, phaserParent);
    (window as unknown as { __daggah: unknown }).__daggah = { game, phaser };
  };

  ({ phaserParent } = mountUI(game, root, { ensureStage }));

  // Camp is the cold-start home screen — mount the stage so backdrop/fire/tent/hero
  // paint without requiring a Battle round-trip first (keeps Phaser lazy-chunked).
  void ensureStage();

  (window as unknown as { __daggah: unknown }).__daggah = { game, phaser: null };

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
