# Neon Tower Attack

A reverse tower-defence game in a Tron/neon style. Send units down a lane of towers and destroy the castle.

## Play
Open `index.html` in a browser (no build step, no dependencies), or run `python3 -m http.server` and visit `http://localhost:8000`.

## How it works
- Coins arrive at 1 every 2 seconds (upgradable). Spend them on units with the buttons or keys `1`-`4`.
- Towers shoot one unit at a time, so send groups. Save coins and send a wave.
- Unit counters: Sprinter resists Cannon (weak to Pulse), Bulwark resists Laser (weak to Cannon), Phantom resists Pulse (weak to Laser), Medic heals nearby units.
- Time limits: 90s normal, 100s mini boss (levels 5, 15, 25...), 150s boss (levels 10, 20, 30...). Run out of time and you lose.
- Each level unlocks after beating the previous one. Wins (and, in smaller amounts, losses) pay shards for the Skill Tree.
- Skill tree (between levels): faster coins, starting coins, unit unlocks, health, power, resistances, speed, and an active Phase Shift (`Space`).
- Music is generated live with Web Audio from original patterns: calm and slow in menus, fast during levels (faster still on boss levels).

## Development
- `js/engine.js` game rules (no DOM), `js/audio.js` music/sfx, `js/main.js` UI and rendering.
- `node test/sim.js [maxLevel]` runs checks (time limits, boss schedule, base coin rate) and a bot playthrough to sanity check difficulty scaling.
