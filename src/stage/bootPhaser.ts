import type { Game } from '../game/game';
import { STAGE_TASK_ID, STAGE_TASK_WEIGHT, reportLoad } from '../ui/loadProgress';
import { CAMP_FPS_LIMIT, FIGHT_FPS_LIMIT, stageCanvasResolution } from './stageBudget';

/** Opaque handle; avoid static Phaser import in the shell entry. */
export type PhaserHandle = object;

interface StageLoader {
  on(event: 'progress', cb: (value: number) => void): void;
  once(event: 'complete', cb: () => void): void;
  progress: number;
  totalToLoad: number;
  isLoading?: () => boolean;
}

/**
 * Pin the canvas backing store to CSS pixels. `resolution` is not a Phaser 3.90
 * render field; the scale manager already uses the CSS box. If a future build
 * (or a zoom) inflates the buffer by devicePixelRatio, snap it back.
 */
function pinCanvasResolution(
  game: { canvas: HTMLCanvasElement | null; scale: { resize: (width: number, height: number) => void } },
  resolution: number,
): void {
  const canvas = game.canvas;
  if (!canvas) return;
  const cssW = canvas.clientWidth || canvas.width;
  const cssH = canvas.clientHeight || canvas.height;
  if (cssW < 2 || cssH < 2) return;
  const maxW = Math.max(1, Math.round(cssW * resolution));
  const maxH = Math.max(1, Math.round(cssH * resolution));
  if (canvas.width <= maxW + 1 && canvas.height <= maxH + 1) return;
  game.scale.resize(cssW, cssH);
}

let pending: Promise<PhaserHandle> | null = null;
let stageLoad: StageLoader | null = null;

/**
 * Lazily load Phaser + StageScene and mount the canvas once.
 * Safe to call repeatedly; concurrent callers share one promise.
 * A rejected boot clears the promise so the loading screen Retry can try again.
 * Callers: cold-start Camp (main), Camp/Adventure tab switches, Battle/PvP flows.
 */
export function ensurePhaser(game: Game, parent: HTMLElement): Promise<PhaserHandle> {
  if (pending) return pending;
  pending = (async (): Promise<PhaserHandle> => {
    try {
      const [{ default: Phaser }, { StageScene }] = await Promise.all([
        import('phaser'),
        import('./StageScene'),
      ]);
      const scene = new StageScene(game);
      // Explicit resolution 1, capped at devicePixelRatio 1. The canvas backing
      // store stays the CSS size so a 2× or 3× phone does not multiply fill.
      const resolution = stageCanvasResolution(window.devicePixelRatio);
      const phaser = new Phaser.Game({
        type: Phaser.AUTO,
        parent,
        backgroundColor: '#0b0b12',
        // Camp starts here. The scene raises the cap to FIGHT_FPS_LIMIT in a fight
        // by writing TimeStep._limitRate; the limiter stays bound for the session.
        fps: { target: FIGHT_FPS_LIMIT, limit: CAMP_FPS_LIMIT, smoothStep: false },
        scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%', zoom: 1 },
        scene,
        banner: false,
        audio: { noAudio: true },
        // Illustrated art, not pixel art. pixelArt / roundPixels would crunch it.
        // HTMLImageElement shares the browser image cache with the UI preloader
        // and avoids the XHR blob path that drops decodes under a full queue.
        loader: { imageLoadType: 'HTMLImageElement', maxParallelDownloads: 6 },
        render: { antialias: true, roundPixels: false, pixelArt: false },
        callbacks: {
          postBoot: () => {
            // Scene plugins are installed before postBoot. If a build boots
            // the loader later, wait a few frames, then release the bar.
            const tryBind = (left: number) => {
              const load = scene.load as unknown as StageLoader | undefined;
              if (load) {
                bindStageLoad(load);
                return;
              }
              if (left <= 0) {
                reportLoad(STAGE_TASK_ID, 1, STAGE_TASK_WEIGHT);
                return;
              }
              requestAnimationFrame(() => tryBind(left - 1));
            };
            tryBind(30);
          },
        },
      });
      phaser.scale.zoom = 1;
      const pin = () => pinCanvasResolution(phaser, resolution);
      phaser.events.once(Phaser.Core.Events.READY, pin);
      phaser.scale.on(Phaser.Scale.Events.RESIZE, pin);
      return phaser;
    } catch (err) {
      pending = null;
      throw err;
    }
  })();
  return pending;
}

/**
 * Push the current Phaser loader fraction into the active LoadProgress session.
 * After cold boot clears that session, these calls are no-ops (no overlay).
 */
export function syncStageProgress(): void {
  const load = stageLoad;
  if (!load) return;
  const loading = typeof load.isLoading === 'function' && load.isLoading();
  if (!loading && load.totalToLoad > 0) {
    reportLoad(STAGE_TASK_ID, 1, STAGE_TASK_WEIGHT);
    return;
  }
  reportLoad(STAGE_TASK_ID, load.progress || 0, STAGE_TASK_WEIGHT);
}

function bindStageLoad(load: StageLoader | undefined): void {
  if (!load || stageLoad === load) return;
  stageLoad = load;
  load.on('progress', (value) => {
    reportLoad(STAGE_TASK_ID, value, STAGE_TASK_WEIGHT);
  });
  load.once('complete', () => {
    reportLoad(STAGE_TASK_ID, 1, STAGE_TASK_WEIGHT);
  });
  syncStageProgress();
}
