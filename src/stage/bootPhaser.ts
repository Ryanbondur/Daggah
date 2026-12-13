import type { Game } from '../game/game';
import { CAMP_FPS_LIMIT, FIGHT_FPS_LIMIT, stageCanvasResolution } from './stageBudget';

/** Opaque handle; avoid static Phaser import in the shell entry. */
export type PhaserHandle = object;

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

/**
 * Lazily load Phaser + StageScene and mount the canvas once.
 * Safe to call repeatedly; concurrent callers share one promise.
 * Callers: cold-start Camp (main), Camp/Adventure tab switches, Battle/PvP flows.
 */
export function ensurePhaser(game: Game, parent: HTMLElement): Promise<PhaserHandle> {
  if (pending) return pending;
  pending = (async (): Promise<PhaserHandle> => {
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
    });
    phaser.scale.zoom = 1;
    const pin = () => pinCanvasResolution(phaser, resolution);
    phaser.events.once(Phaser.Core.Events.READY, pin);
    phaser.scale.on(Phaser.Scale.Events.RESIZE, pin);
    return phaser;
  })();
  return pending;
}
