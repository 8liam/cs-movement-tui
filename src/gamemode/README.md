# HNS chasemod rules

Pure TypeScript rules for HNS chasemod. Ts run, CTs chase and knife them. The module has no DOM, no three.js, no timers and no randomness, so the browser client and a Node server can run the same code and get the same result.

Rules research: `research-hns-rules.md` (Roblox ground truth from `sourceshot` plus community plugins). Citations below use its short names: Roblox, ceLoFaN, ipsvn, CS 1.6 (ReGameDLL).

## API

```ts
import { createGamemodeState, addPlayer, removePlayer, step, playerView } from './gamemode';

let state = addPlayer(addPlayer(createGamemodeState(), 'a'), 'b');
const { state: next, events } = step(state, 1 / 64, inputs, { trace });
const hud = playerView(next, 'a');
```

- `step(state, dt, inputs, world)` is pure. State is plain JSON, so it can be cloned and sent over the wire. Use a fixed `dt` that is exact in binary (1/64) so client and server stay bit-identical. Trig in the throw direction uses `Math.sin`/`cos`, which can differ in the last bit across JS engines; a server that must match Firefox clients should send grenade state rather than trust each side to simulate it.
- `world.trace(from, to)` is a point trace returning `{ fraction, normal }`. It drives flash line of sight and grenade bounces. It is passed per call and never stored.
- Inputs carry each player's pose (`origin` at the feet, `eye`, unit `forward`, `velocity`, all Source units, y-up) plus optional `throw` and `knife`. Knife hit detection belongs to the caller, which passes `targetId`. The module checks the rest: team, phase, freeze, cooldown, range.
- Players are kept sorted by id and processed in that order. Inside one step: clock, phase timers, poses, knife then throw per player, grenade flight and detonation, win check. A CT frozen by a decoy that pops this step can still swing this step, because actions resolve before detonations.
- `playerView(state, id)` is the HUD read model: phase, phase time left, CT freeze `timeLeft` and `progress` (1 at round start, 0 when free, for the fading glow), `blackout`, decoy `frozenUntil`, `canMove`, flash intensity and time left, inventory, scores, T win streak, last result.

## Rules

1. Phases: `waiting` (fewer than 2 players), `freeze` (10 s), `active` (90 s), `roundEnd` (5 s), then the next round.
2. Round start applies any pending swap, rebalances to within 1, respawns everyone at 100 HP, gives Ts 2 flashbangs and 1 decoy, and clears grenades.
3. Freeze: CTs cannot move or knife. Ts move freely and cannot throw.
4. Active: CTs knife. Ts throw. Ts never deal damage.
5. All Ts dead (or gone): CT win. Timer expires with a T alive: T win. Every CT gone: T win at once. Leaving counts as dying.
6. CT win: everyone swaps side. 5 T wins in a row: everyone swaps. Round-win scores swap with the players. A CT win resets the T streak.
7. Players who join mid-round spectate until the next round.
8. Flashbang: blinds CTs only. Needs line of sight from the pop to the eye. Facing picks the full or back-turned curve, and strength falls off linearly to 0 at the radius. A second flash extends the current one.
9. Decoy: freezes CTs only, measured from the grenade to the CT hull centre (origin + 36u), inclusive at the radius, no line of sight. A second hit resets the timer.
10. The thrower is skipped by an explicit owner check as well as the team check.
11. Knife: CT only, victim must be a live T in range, 55 damage. A valid swing charges its cooldown, hit or miss. A swing rejected for team, phase, freeze or death costs no cooldown.

## Constants

All in `gamemode.config.ts`.

| Constant | Value | Source |
|---|---|---|
| `minPlayers` | 2 | Roblox `GameConfig.luau:57` |
| `ctFreezeTime` | 10 s | user; ceLoFaN, Exolent, Franc1sco |
| `roundTime` | 90 s | user; Roblox `GameConfig.luau:14` |
| `roundEndTime` | 5 s | Roblox `GameConfig.luau:16` |
| `tWinStreakSwap` | 5 | user; ceLoFaN, ipsvn |
| `swapOnCtWin` | true | user; every plugin |
| `maxTeamDiff` | 1 | Roblox `TeamBalancer.luau:83-94` |
| `maxHp` | 100 | Roblox `GameConfig.luau:19` |
| loadout T | 2 flash, 1 decoy | user; Roblox `GameConfig.luau:33-34` |
| knife `damage` | 55 | user; Roblox `GameConfig.luau:20` |
| knife `cooldown` | 0.4 s / 1.0 s | user; Roblox `GameConfig.luau:23-24` |
| knife `maxRange` | 144u origin to origin | Roblox 6 + 4 studs, `HealthManager.luau:40,109` |
| knife `hitImmunity` | 3.5 s | user |
| throw `speed` | 750 u/s + player velocity | CS 1.6 `wpn_flashbang.cpp:183-196` |
| throw `pitchBiasDeg` | 10 | CS 1.6, Roblox `GameConfig.luau:43` |
| `gravity` | 800 u/s^2 | user; Roblox `GameConfig.luau:47` (unverified against CS) |
| `restitution` | 0.45 | user; Roblox `GameConfig.luau:48` (unverified) |
| `restSpeed` | 57.6 u/s on a floor with normal.y > 0.7 | Roblox `GameConfig.luau:49`, `GrenadeServer.luau:108` |
| flash `fuse` | 1.5 s from throw | CS 1.6 `wpn_flashbang.cpp:199` |
| flash `radius` | 1500u, linear falloff | CS 1.6 `combat.cpp:56,67` |
| flash facing | intensity 1, hold 2.5 s, fade 3 s (at point blank) | Roblox hold, report section 3 fade |
| flash away | intensity 0.5, hold 0.8 s, fade 1.75 s | Roblox hold and intensity; fade from the CS 1.6 away/facing ratio |
| decoy `fuseAfterRest` | 1.5 s | Roblox `GameConfig.luau:41` |
| decoy `radius` | 175u | user; ceLoFaN |
| decoy `freezeTime` | 3 s, resets | user; ceLoFaN, Roblox |

## Decisions to review

- Ts cannot throw during the CT freeze (`THROW_CONFIG.allowDuringFreeze = false`), nor during round end. This follows ceLoFaN and the report, and stops Ts stacking a decoy on the CT spawn to extend the freeze. Roblox allowed it.
- Knife is 55 flat. A T who survives a stab is immune to the knife for 3.5 s (user rule; ipsvn uses 2 s). The swing still charges the CT's cooldown.
- Decoy has no line-of-sight check, per the user's rule. The report recommended a trace (its conflict 5). Flip `DECOY_CONFIG.requireLos` to change it.
- Flash fuse is 1.5 s, the only verified value (CS 1.6) and inside the user's 1.5-1.6 s range. Roblox used 1.6 s.
- `blackout` in the read model is a report addition (3 of 4 plugins black out CT screens during freeze). The user asked for a glow; the UI can ignore the flag.
- No 3 s pre-round phase. The report suggested one, but the 10 s freeze already gives Ts their head start, so a round goes straight from round end into freeze.
- `DECOY_CONFIG.maxLifetime` (6 s) is invented: a decoy that never comes to rest still detonates.
- The away-facing flash fade (1.75 s) is derived, not sourced. Roblox has no separate fade and CS 1.6's 7 s is too long for a chase.
- Fall damage is not part of this module. It already lives in `src/gameplay/fallDamage.ts`; the report's "Ts take no fall damage during freeze" is left to the caller.
- File names are camelCase to match the repo (`fallDamage.ts`) and the task brief, not the kebab-case of the global code standard.
