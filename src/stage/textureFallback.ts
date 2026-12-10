/**
 * In-game stand-in when a Phaser texture 404s or fails to decode.
 * Backdrop JPGs are 1280×720. Anything smaller is this medallion (or a
 * failed decode) and must not be scaled up to fill the stage.
 */
export const BACKDROP_MIN_W = 320;
export const BACKDROP_MIN_H = 180;

export function isBackdropSource(width: number, height: number): boolean {
  return width >= BACKDROP_MIN_W && height >= BACKDROP_MIN_H;
}

export function paintFallbackMedallion(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#3a2a22';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size * 0.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#d8b45a';
  ctx.lineWidth = Math.max(2, size * 0.04);
  ctx.stroke();
  ctx.fillStyle = '#14110e';
  ctx.beginPath();
  ctx.arc(size / 2, size * 0.42, size * 0.18, Math.PI, 0);
  ctx.lineTo(size * 0.68, size * 0.72);
  ctx.quadraticCurveTo(size / 2, size * 0.86, size * 0.32, size * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f4e6c8';
  const eye = size * 0.035;
  ctx.beginPath();
  ctx.arc(size * 0.44, size * 0.44, eye, 0, Math.PI * 2);
  ctx.arc(size * 0.56, size * 0.44, eye, 0, Math.PI * 2);
  ctx.fill();
}
