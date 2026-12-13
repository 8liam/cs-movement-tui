// Layout, projection, colours and clip gains for the terminal viewmodel:
// the knife and grenades drawn as vector pixel art over the framebuffer.
// Gameplay timing lives in Viewmodel.config.ts and the clip files and is not
// touched here; these values only shape how a sampled clip frame looks in 2D.

import type { Team } from './Viewmodel.types';

/**
 * Projection of the web game's 3D rig into the framebuffer. The rig sat at
 * this depth in front of a camera with VIEWMODEL_FOV, so a metre of rig
 * offset covers height / (2 * depth * tan(fov / 2)) pixels.
 */
export const PROJECTION = {
  /** Depth of the web game's RIG_PIVOT (m). */
  rigDepth: 0.28,
} as const;

/**
 * Where the grip sits and how big a sprite unit is. All shapes are authored
 * in sprite units (1 = `unit` of the framebuffer's limiting dimension), with
 * the grip at the origin, x right and y down.
 */
export const LAYOUT = {
  /** Grip position as a fraction of the framebuffer (bottom-right, as in CS). */
  grip: { x: 0.74, y: 0.76 },
  /** Sprite unit as a fraction of the framebuffer height... */
  unitOfHeight: 0.85,
  /** ...capped by this fraction of its width, so a tall narrow buffer stays sane. */
  unitOfWidth: 0.5,
  /** The pivot (off screen, below the grip) the forearm swings about, in sprite units from the grip: a swing reads as a sideways arc. */
  elbow: { x: 0.35, y: 1.5 },
  /** Off hand's rest point for the pin pull, sprite units from the grip. */
  leftHand: { x: -0.22, y: -0.3 },
  /** How far below its rest the off hand parks when hidden (sprite units). */
  leftHidden: 0.9,
  /** Ring segments per full circle when an ellipse is turned into a polygon. */
  circleSegments: 20,
} as const;

/** How a sampled clip frame (bone-space metres and degrees) maps to the 2D pose. */
export const CLIP_GAINS = {
  /** armPos[1] runs along the forearm: forward pushes the hand away (smaller) and toward the screen centre. */
  forwardScale: 2.2,
  forwardToCentre: 2.4,
  /** armPos[0] lateral and armPos[2] (positive lifts the hand) offsets, as projected metres. */
  lateral: 1,
  vertical: 0.6,
  /** armRot[0] forearm pitch: metres of vertical shift per degree (negative lifts). */
  pitchShift: 0.0015,
  /** handRot[0] wrist flex: metres of lift per degree. */
  wristFlexShift: 0.0008,
  /** Share of the off hand's leftPos carried into the 2D offset. */
  leftPos: 1,
  /** Share of the forearm's swing (armRot[2]) applied about the elbow. */
  armSwing: 0.6,
  /** Smallest horizontal scale magnitude while the forearm rolls through edge-on (keeps a sliver visible). */
  minFlip: 0.12,
} as const;

/** Motion-layer pose (three.js view space) to 2D. */
export const MOTION_GAINS = {
  /** View-space z toward the camera grows the sprite, per metre. */
  depthScale: 3,
  /** Pitch (rad) to a vertical shift, as metres at the rig depth. */
  pitchToY: 1,
  /** Yaw (rad) to a horizontal shift, as metres at the rig depth. */
  yawToX: 1,
} as const;

/** Light comes from the top-left of the screen. Shade = 1 + amount * (dot with light). */
export const LIGHT = {
  dir: { x: -0.6, y: -0.8 },
  amount: 0.35,
  /** Silhouette and inner-edge darkening. */
  outline: 0.45,
  innerEdge: 0.72,
} as const;

/** Colours as 0xrrggbb. */
export const PALETTE = {
  glove: 0x3a3631,
  gloveKnuckle: 0x4d4840,
  skin: 0xc98f6b,
  bladeSteel: 0xb7bfc8,
  bladeEdge: 0xeef2f6,
  bladeSpine: 0x6d757e,
  knifeHandle: 0x2b2b2e,
  knifeRing: 0x8e959d,
  flashBody: 0xc9ccc4,
  flashCap: 0x6f7570,
  flashBand: 0x3d4f7a,
  decoyBody: 0x4f5a3a,
  decoyCap: 0x2f332b,
  decoyBand: 0xa23a2c,
  spoon: 0x9aa0a6,
  pinRing: 0xd0b45a,
} as const;

/** Sleeve and cuff colours per team: T earthy, CT navy. */
export const SLEEVE = {
  t: { sleeve: 0x7a6640, cuff: 0x5c4c2e },
  ct: { sleeve: 0x2e4466, cuff: 0x22324c },
} as const satisfies Record<Team, { sleeve: number; cuff: number }>;

/** Off-hand weight below which it is fully parked and not drawn. */
export const LEFT_VISIBLE = 1e-3;

/** 2D clip playback: spin wraps by whole turns, and a same-clip time stepping back by more than this is a restart. */
export const POSE_2D = { fullTurn: 360, restartEpsilon: 1e-9 } as const;

/** Draw order ids start here; 0 means "nothing drawn" in the layer buffer. */
export const FIRST_LAYER_ID = 1;

/** Preview script: framebuffer size and background. */
export const PREVIEW = {
  /** Fixed rng seed so the output repeats. */
  seed: 7,
  /** Long enough for any holster plus draw to finish (s). */
  settle: 1.2,
  width: 200,
  height: 110,
  background: 0x7f7f7f,
  frameDt: 1 / 60,
  /** Time after the slash press shown as "mid-slash" (near the primary's peak). */
  midSlash: 0.13,
  /** Time into the pin pull shown (off hand on the ring). */
  pinPull: 0.2,
  /** Time after the throw starts shown as the wind-up (just before release). */
  windUp: 0.08,
} as const;
