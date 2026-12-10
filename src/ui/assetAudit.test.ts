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
