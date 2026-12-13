// Terminal look of the offline match: what the renderer's boxes stand in for
// the web game's skinned avatars, grenade meshes and detonation effects.

import type { Team } from '../gamemode';
import type { Rgb } from '../render/render.types';

/** Team colours, from the web HUD (hud.css --hud-t / --hud-ct). Read well on dark and light terminals. */
export const TEAM_COLOR = { t: 0xe8b04c, ct: 0x74b3ff } as const satisfies Record<Team, Rgb>;

/** Bot bodies: a hull box with a smaller head box on top. */
export const BOT_BOX = {
  /** Head cube edge, u. The body box stops under it. */
  headSize: 12,
  /** Head colour: the body colour moved `headLighten` (0..1) toward `headTowards`. */
  headLighten: 0.35,
  headTowards: 0xffffff,
} as const;

/** In-flight grenades. The real 6u prop vanishes at terminal resolution, so draw it larger. */
export const GRENADE_BOX = { size: 10 } as const;

/** Detonation effects as opaque boxes: a short pop for the flash, a growing ring of blocks for the decoy. */
export const MATCH_FX = {
  /** Pop cube grows from `startSize` to `endSize` u over `duration` s. */
  flashPop: { startSize: 12, endSize: 40, duration: 0.35 },
  /** Ring blocks: `blocks` cubes of `blockSize` u, lifted `lift` u, growing to the freeze radius. */
  decoyRing: { blocks: 16, blockSize: 8, lift: 1 },
} as const;
