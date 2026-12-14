import { describe, expect, it } from 'vitest';
import {
  DAILY_QUEST_COUNT,
  DAILY_REROLL_CRYSTAL_COST,
  QUESTS,
  dailyQuestForDay,
  dailyQuestsForDay,
} from '../data/quests';
import { SEASON_MILESTONES } from '../data/season';
import { TUTORIAL_STEPS, tutorialActive } from '../data/tutorial';
import { APP_CONTENT_VERSION, shouldShowWhatsNew, WHATS_NEW } from '../data/whatsNew';
import { escapeHtml } from '../ui/escape';
import { sanitizeClanCode, sanitizeClanName, CLAN_CREATE_COST } from './clan';
import { Game } from './game';
import { mulberry32 } from './rng';
import { defaultSave, loadSaveFromRaw, type Storage } from './state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe('XSS sanitization', () => {
  it('strips tags and control chars from clan name / code on create/join', async () => {
    expect(sanitizeClanName('<script>xss</script>Wolves')).toBe('xssWolves');
    expect(sanitizeClanCode('ab<script>12')).toBe('ABSCRIPT');
    expect(escapeHtml(`Nightscar "Wolves" & Co`)).toContain('&quot;');
    const game = new Game(memoryStorage(), mulberry32(1));
    game.pickClass('Warrior');
    game.save.crystals = CLAN_CREATE_COST;
    expect(await game.createClan('<b>Hack</b>')).toBeNull();
    expect(game.clan?.name).toBe('Hack');
    expect(game.clan?.name.includes('<')).toBe(false);
  });
});

describe('tutorial', () => {
  it('advances through first-run steps and can be skipped immediately', () => {
    const game = new Game(memoryStorage(), mulberry32(2));
    game.pickClass('Warrior');
    expect(game.tutorialIsActive).toBe(true);
    expect(game.canSkipTutorial()).toBe(true);
    expect(game.tutorialStep?.id).toBe('camp');
    game.advanceTutorial('camp');
    expect(game.tutorialStep?.id).toBe('battle');
    game.startBattle();
    expect(game.tutorialStep?.id).toBe('skills');
    game.advanceTutorial('skills');
    expect(game.tutorialStep?.id).toBe('gear');
    game.advanceTutorial('gear');
    game.advanceTutorial('adventure');
    expect(game.tutorialStep?.id).toBe('clan');
    game.advanceTutorial('wrong');
    expect(game.tutorialStep?.id).toBe('clan');
    game.advanceTutorial('clan');
    expect(game.tutorialIsActive).toBe(false);
    expect(game.save.tutorial.everCompleted).toBe(true);
    expect(game.canSkipTutorial()).toBe(false);
    expect(TUTORIAL_STEPS.map((s) => s.id)).toEqual([
      'camp',
      'battle',
      'skills',
      'gear',
      'adventure',
      'clan',
    ]);
    expect(TUTORIAL_STEPS).toHaveLength(6);
  });

  it('skip on the first run sticks across character reset', () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Warrior');
    expect(game.save.tutorial.everCompleted).toBe(false);
    game.skipTutorial();
    expect(game.tutorialIsActive).toBe(false);
    expect(game.save.tutorial.skipped).toBe(true);
    expect(game.save.tutorial.everCompleted).toBe(true);
    game.resetCharacterLocal();
    expect(game.save.tutorial.everCompleted).toBe(true);
    expect(game.tutorialIsActive).toBe(false);
  });

  it('still allows skip when a finished player replays from step 0', () => {
    const game = new Game(memoryStorage(), mulberry32(9));
    game.pickClass('Warrior');
    game.save.tutorial.everCompleted = true;
    game.save.tutorial.step = 0;
    game.save.tutorial.skipped = false;
    expect(tutorialActive(game.save.tutorial)).toBe(true);
    game.skipTutorial();
    expect(game.tutorialIsActive).toBe(false);
  });

  it('resumes the saved step after reload', () => {
    const store = memoryStorage();
    const game = new Game(store, mulberry32(11));
    game.pickClass('Rogue');
    game.advanceTutorial('camp');
    game.advanceTutorial('battle');
    const again = new Game(store, mulberry32(12));
    expect(again.save.classPicked).toBe(true);
    expect(again.tutorialStep?.id).toBe('skills');
    expect(again.tutorialIsActive).toBe(true);
  });

  it('counts a stage pick as adventure and an equip as gear', () => {
    const game = new Game(memoryStorage(), mulberry32(13));
    game.pickClass('Mage');
    const gearAt = TUTORIAL_STEPS.findIndex((s) => s.id === 'gear');
    game.save.tutorial.step = gearAt;
    const weapon = game.save.gear.weapon;
    expect(weapon).toBeTruthy();
    delete game.save.gear.weapon;
    game.save.bag.push(weapon!);
    expect(game.equip(weapon!, true)).toBe(true);
    expect(game.tutorialStep?.id).toBe('adventure');
    expect(game.selectStage(0)).toBe(true);
    expect(game.tutorialStep?.id).toBe('clan');
  });

  it('completes clan step when founding a clan', async () => {
    const game = new Game(memoryStorage(), mulberry32(7));
    game.pickClass('Warrior');
    game.save.tutorial.step = TUTORIAL_STEPS.findIndex((s) => s.id === 'clan');
    game.save.crystals = CLAN_CREATE_COST;
    expect(game.tutorialStep?.id).toBe('clan');
    expect(await game.createClan('Wolves')).toBeNull();
    expect(game.tutorialIsActive).toBe(false);
    expect(game.save.tutorial.everCompleted).toBe(true);
  });
});

describe('whats-new', () => {
  it('shows once then suppresses until the content version bumps', () => {
    expect(WHATS_NEW.bullets.length).toBeGreaterThanOrEqual(3);
    expect(shouldShowWhatsNew('')).toBe(true);
    expect(shouldShowWhatsNew(APP_CONTENT_VERSION)).toBe(false);
    expect(shouldShowWhatsNew('older')).toBe(true);

    const game = new Game(memoryStorage(), mulberry32(8));
    game.pickClass('Ranger');
    // Fresh save seeds current version; new players skip notes.
    expect(game.shouldShowWhatsNew()).toBe(false);
    game.save.lastSeenContentVersion = '';
    // Tutorial still active blocks notes.
    expect(game.tutorialIsActive).toBe(true);
    expect(game.shouldShowWhatsNew()).toBe(false);
    game.save.tutorial.everCompleted = true;
    game.save.tutorial.step = TUTORIAL_STEPS.length;
    expect(game.shouldShowWhatsNew()).toBe(true);
    game.dismissWhatsNew();
    expect(game.save.lastSeenContentVersion).toBe(APP_CONTENT_VERSION);
    expect(game.shouldShowWhatsNew()).toBe(false);
  });

  it('migrates legacy saves without lastSeen so notes appear once', () => {
    const legacy = { ...defaultSave() } as Record<string, unknown>;
    delete legacy.lastSeenContentVersion;
    const loaded = loadSaveFromRaw(JSON.stringify(legacy));
    expect(loaded).not.toBeNull();
    expect(loaded!.lastSeenContentVersion).toBe('');
    expect(shouldShowWhatsNew(loaded!.lastSeenContentVersion)).toBe(true);
  });
});

describe('mid-act + daily quests', () => {
  it('extends campaign quests through Acts 5–8', () => {
    expect(QUESTS.some((q) => q.id === 'clear-act-5')).toBe(true);
    expect(QUESTS.some((q) => q.id === 'clear-act-8')).toBe(true);
    expect(QUESTS.filter((q) => q.kind === 'mid').length).toBeGreaterThanOrEqual(4);
  });

  it('grants three distinct dailies and claims them one at a time', () => {
    const game = new Game(memoryStorage(), mulberry32(4));
    game.pickClass('Ranger');
    expect(game.save.daily.questIds).toHaveLength(DAILY_QUEST_COUNT);
    expect(new Set(game.save.daily.questIds).size).toBe(DAILY_QUEST_COUNT);
    const day = dailyQuestsForDay(0).map((q) => q.id);
    const next = dailyQuestsForDay(1).map((q) => q.id);
    expect(day).toHaveLength(DAILY_QUEST_COUNT);
    expect(next[0]).toBe(day[1]);
    expect(dailyQuestForDay(0).id).toBe(day[0]);

    game.save.daily.questIds = ['daily-stage-3', 'daily-dungeon-1', 'daily-salvage-8'];
    game.save.daily.stages = 3;
    game.save.daily.dungeons = 0;
    game.save.daily.salvage = 0;
    game.save.daily.claimedIds = [];
    expect(game.dailyReady()).toBe(true);
    expect(game.dailySlots().filter((s) => s.ready)).toHaveLength(1);
    const before = game.save.crystals;
    expect(game.claimDaily('daily-stage-3')).toBe(true);
    expect(game.save.crystals).toBeGreaterThan(before);
    expect(game.save.daily.claimedIds).toEqual(['daily-stage-3']);
    expect(game.claimDaily('daily-dungeon-1')).toBe(false);
    expect(game.dailyReady()).toBe(false);
    game.save.daily.dungeons = 1;
    game.save.daily.salvage = 8;
    expect(game.claimDaily('daily-dungeon-1')).toBe(true);
    expect(game.claimDaily('daily-salvage-8')).toBe(true);
    expect(game.save.daily.claimedIds).toHaveLength(3);
    expect(game.dailyReady()).toBe(false);
  });

  it('rerolls one daily for crystals without duplicating the board', () => {
    const game = new Game(memoryStorage(), mulberry32(4));
    game.pickClass('Ranger');
    game.save.crystals = 200;
    game.save.daily.questIds = ['daily-stage-3', 'daily-dungeon-1', 'daily-salvage-8'];
    game.save.daily.claimedIds = [];
    game.save.daily.rerolls = 0;
    const before = [...game.save.daily.questIds];
    expect(game.rerollDaily(0)).toBeNull();
    expect(game.save.daily.questIds[0]).not.toBe(before[0]);
    expect(game.save.daily.questIds[1]).toBe(before[1]);
    expect(game.save.daily.questIds[2]).toBe(before[2]);
    expect(new Set(game.save.daily.questIds).size).toBe(DAILY_QUEST_COUNT);
    expect(game.save.daily.rerolls).toBe(1);
    expect(game.save.crystals).toBe(200 - DAILY_REROLL_CRYSTAL_COST);
    expect(game.rerollDaily(1)).toBeNull();
    expect(game.save.daily.rerolls).toBe(2);
    expect(new Set(game.save.daily.questIds).size).toBe(DAILY_QUEST_COUNT);
    expect(game.rerollDaily(2)).toMatch(/limit/i);
    game.save.daily.claimedIds = [game.save.daily.questIds[0]!];
    game.save.daily.rerolls = 0;
    game.save.crystals = 200;
    expect(game.rerollDaily(0)).toMatch(/claimed/i);
    expect(game.save.crystals).toBe(200);
  });

  it('migrates a legacy single daily into three and keeps that claim', () => {
    const legacy = defaultSave() as unknown as Record<string, unknown>;
    const daily = {
      dayKey: '2026-01-02',
      questId: 'daily-clan-1',
      stages: 1,
      dungeons: 0,
      salvage: 0,
      clan: 0,
      fullLoadout: 0,
      claimed: true,
      rerolls: 1,
    };
    legacy.daily = daily;
    const loaded = loadSaveFromRaw(JSON.stringify(legacy));
    expect(loaded).not.toBeNull();
    expect(loaded!.daily.questIds).toHaveLength(DAILY_QUEST_COUNT);
    expect(loaded!.daily.questIds[0]).toBe('daily-clan-1');
    expect(new Set(loaded!.daily.questIds).size).toBe(DAILY_QUEST_COUNT);
    expect(loaded!.daily.claimedIds).toEqual(['daily-clan-1']);
    expect(loaded!.daily.stages).toBe(1);
    expect(loaded!.daily.rerolls).toBe(1);
  });

  it('rolls a fresh trio when the calendar day changes', () => {
    const game = new Game(memoryStorage(), mulberry32(4));
    game.pickClass('Warrior');
    game.save.daily.dayKey = '1999-01-01';
    game.save.daily.claimedIds = ['daily-stage-3'];
    game.save.daily.rerolls = 2;
    game.refreshDaily(Date.parse('2026-06-02T15:00:00Z'));
    expect(game.save.daily.dayKey).toBe('2026-06-02');
    expect(game.save.daily.questIds).toHaveLength(DAILY_QUEST_COUNT);
    expect(new Set(game.save.daily.questIds).size).toBe(DAILY_QUEST_COUNT);
    expect(game.save.daily.claimedIds).toEqual([]);
    expect(game.save.daily.rerolls).toBe(0);
  });
});

describe('season milestones', () => {
  it('claims clear-act / wins milestones when progress met', () => {
    const game = new Game(memoryStorage(), mulberry32(5));
    game.pickClass('Mage');
    expect(SEASON_MILESTONES.length).toBeGreaterThanOrEqual(5);
    game.save.stagesCleared = 25;
    game.save.clanWins = 10;
    game.save.seasonLoginDays = ['a', 'b', 'c', 'd', 'e'];
    expect(game.claimSeasonMilestone('clear-act-5')).toBeNull();
    expect(game.save.seasonClaimed).toContain('clear-act-5');
    expect(game.claimSeasonMilestone('wins-10')).toBeNull();
    expect(game.seasonRemainingMs).toBeGreaterThan(0);
    expect(game.seasonDay).toBeGreaterThanOrEqual(1);
  });
});

describe('pvp replay strip data', () => {
  it('records structured skill and kill events', () => {
    const game = new Game(memoryStorage(), mulberry32(6));
    game.pickClass('Warrior');
    game.save.level = 12;
    game.save.stagesCleared = 15;
    let saw: { t: string; skillName?: string; target?: string }[] = [];
    game.on((e) => {
      if (e.t === 'pvp') saw = e.result.log;
    });
    expect(game.queuePractice4v4()).toBeNull();
    game.finishPvpPlayback({ force: true });
    const castOrKill = saw.filter((e) => e.t === 'skill' || e.t === 'kill');
    expect(castOrKill.length).toBeGreaterThan(0);
    expect(castOrKill.some((e) => e.t === 'skill' && !!e.skillName)).toBe(true);
    expect(castOrKill.some((e) => e.t === 'kill' && !!e.target)).toBe(true);
  });
});
