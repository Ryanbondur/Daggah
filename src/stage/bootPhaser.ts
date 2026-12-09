import type { Game } from '../game/game';

/** Opaque handle; avoid static Phaser import in the shell entry. */
export type PhaserHandle = object;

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
    return new Phaser.Game({
      type: Phaser.AUTO,
      parent,
      backgroundColor: '#0b0b12',
      scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
      scene,
      banner: false,
      audio: { noAudio: true },
      // Illustrated art, not pixel art. pixelArt / roundPixels would crunch it.
      // HTMLImageElement shares the browser image cache with the UI preloader
      // and avoids the XHR blob path that drops decodes under a full queue.
      loader: { imageLoadType: 'HTMLImageElement', maxParallelDownloads: 6 },
      render: { antialias: true, roundPixels: false, pixelArt: false },
    });
  })();
  return pending;
}
