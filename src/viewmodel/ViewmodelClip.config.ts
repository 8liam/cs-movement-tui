// Tuning for the clip engine: crossfades between clips and the smoothness
// report's sampling. Curve shapes come from the keys themselves (see
// clip-curve.ts); finger follow-through is in Viewmodel.follow.json because
// the Blender checks simulate it too.

import type { ClipName } from './Viewmodel.types';

/** Crossfade into a clip that doesn't set its own `blendIn`, seconds. */
export const DEFAULT_BLEND_IN = 0.15;

/** Crossfade back to the idle pose when a clip ends or is cancelled, seconds. */
export const IDLE_BLEND_IN = 0.18;

/**
 * Most clips blended at once. Interrupting a blend stacks another layer;
 * past this many the bottom two are baked into one still pose (only a burst
 * of inputs inside one blend window gets there).
 */
export const MAX_BLEND_LAYERS = 8;

/**
 * Shortest crossfade into a clip whose item spin starts before its own
 * `blendIn` would end, seconds. The fade is cut to finish as the spin
 * starts (so the fingers are on the grip when the knife turns), but never
 * below this, so a spin just after the start still gets a fade.
 */
export const SPIN_BLEND_IN_FLOOR = 0.04;

/**
 * Largest gap allowed between an idle loop track's first and last key
 * values (the seam), in the channel's units. The two must be equal; this
 * only absorbs float noise from hand-written JSON.
 */
export const LOOP_SEAM_EPSILON = 1e-9;

/** Crossfade slerp falls back to a normalised lerp when |cos| is this close to 1. */
export const SLERP_EPSILON = 1e-6;

/**
 * Largest step the runtime takes the finger springs in, seconds. A longer
 * frame is split into sub-steps along the blended curve, so the springs see
 * the same target at 30 fps as at 240.
 */
export const FOLLOW_MAX_STEP = 1 / 240;

/** Smoothness report: sample rate and the window around each key or transition, in samples. */
export const SMOOTHNESS = {
  rate: 240,
  window: 3,
  /** A pass-through key whose speed falls under this share of its neighbours' mean speed is a stall. */
  stallRatio: 0.05,
  /** Seconds after a switch the transition window runs. */
  settle: 0.3,
  /** Largest velocity jump allowed at a non-snap key, units/s (exact tangents, so float noise only). */
  keyVelJump: 1e-6,
  /**
   * Transitions pass when every group's largest per-sample velocity change
   * stays under this floor (what a fast in-clip move or a short blend over a
   * big pose gap reaches) or under `transitionShare` of the old engine's on
   * the same switch, whichever is larger. A pop is far above both. The spin
   * has its own, tighter limit (`spinStep`).
   */
  transitionFloor: { pos: 0.5, rot: 300, blend: 2, curl: 300 },
  transitionShare: 0.1,
  /**
   * Item spin across a switch: its per-sample velocity change may not go
   * over what a smoothstep crossfade of `blendMin` seconds between the same
   * two clips would reach, from their own spin accelerations, their spin
   * speed difference and the spin gap between them (see spinStepLimit).
   * The shipped scripted transitions use at most about 60% of it; a fade
   * cut to the 0.04 s SPIN_BLEND_IN_FLOOR over a spin gap is about 5x over.
   * `floor` (deg/s per sample) only absorbs float noise where nothing spins.
   */
  spinStep: { blendMin: 0.1, floor: 1 },
  /**
   * Largest arm or wrist turn rate between two rendered frames across a
   * crossfade, deg/s. A short blend over a big pose gap reaches about 4500;
   * a quaternion-side flip mid-blend reads 8000 to 25000.
   */
  crossfadeTurnRate: 6000,
  /** Frame rates the turn-rate limit is checked at. */
  turnRateFps: [60, 144],
} as const;

/**
 * Off-screen cuts in the smoothness report. A scripted switch made while
 * the outgoing clip's hand and item are fully below the frame is a cut
 * nobody sees, so the velocity steps and turn rate whose samples straddle
 * the switch instant are not checked. Everything before the switch (the
 * outgoing clip's own motion) and after it (the crossfade and the incoming
 * clip) still is. A switch counts as off screen when:
 * - the outgoing clip is listed in `from` and its clip time at the switch
 *   is at least that value, and
 * - the outgoing cue has played for at least `alone` seconds, so the frame
 *   before the cut is that clip alone, not a crossfade from an earlier one.
 */
export const OFFSCREEN_CUT: {
  /**
   * Clip time (seconds) from which everything the clip shows stays below the
   * bottom edge until it ends: both arm meshes (skinned, every vertex), the
   * item and the pull ring on the off hand. Measured in the game at 1280x720,
   * 60 and 144 fps, over fov 54 to 80 with offsets -6, 0 and +6 cm on each
   * axis. `throw` from 0.48, in the frame before the cut, at the worst
   * placement (fov 80, offset Y and Z +6): off arm 198 px below the edge,
   * ring 297 px, right arm 52 px. At the default placement (fov 68, offset
   * 3/3/-3): 589, 756 and 488 px. The off arm is parked there
   * (POSES.left.hidden, see `parkedArmMaxY`); the incoming nadeDraw starts it
   * at least 44 px below the edge. That draw's right arm starts on screen at
   * the corner (up to 105 px), as every grenade draw does; this rule only
   * covers the outgoing clip.
   */
  readonly from: Readonly<Partial<Record<ClipName, number>>>;
  /** Shortest run of the outgoing cue before the switch, seconds: the longest shipped crossfade or more. */
  readonly alone: number;
  /**
   * Highest parked off-arm height (POSES.left.hidden arm y, metres) the
   * numbers above hold for. At the old -0.15 the parked fist showed up to
   * 117 px at the corner placements, in idle as well as at the cut, and the
   * redraw's deploy roll slid it 150 to 240 px sideways. Re-measure before
   * raising it.
   */
  readonly parkedArmMaxY: number;
} = {
  from: { throw: 0.48 },
  alone: 0.3,
  parkedArmMaxY: -0.36,
};
