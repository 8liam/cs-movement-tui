# cs-movement-tui

The HNS movement sandbox, in a terminal. Source-engine movement (bhop, surf,
air strafe, ladders) from [`@unsurf/cs-movement`](https://github.com/unsurf/cs-movement),
a software 3D renderer that draws two pixels per cell with half-blocks, and the
offline chasemod match with bots.

![jukecity](docs/jukecity.png)

## Run

```bash
npm install
npm start
npm start -- --map cs2 --mode t --bots 6    # skip the menu
```

Needs Node 24+ and a truecolor terminal. Use one with the kitty keyboard
protocol (Ghostty, kitty, WezTerm, iTerm2): it reports key releases, so held
keys move smoothly and Shift/Ctrl work alone. Other terminals treat a tap as
held for 500 ms.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Space | Jump (autobhop on by default) |
| Shift | Walk |
| Ctrl or C | Crouch |
| Arrow keys | Look (cl_yawspeed 210, cl_pitchspeed 225) |
| Mouse | Look. On macOS the cursor is locked to the window centre while playing; Esc frees it |
| Left / right click, or E / Q | Primary / secondary attack, throw |
| 1 2 3 | Knife, flashbang, decoy |
| Wheel | Cycle items |
| F | Inspect |
| R | Respawn (free roam) |
| Esc | Menu and settings |
| Ctrl+C | Quit |

## Maps

- `cs2`: jukecity. Collision from `maps/jukecity-cs2/collision.json`; visuals
  from `terminal-mesh.bin`, baked from `map.glb`, the low-tier textures and the
  lightmap by `npx tsx scripts/bake-cs2-mesh.ts`.
- `legacy`: the original hand-built map, generated in code.

## What matches the web game, and what does not

Same code as the web game: movement physics, collision, tick loop (128 tick,
interpolated), chasemod rules, bots, nav grid, knife and grenade timing, fall
damage, settings.

Different in the terminal:

- Bots are team-coloured boxes, not skinned player models.
- The knife and grenades are 2D pixel art animated from the same clips.
- No audio, trails, graphics quality tiers or viewmodel FOV/offset settings.
- Mouse lock is macOS only: a small Swift helper (`src/input/pointer-lock/`, built with `swiftc` on first run) keeps the cursor at the window centre and reports raw movement. Elsewhere, look follows the pointer cells and stops at the window edge.
- Lighting is per vertex, sampled from the baked lightmap.

## Scripts

```bash
npm test                                         # vitest
npm run typecheck
npx tsx scripts/bench-render.ts                  # renderer ms/frame
npx tsx scripts/snapshot.ts out.png cs2 t        # headless frame to PNG
```
