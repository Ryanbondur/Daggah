# Daggah

Dark-fantasy, portrait (9:16) browser auto-combat RPG. Current slice: four classes (Warrior, Mage, Ranger, Rogue), Acts 1–10 through Nightscar Apex, gear sets, skills, dungeons, **clans + 4v4 auto-battle PvP** (cross-device halls when signed in), Clanforged vendor, and a 30-day season timer.

Stack: Vite + TypeScript + Phaser 3. Phaser renders the stage (camp and battle); DOM/CSS renders the HUD, panes and modals.

## Play (Safari / iPhone)

Live app: **https://daggah.apps.grok.bot** (Vite `base` defaults to `/`).

GitHub Pages (optional): **https://ryanbondur.github.io/Daggah/** — workflow builds with `--base /Daggah/`.

## Run

```bash
npm install
npm run dev        # http://localhost:5173 (open in a phone-sized window or devtools mobile view)
npm run build      # typecheck + bundle api/*.js + production build into dist/
npm run bundle:api # rebuild self-contained api/daggah-auth.js + daggah-save.js + daggah-clan-board.js + daggah-clan.js
npm run preview    # serve the production build
npm test           # unit tests + headless balance simulation
npm run art        # re-slice generated art from art-src/ into public/assets/ (needs python3 + Pillow/numpy/scipy)
```

## What is in this slice

- **Class pick**: on a new save (or after Reset / season reset), choose Warrior / Mage / Ranger / Rogue. Class is locked for the season.
- **Camp**: 12-slot gear pane, HP and Energy orbs, level/XP track, speed toggle, onboarding quest strip, bag, hero stats and settings.
- **Battle**: auto-combat west→east through stage nodes. Center **Battle** starts a run; mid-fight it becomes an **AUTO** toggle (green on / red off). Equipped skills sit on the HUD skill bar for manual taps when AUTO is off.
- **Skill**: each class has 3 playstyles × 4 skills (12 total). Equip freely within class out of combat. Ranger's third style is Wildhunt (mark, detonate, killing shot).
- **Adventure**: Acts 1–10 (through Voidgate and Nightscar Depths), 5 stages each. Dungeons through Gate Reliquary and **Nightscar Apex** (endgame, stingy drops).
- **Sets**: Ember Raider through Nightscar Regalia, plus vendor-only **Clanforged** (2pc +8% PvP CP, 4pc +10% token gains).
- **Town**: Clan Hall (create/join, roster, 4v4 queue), Season Board (30-day timer + local reset), Clan Armorer (token shop). Blacksmith / Quartermaster still stubbed.
- **Clans / 4v4**: create (500 crystals) or join by code; **Fill AI roster (25)** pads the hall to 25 AI/human members (player stays human). 4v4 queues the **strongest of each class**. **Queue vs AI** fills with bots immediately; live **Queue 4v4** can **Fight AI now**. Clan fights run at **1x** only, with slower stage playback (~20–45s fight body + longer intro/hold) so rounds feel watchable; adventure speeds are unchanged. Seeded **living AI clans** (~28 full 25-member halls across weak/mid/strong CP bands) get CP-driven season W/L (slow early, ramps + luck) plus off-screen 4v4s, merged with played fights; they compete on the local clan leaderboard. Queue vs AI draws from a soft CP band so sessions see different rival faces. Activity chips mark Sim / AI vs Played. **Live matchmaking** pairs signed-in players within progressive CP bands. Bracket token payouts (Scout/Veteran/Nightscar) with 200/day cap.
- **Clan leaderboard**: Clan tab → Leaderboard reads live season standings from Postgres (`GET /api/daggah-clan-board`) when the API is up; cloud save + match reports publish `season_stats` / `clan_results`. Guests and offline play fall back to local stub rivals (intentional).
- **Save**: stable `daggah.save` localStorage key (migrates legacy `daggah.save.v1`–`v3`). Autosaves on change and every 5s. **Settings → Export / Import save code** for a shareable `DAG1.…` backup (survives origin changes). localStorage is the intentional offline cache — not a leftover stub.
- **Cloud sync**: Postgres-backed `GET/PUT /api/daggah-save`. Prefers **username/password** session (`/api/daggah-auth`), then Cursor identity when verified, otherwise an optional **account code** (`DGAC.…`). Debounced auto-push; pull on boot when linked. localStorage + Export/Import remain when cloud is down.
- **Clan halls**: Postgres-backed `GET/POST /api/daggah-clan` for cross-device create/join/sync (auth required for membership). Invite codes + AI replace (weakest CP) + cap 25. Guests / DB-missing intentionally fall back to same-origin `daggah.clanHalls`.
- **Matchmaking**: Postgres-backed `POST /api/daggah-match` (`enqueue` / `poll` / `cancel` / `report`). Shared sim seed for both clients; season board hooks preserved (DG-120).

Out of scope: realtime shared-HP multiplayer. Cross-device clan halls, season board, and matchmaking already use Postgres when signed in.

## Controls

- Bottom nav: Camp · Skill · Battle · Adventure · Town.
- Center **Battle**: start current stage; mid-fight toggles AUTO. Tap HUD skill icons to cast (clean-cast pulse on Primary).
- Top-right HUD swords: start or retreat. Speed cycles unlocked multipliers (clan 4v4 locked to 1x).
- Settings playtest tools: +500 XP, +1 Level, Clear Acts 1–10, +Keys +Crystals +Tokens, Roll 5 drops, **Fill AI roster**, **Queue vs AI**, Reset character, Reset save.

## Project layout

```
api/         hosted routes: ping.ts (health) + daggah-auth.js / daggah-save.js / daggah-clan-board.js / daggah-clan.js / daggah-match.js (bundled)
api/_lib/    auth/save/clan-board/clan-hall/matchmaking/db source (edit here, then npm run bundle:api)
src/data/    types, XP, skills (all classes), gear/sets/CP, acts 1-10 + enemies, quests
src/game/    combat engine, clan/PvP, Game controller, save, tests
src/stage/   Phaser StageScene
src/ui/      DOM panes, modals (clan/season/vendor/PvP), HUD
scripts/     process-art.py, bundle-api.mjs, migrate.mjs
art-src/     raw generated art → public/assets/
```

## Playtest checklist

1. Fast path: Settings → **Queue vs AI** (opens Practice Hall + bots + match), or Clan → **Queue vs AI**. Live **Queue 4v4** still waits for peers (Fight AI now mid-queue fills with bots).
2. Clan Hall → **Fill AI roster** → **Queue 4v4** or **Queue vs AI** → result modal shows AI badges and token gain.
3. Clan Armorer → buy Clanforged piece → compare/equip; 2/4pc bonuses show in hero sheet.
4. Settings → Reset character → confirm → class pick; clan membership/record and season timer stay.
5. Reload: clan + tokens persist on `daggah.save` (same origin).
6. Settings → Export save code, then Import on a fresh browser to restore progress.
7. Settings → Cloud sync → Create / show code → Copy; on another device Paste code to restore → Sync now.
