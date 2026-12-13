// Tuning constants for the first-person viewmodel (three.js-free split of
// the web game's Viewmodel.config.ts; RIG_PIVOT and TEXTURE_FILTER stay
// there): asset paths, bone names,
// input bindings, timings, and the deploy drop. Bob, sway and the rest of
// the procedural motion are tuned in viewmodel-motion.config.ts.
// Per-item hand poses and the keyframed clips (draw, inspect, slash, pin
// pull, throw) live in Viewmodel.poses.json / Viewmodel.clips.json, which the
// Blender build reads too, so the QA renders show exactly what ships.
//
// The knife inspect runs 4.6 s, after CS:GO's karambit inspect: the hand
// stays where it idles and presents with a forearm roll and a slight lift,
// the middle, ring and pinky fingers and the thumb lift clear, the knife
// makes two full turns around the index finger through its ring, the fingers
// close to catch it, then a roll shows the other face before it settles.

import type { ClipId, ClipName, GrenadeKind, ItemKind, Loadout, Team } from './Viewmodel.types';

/** CS:GO's default viewmodel_fov. Independent of the world FOV, as in game. */
export const VIEWMODEL_FOV = 60;

export const MODEL_URLS = {
  arms: '/models/arms.glb',
  armsCtAlbedo: '/models/arms_ct.jpg',
  knife: '/models/karambit.glb',
  flashbang: '/models/flashbang.glb',
  decoy: '/models/decoy.glb',
} as const satisfies Record<ItemKind | 'arms' | 'armsCtAlbedo', string>;

/** Bone and node names baked by scripts/models (see arms.py / props.py). */
export const RIG = {
  socket: 'socket',
  right: '_R',
  left: '_L',
  forearm: 'forearm',
  hand: 'hand',
  thumb: 'thumb',
  pullRingSuffix: '_pull_ring',
  /** The off hand's index takes the pull ring when the pin comes out. */
  ringCatcher: 'index2_L',
} as const;

export const SLOT_ORDER = ['knife', 'flashbang', 'decoy'] as const satisfies readonly ItemKind[];

export const KEY_BINDINGS = {
  slots: { Digit1: 'knife', Digit2: 'flashbang', Digit3: 'decoy' },
  inspect: 'KeyF',
} as const satisfies { slots: Record<string, ItemKind>; inspect: string };

export const MOUSE_BUTTON = { primary: 0, secondary: 2 } as const;

/**
 * Mouse wheel slot cycling. Off by default: the movement library binds the
 * wheel to +jump for wheel bhop, so cycling on scroll would holster and draw
 * on every jump burst. Gameplay can still call Viewmodel.cycle().
 */
export const WHEEL_CYCLES_SLOTS = false;

export const DRAW_CLIP = { knife: 'knifeDraw', flashbang: 'nadeDraw', decoy: 'nadeDraw' } as const satisfies Record<ItemKind, ClipName>;
export const INSPECT_CLIP = { knife: 'knifeInspect', flashbang: 'flashInspect', decoy: 'decoyInspect' } as const satisfies Record<ItemKind, ClipName>;

/**
 * Quick drop before the next item's draw. CS switches at once; three frames
 * at 60 fps keep the drop continuous and still sink the old item out of view
 * before the new item's pose replaces it.
 */
export const HOLSTER_TIME = 0.05;

/**
 * Knife attacks, CS style: holding a button repeats its attack each time the
 * gate opens, and a press up to `buffer` seconds before the gate opens is
 * kept and fires on it instead of being dropped.
 */
export const KNIFE_ATTACK_INPUT = { buffer: 0.12 } as const;

/**
 * Cocked grenade: an idle loop plays on top of the pin pull's end pose, so
 * the held grenade keeps breathing instead of freezing. `phase` is where in
 * the loop the hold starts (seconds), `fadeIn` how long the loop takes to
 * come in fully. Throw timing does not depend on it.
 */
export const COCKED_IDLE = { clip: 'nadeIdleBreath', phase: 0.6, fadeIn: 0.2 } as const satisfies { clip: ClipId; phase: number; fadeIn: number };

/**
 * Slack on the knife's gameplay gates, seconds. Frame times summed in floats
 * land a hair under the gate (24 steps of 1/60 make 0.39999999999999997), and
 * a press on that frame would be dropped.
 */
export const GATE_EPSILON = 1e-6;

export const DEFAULT_LOADOUT: Loadout = {
  knifeAttacks: true,
  grenades: { flashbang: 2, decoy: 1 } satisfies Record<GrenadeKind, number>,
};

export const DEFAULT_TEAM: Team = 't';

/** Draw: rise from below with a pitch and roll that settle out. */
export const DEPLOY = { drop: 0.3, pitch: 0.9, roll: -0.7 } as const;

/**
 * Seconds the draw's rise takes, per item. An item not listed rises over its
 * whole draw clip. Every item rises fast with an ease-out, so it is on screen
 * within about 0.12-0.15 s of the key and the knife's flick plays in view.
 */
export const DEPLOY_RISE: Partial<Record<ItemKind, number>> = { knife: 0.3, flashbang: 0.3, decoy: 0.3 };

export const DEPLOY_EASES = ['smoothstep', 'outCubic'] as const;
export type DeployEase = (typeof DEPLOY_EASES)[number];

/**
 * Shape of the rise. 'smoothstep' starts and ends at rest; 'outCubic' leaves
 * at full speed and settles at rest, so the item shows on the first frames.
 */
export const DEPLOY_EASE = { knife: 'outCubic', flashbang: 'outCubic', decoy: 'outCubic' } as const satisfies Record<ItemKind, DeployEase>;

/**
 * PS2-style shading. Every viewmodel material becomes a diffuse Lambert on
 * its painted albedo (value bands and AO are baked into the map), except the
 * ones named here: they keep a standard material for an environment-mapped
 * chrome glint, which is how the PS2 did shiny metal too.
 */
export const CHROME_MATERIALS = {
  // Rough enough and dim enough that the blade's flat keeps its painted
  // value bands instead of clipping to white under the key light.
  prop_metal: { metalness: 1, roughness: 0.55, envMapIntensity: 0.65 },
} as const satisfies Record<string, { metalness: number; roughness: number; envMapIntensity: number }>;

export type ChromeMaterialName = keyof typeof CHROME_MATERIALS;

/** Viewmodel lights. Physical units: Lambert reflects albedo * intensity / pi, so the ambient carries the shadow side (about 0.75x albedo) and the key adds under half again on top (about 1.1x lit), a soft step that keeps dark shapes from reading as holes. */
export const LIGHTS = {
  key: { color: 0xfff2e0, intensity: 1.1, position: [-0.6, 1.1, 0.7] },
  ambient: { color: 0xc8ccd4, intensity: 2.4 },
} as const;
