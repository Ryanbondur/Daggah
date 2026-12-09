import { describe, expect, it } from 'vitest';
import type { SeasonArchive } from '../game/seasonCeremony';
import { hallOfFameHtml, seasonCeremonyBodyHtml } from './seasonCeremonyModal';

function archive(partial: Partial<SeasonArchive> = {}): SeasonArchive {
  return {
    seasonId: 1,
    endedAt: 1,
    top3: [
      {
        rank: 1,
        name: 'Ashen Pact',
        code: 'ASHEN1',
        wins: 40,
        losses: 2,
        tokens: 80,
        members: 25,
        score: 4000,
        isPlayer: false,
        isAi: true,
      },
      {
        rank: 2,
        name: 'Persist',
        code: 'PERS01',
        wins: 12,
        losses: 1,
        tokens: 40,
        members: 8,
        score: 1200,
        isPlayer: true,
        isAi: false,
      },
    ],
    personal: {
      level: 14,
      heroClass: 'Warrior',
      loginDays: 5,
      stagesCleared: 25,
      clanWins: 10,
      clanLosses: 1,
      dungeonClears: 20,
      marksEarned: 500,
      marksTotal: 500,
      titlesEarned: ['Recruit', 'Warlord'],
    },
    clan: {
      name: 'Persist',
      code: 'PERS01',
      rank: 2,
      wins: 12,
      losses: 1,
      tokens: 40,
      members: 8,
      score: 1200,
      crest: true,
    },
    ...partial,
  };
}

describe('season ceremony copy', () => {
  it('uses short labels and marks living AI dens', () => {
    const entry = archive();
    const html = seasonCeremonyBodyHtml(entry, [entry]);
    expect(html).toContain('>You<');
    expect(html).toContain('>Clan<');
    expect(html).toContain('Hall of fame');
    expect(html).toContain('Season 1');
    expect(html).toContain('Recruit · Warlord');
    expect(html).toContain('Clanforged');
    expect(html).toContain('ai-pill');
    expect(html).toContain('Ashen Pact');
    expect(html).not.toMatch(/<em|<i\b|how to|tap /i);
    expect(hallOfFameHtml([])).toBe('');
  });
});
