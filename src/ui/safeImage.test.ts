import { describe, expect, it } from 'vitest';
import { HERO_CLASSES } from '../data/types';
import { HERO_SPRITE_SIZE } from './portrait';
import {
  cleanImageUrl,
  crestFallbackUri,
  handleSafeImgError,
  iconFallbackUri,
  portraitFallbackStyle,
  portraitFallbackUri,
  portraitImg,
  preferredImageSrc,
  retryImageUrl,
  safeImg,
} from './safeImage';

function fakeImg(src: string, fallback: string): HTMLImageElement {
  const img = {
    dataset: { src, fallback } as DOMStringMap,
    src,
    currentSrc: '',
    onerror: () => undefined,
    classList: { contains: () => true },
  };
  return img as unknown as HTMLImageElement;
}

describe('safe image', () => {
  it('retries a failed load once, then shows the in-theme fallback', () => {
    const fallback = crestFallbackUri();
    const img = fakeImg('/assets/sprites/hero-mage.webp', fallback);
    handleSafeImgError(img);
    expect(img.dataset.retry).toBe('1');
    expect(img.src).toBe(retryImageUrl('/assets/sprites/hero-mage.webp'));
    expect(preferredImageSrc('/assets/sprites/hero-mage.webp')).toContain('retry=1');

    handleSafeImgError(img);
    expect(img.dataset.gaveUp).toBe('1');
    expect(img.src).toBe(fallback);
    expect(img.src.startsWith('data:image/svg+xml,')).toBe(true);
    expect(img.onerror).toBeNull();

    const stuck = img.src;
    handleSafeImgError(img);
    expect(img.src).toBe(stuck);
  });

  it('never points a tag at an empty src', () => {
    const html = safeImg('/assets/icons/nav/camp.webp', { width: 160, height: 118 });
    expect(html).toContain('class="safe-img"');
    expect(html).toContain('width="160"');
    expect(html).toContain('height="118"');
    expect(html).toContain('data-fallback="data:image/svg+xml,');
    expect(html).not.toContain('src=""');
    expect(html).not.toContain("src=''");
  });

  it('reserves each class portrait and embeds that class silhouette', () => {
    for (const heroClass of HERO_CLASSES) {
      const html = portraitImg(heroClass, { id: 'hero-avatar' });
      const size = HERO_SPRITE_SIZE[heroClass];
      expect(html).toContain(`width="${size.w}"`);
      expect(html).toContain(`height="${size.h}"`);
      expect(html).toContain('height:auto');
      expect(html).toContain('data-src="');
      expect(html).toContain(portraitFallbackUri(heroClass).slice(0, 24));
      expect(portraitFallbackUri(heroClass)).not.toBe(iconFallbackUri());
      expect(portraitFallbackStyle(heroClass)).toContain('--portrait-fallback:url(');
    }
    expect(portraitFallbackUri('Warrior')).not.toBe(portraitFallbackUri('Rogue'));
    expect(portraitFallbackUri('Mage')).not.toBe(portraitFallbackUri('Ranger'));
  });

  it('strips a retry query back to the clean asset url', () => {
    expect(cleanImageUrl('/assets/ui/clan-hall.webp?retry=1')).toBe('/assets/ui/clan-hall.webp');
  });
});
