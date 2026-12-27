# Neon Tower Attack

A reverse tower-defence game in a Tron/neon style. Send units down a lane of towers and destroy the castle.

## Play
Open `index.html` in a browser (no build step, no dependencies). To test install/offline support run `python3 -m http.server` and visit `http://localhost:8000`.

## Phones and Android
- Built portrait-first for phones; Settings (gear icon) switches to landscape and toggles full screen. The view follows the device until you choose one.
- Installable PWA with offline support. See `ANDROID.md` for packaging it for Google Play.

## How it works
- Every level gives you a fixed number of coins. Nothing generates over time, so plan how to spend them. Tap a unit button to send one unit, or hold it to keep sending (about 10 per second, keys `1`-`4` on a keyboard).
- Towers shoot one unit at a time, so send groups. Slow units should go first so everyone arrives together.
- If every unit is lost and you have no coins left, the level is lost.
- Units unlock when you reach the level where they pay off: Sprinter (1), Phantom (6), Bulwark (9), Medic (17). Their upgrades open in the Skills tab at the same moment.
- Unit counters: Sprinter resists Cannon (weak to Pulse), Phantom resists Pulse (weak to Laser), Bulwark resists Laser (weak to Cannon), Medic heals nearby units.
- Time limits: 90s normal, 100s mini boss (levels 5, 15, 25...), 150s boss (levels 10, 20, 30...).
- Levels sit on a winding road map: tap the glowing node. Each level unlocks after beating the previous one. Wins (and, in smaller amounts, losses) pay shards for the Skills tab.
- Skills tab: tap a node, then Upgrade. War Chest, Pocket Change and Free Deploy add coins on top of the starting budget. Unit hull, power and plating, Overdrive and the Phase Shift ability (`Space`) make units stronger.
- Music is generated live with Web Audio from original patterns: calm and slow in menus, fast during levels (faster still on boss levels).

## Coin budget (not shown in the game)
`js/required.js` holds, for each level, the fewest coins that beat it with un-upgraded units sent as one wave (found by `test/solve.js`). The starting coins are that number plus 5%. Skill tree coins come on top. If you change units, towers or level scaling, rebuild it:

```
node test/solve.js part 1 100 > levels.txt      # slow; or run ranges in parallel
node test/solve.js write < levels.txt
```

## Development
- `js/engine.js` game rules, `js/required.js` generated coin requirements (no DOM), `js/audio.js` music/sfx, `js/main.js` UI and rendering.
- `node test/sim.js` checks time limits, the boss schedule, the coin budget rules, unit unlocks and that the stored requirements match the solver (about 15 seconds).
- `node test/solve.js analyze FROM TO` shows how many coins each level needs with all units and without each one, which is how the unit unlock levels were chosen.
