import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARMOR_SLOTS } from '../data/armor';
import { ALL_SET_IDS, SET_SLOTS, SLOTS, rollItem, setAllowedForClass } from '../data/gear';
import { HERO_CLASSES } from '../data/types';
import { buildAiMember, type AiGearTier } from '../game/clan';
import { mulberry32 } from '../game/rng';
import { ENEMY_SPRITES, SKILL_IDS, heroSprite, itemIcon, skillIcon } from './assets';
import { assetRelFromUrl, referencedAssetRels } from './assetManifest';

const ROOT = resolve(__dirname, '../..');

function assetFileExists(rel: string): boolean {
  return existsSync(resolve(ROOT, 'public/assets', rel)) || existsSync(resolve(ROOT, 'src/assets', rel));
}

function walkSources(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === 'node_modules' || name === 'dist') continue;
      walkSources(p, acc);
    } else if (/\.(ts|css|html)$/.test(name)) acc.push(p);
  }
  return acc;
}

function isAssetRel(rel: string): boolean {
  return /^[A-Za-z0-9_./-]+\.(?:webp|jpg|png|svg)$/.test(rel) && !rel.split('/').includes('..');
}

/** Concrete asset paths written as string literals (not template interpolations). */
function literalAssetRels(): string[] {
  const rels = new Set<string>();
  const files = [...walkSources(resolve(ROOT, 'src')), resolve(ROOT, 'index.html')].filter((p) => existsSync(p));
  const assetCall = /asset\(\s*['"]([^'"]+)['"]\s*\)/g;
  const assetPath = /assets\/([A-Za-z0-9_./-]+\.(?:webp|jpg|png|svg))/g;
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(assetCall)) {
      if (isAssetRel(match[1]!)) rels.add(match[1]!);
    }
    for (const match of text.matchAll(assetPath)) {
      if (isAssetRel(match[1]!)) rels.add(match[1]!);
    }
  }
  return [...rels];
}

describe('referenced image assets', () => {
  const rels = [...new Set([...referencedAssetRels(), ...literalAssetRels()])];

  it('fails when any referenced asset path is missing from the build', () => {
    expect(rels.length).toBeGreaterThan(200);
    const missing = rels.filter((rel) => !assetFileExists(rel));
    expect(missing).toEqual([]);
  });

  it('resolves every class portrait, enemy sprite, and skill icon key', () => {
    for (const heroClass of HERO_CLASSES) {
      const rel = assetRelFromUrl(heroSprite(heroClass));
      expect(rel, heroClass).toBe(`sprites/hero-${heroClass.toLowerCase()}.webp`);
      expect(assetFileExists(rel), rel).toBe(true);
    }
    for (const key of ENEMY_SPRITES) {
      expect(assetFileExists(`sprites/${key}.webp`), key).toBe(true);
    }
    for (const id of SKILL_IDS) {
      expect(assetFileExists(`icons/skills/${id}.webp`), id).toBe(true);
    }
  });

  it('resolves every AI member portrait, skill, and gear image', () => {
    const tiers: AiGearTier[] = ['scaled', 'endgame'];
    for (const heroClass of HERO_CLASSES) {
      for (const tier of tiers) {
        for (const seed of [1, 7, 99]) {
          const member = buildAiMember(mulberry32(seed + heroClass.length), heroClass, 20, 'member', tier);
          expect(assetFileExists(assetRelFromUrl(heroSprite(member.heroClass))), member.name).toBe(true);
          for (const id of member.loadout) {
            const rel = assetRelFromUrl(skillIcon(id));
            expect(assetFileExists(rel), `${member.heroClass} skill ${id}`).toBe(true);
          }
          for (const slot of SLOTS) {
            const item = member.gear?.[slot];
            if (!item) continue;
            const rel = assetRelFromUrl(itemIcon(item));
            expect(assetFileExists(rel), `${member.heroClass} ${tier} ${slot} -> ${rel}`).toBe(true);
          }
        }
      }
    }
  });

  it('resolves an icon for every set, gear slot, and class that can wear it', () => {
    const missing: string[] = [];
    for (const setId of ALL_SET_IDS) {
      for (const heroClass of HERO_CLASSES) {
        if (!setAllowedForClass(setId, heroClass)) continue;
        for (const slot of SET_SLOTS) {
          const item = rollItem(mulberry32(setId.length + slot.length), {
            gearLevel: 20,
            rarity: 'epic',
            slot,
            setId,
            heroClass,
          });
          const rel = assetRelFromUrl(itemIcon(item));
          if (!assetFileExists(rel)) {
            missing.push(`${setId} ${heroClass} ${slot} "${item.name}" -> ${rel}`);
          }
        }
      }
    }
    expect(missing, missing.join('\n')).toEqual([]);
  });

  it('resolves every armor and weapon image key the icon helpers can return', () => {
    for (const rel of referencedAssetRels()) {
      if (!rel.startsWith('icons/')) continue;
      expect(assetFileExists(rel), rel).toBe(true);
    }
    expect(ARMOR_SLOTS.length).toBeGreaterThan(0);
  });
});

/** JPEG SOF or WebP VP8/VP8L/VP8X canvas size. Enough to lock the image diet. */
function imageSize(buf: Buffer): { w: number; h: number } {
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 8 < buf.length) {
      if (buf[i] !== 0xff) break;
      const marker = buf[i + 1]!;
      if (marker === 0xd8 || marker === 0xd9) {
        i += 2;
        continue;
      }
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xc2) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
  }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buf.length >= 30) {
      return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  throw new Error('unrecognized image');
}

function publicAssetSize(rel: string): { w: number; h: number } {
  return imageSize(readFileSync(resolve(ROOT, 'public/assets', rel)));
}

describe('image diet', () => {
  it('does not ship the unused public parchment and stone copies', () => {
    expect(existsSync(resolve(ROOT, 'public/assets/ui/tex-parchment.jpg'))).toBe(false);
    expect(existsSync(resolve(ROOT, 'public/assets/ui/tex-stone.jpg'))).toBe(false);
    for (const name of ['tex-parchment.jpg', 'tex-stone.jpg']) {
      const buf = readFileSync(resolve(ROOT, 'src/assets/ui', name));
      const { w, h } = imageSize(buf);
      expect(w, name).toBeLessThanOrEqual(992);
      expect(h, name).toBeLessThanOrEqual(992);
      expect(w, name).toBeGreaterThan(900);
    }
  });

  it('keeps small icons at the size they are displayed', () => {
    const caps: { dir: string; max: number }[] = [
      { dir: 'icons/nav', max: 112 },
      { dir: 'icons/capes', max: 192 },
    ];
    for (const pack of 'abcdefghijk') caps.push({ dir: `icons/gear-${pack}`, max: 152 });
    const tooBig: string[] = [];
    const walk = (dir: string, max: number) => {
      const abs = resolve(ROOT, 'public/assets', dir);
      for (const name of readdirSync(abs)) {
        const p = join(abs, name);
        if (statSync(p).isDirectory()) walk(join(dir, name), max);
        else if (name.endsWith('.webp')) {
          const { w, h } = imageSize(readFileSync(p));
          if (w > max || h > max) tooBig.push(`${join(dir, name)} ${w}x${h} > ${max}`);
        }
      }
    };
    for (const { dir, max } of caps) walk(dir, max);
    walk('icons/armor', 152);
    walk('icons/weapons', 152);
    const quest = publicAssetSize('ui/quest-hub.webp');
    expect(Math.max(quest.w, quest.h)).toBeLessThanOrEqual(256);
    for (const name of ['anvil', 'bag', 'chest', 'hero', 'settings', 'swords', 'shop', 'plus']) {
      const icon = publicAssetSize(`ui/${name}.webp`);
      expect(Math.max(icon.w, icon.h), name).toBeLessThanOrEqual(112);
    }
    const ring = publicAssetSize('ui/medallion.webp');
    expect(Math.max(ring.w, ring.h)).toBeLessThanOrEqual(192);
    const ribbon = publicAssetSize('ui/ribbon.webp');
    expect(Math.max(ribbon.w, ribbon.h)).toBeLessThanOrEqual(256);
    const token = publicAssetSize('ui/clan-token.webp');
    expect(Math.max(token.w, token.h)).toBeLessThanOrEqual(96);
    expect(tooBig, tooBig.join('\n')).toEqual([]);
  });
});
