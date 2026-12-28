# Neon Tower Attack

A reverse tower-defence game in a Tron/neon style. Send units down a lane of towers and destroy the castle.

## Performance
The battlefield draws its fixed parts (grid, roads, tower ranges) once per level into a screen-sized image, and units and towers are pre-rendered glowing sprites, so a frame copies images instead of redrawing canvas shadows. If the average frame takes longer than 30 ms the game drops glow and high-resolution drawing; above 40 ms it also drops trails, the scanline and healing circles. In headless Chrome with software rendering, level 97 with 80 units went from 17 fps to 41 fps.

## World maps
Each of the ten worlds has its own scenery behind the level road (docks, circuit gardens, canyon, reef, foundry, desert, peaks, bazaar, rail, citadel) and its own road colour. Only the world you are in is shown. The next world stays hidden in fog, labelled "WORLD N · ???", until you beat the boss of the current one.

## Forked roads
Twenty-four normal levels from 13 on (13, 16, 19, 22, 28, 31, ...) have two roads to the castle, each with about half the towers and a different main tower type. Pick Road A, Road B or Both in the ready screen (key `L`); each unit takes the lane chosen when it spawns. The solver tries all on A, all on B, alternating, and a plan where each unit takes the road whose towers it resists. The hint shows the recommended road plan.

## Play
Open `index.html` in a browser (no build step, no dependencies). To test install/offline support run `python3 -m http.server` and visit `http://localhost:8000`.

## Phones and Android
- Built portrait-first for phones; Settings (gear icon) switches to landscape and toggles full screen. The view follows the device until you choose one.
- Installable PWA with offline support. See `ANDROID.md` for packaging it for Google Play.

## How it works
- Every level gives you a fixed number of coins. Nothing generates over time, so plan how to spend them. Tap a unit button to send one unit, or hold it to keep sending (about 10 per second, keys `1`-`4` on a keyboard).
- Towers shoot one unit at a time, so send groups. Slow units should go first so everyone arrives together.
- If every unit is lost and you have no coins left, the level is lost.
- Units unlock when you reach the level where they pay off: Sprinter (1), Phantom (6), Medic (12), Bulwark (18). Their upgrades open in the Skills tab at the same moment.
- Unit counters: Sprinter resists Cannon (weak to Pulse), Phantom resists Pulse (weak to Laser), Bulwark resists Laser (weak to Cannon), Medic heals nearby units.
- Quick buttons for sound (key `M`) and full screen sit on the title screen, the menu header and the top left of the battlefield. Your mute choice is remembered, and the full screen button is hidden where the browser cannot do it (iPhone).
- Speed buttons: beating level 20 unlocks 2x speed and beating level 40 unlocks 4x. A button in the top right corner of the battlefield cycles 1x, 2x, 4x (key `F`), and your choice is remembered. Sped-up fights play out exactly like normal ones.
- Time limits: 90s normal, 100s mini boss (levels 5, 15, 25...), 150s boss (levels 10, 20, 30...).
- Levels sit on a winding road map: tap the glowing node. Each level unlocks after beating the previous one. Wins (and, in smaller amounts, losses) pay shards for the Skills tab.
- Skills tab: tap a node, then Upgrade. Every unit has hull, power, plating and two special upgrades (Sprinter: Sprint, Twin Spawn; Phantom: Evasion, Swift; Bulwark: Ablative Armor, Charge; Medic: Nano Repair for faster healing, Triage to focus it on the most hurt unit, Barrier to shield units that reach it, and Heal Field for range). Economy adds starting coins (War Chest, Pocket Change), free or refunded units (Free Deploy, Salvage) and more shards (Shard Magnet). Tactics has Overdrive and the Phase Shift ability (`Space`).
- Music is generated live with Web Audio from original patterns: calm and slow in menus, fast during levels (faster still on boss levels).

## Difficulty and the hidden coin budget
Upgrades are required to get far. Each level's starting coins are the fewest coins that beat it for a player on the expected upgrade path, scaled by a margin that tightens as you climb: 103% on level 1, 0.5% less each level, 88% from level 31 on. Coins missing from the middle levels onward have to come from the skill tree (War Chest is the quick fix, and plating, speed and the unit specials add to it) or from better play than the baseline. Skill tree coins come on top. The expected path assumes every shard earned so far was spent evenly on hull and power for the units unlocked at that level. A player with no upgrades runs out of coins from the middle levels on (the tests check this). The ready screen never shows the budget. It shows the best split of coins between units on levels 1 to 9, only a ranking of the best units on levels 10 to 29, and from level 30 on only a "Show hint" button. The recommended unit buttons are marked while a hint is visible. After 3, 5 and 7 losses on the same level you get +10%, +20% and +30% extra coins on it, and the briefing tells you so.

Failed levels still pay shards: 15% to 40% of the first-clear reward, more the closer the castle was to falling. A replay win pays half the first-clear reward, a first win pays all of it.

`js/required.js` is generated by `test/solve.js`. If you change units, towers, level scaling or the constants `BUDGET_MARGIN` and `PROFILE_SHARE` at the top of `js/engine.js`, rebuild it:

```
node test/solve.js part 1 100 > levels.txt      # slow; run level ranges in parallel and join the files
node test/solve.js write < levels.txt
```

## Skill costs follow benefit
Each skill has a benefit score `b` in `js/engine.js`: the percent it raises your strength per level. `node test/benefit.js` measures it with the solver for the unit skills (hull about 8.5%, power about 5%, plating, speed and the specials 2% to 3%). Medic upgrades are measured with a small share of Medics in the army, since a larger share already keeps every unit alive and hides what the upgrades do. Chance based skills are estimated. The first level of every skill costs `b x 0.5` shards. Each later level costs more than the one before: 3.4x the first level at level 10, 8x at level 20 and 15x at level 29. A fresh skill is therefore a better buy than the tenth level of one you already have, which pushes you to spread shards across the whole tree. The skill card shows the cost of the next few levels. Hull, power and healing are compounding (+12% per level), so the expected player grows at the same pace as the towers.

## More to do and more to learn
- **Active abilities** (Skills tab, Tactics): Phase Shift (Space), EMP Burst (E, every tower goes offline), Rally (R, units run 50% faster and shake off slows) and Aegis (T, a shield for every unit). Each has a cooldown button on the battlefield. They are extras on top of the coin budget, so using them well is how you get ahead of the baseline.
- **Boss rules.** Every tenth level has one: Shield Phase (the castle is invulnerable for 4 of every 14 seconds, and a countdown shows when it drops), Overcharge (towers shoot 50% faster below half health) or Self-repair. Mini bosses repair themselves a little. The coin table assumes a player who waits for the right moment to send the wave.
- **New towers.** Cryo (from level 8) slows your lead units, Mines (from level 15) sit on the road and go off under the first units to reach them. Bulwarks ignore Cryo slows and take half damage from Mines.
- **Ten worlds** of ten levels, each with its own colours, name and music key.
- **After a loss** you get a short report of what destroyed your units, with advice that matches the units you have unlocked. Wins show stars: 2 stars for winning with 85% of your coins or less, 3 for 65% or less. New stars pay bonus shards.
- **Respec** all skills from the Skills tab for 90% of the shards you spent.
- **Daily challenge** (from level 4): one level and one twist per day, with +15% coins and a shard bonus once a day. **Endless Siege** (after level 100): waves of ever tougher castles with a best score. **Overclock** (after level 100): restart with permanently stronger units. The **Style** tab sells unit colours, trails and road colours for shards.
- **Feel:** vibration (setting), a castle that blows apart, damage numbers, separate music and effects volume, a different sound for each unit, and a guided first level.

## Campaign length and unit grants
The campaign is 100 levels (`MAX_LEVEL`). Beating level 100 ends it with a "campaign complete" screen, and every level can still be replayed for shards. The coin table, the unit upgrade caps and the tower growth are all built for 100 levels, and the solver cannot beat much beyond level 130 even with unlimited coins.

When a unit unlocks (Phantom 6, Medic 12, Bulwark 18) you get a one-time training grant of shards worth 75% of the average Hull level of your other units, so it can catch up. The expected-player model that sets the coin budgets includes the same grant. Saves that were already past an unlock level receive the grant the next time the game loads.

## Privacy, accessibility and safety
`privacy.html` is the privacy policy (nothing is collected; progress stays on the device) and is linked from Settings. The page ships a Content Security Policy that allows only its own files. Buttons have labels, the battlefield has a text description, results and toasts are announced to screen readers, text is at least 11 px, and animations are turned off for players who ask their device for reduced motion. The `window.__game` debug hook only exists on `file:`, `localhost` or with `?debug` in the address.

## Development
- `js/engine.js` game rules, `js/required.js` generated coin requirements (no DOM), `js/audio.js` music/sfx, `js/main.js` UI and rendering.
- GitHub Actions (`.github/workflows/test.yml`) runs the syntax check, `node test/sim.js` and a check that every file the page and service worker use exists, on every push and pull request.
- `node test/sim.js` checks time limits, the boss schedule, the coin budget rules, unit unlocks and that the stored requirements match the solver (about 15 seconds).
- `node test/solve.js analyze FROM TO` shows how many coins each level needs with all units and without each one, which is how the unit unlock levels were chosen.

## License
Copyright (c) 2026 fleiggy01-ctrl. All rights reserved. See `LICENSE`. The source is visible for reference, but it may not be copied, modified or redistributed without written permission.
