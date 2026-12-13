// Tunables for the procedural viewmodel motion (viewmodel-motion.ts).
//
// Reference points, all Valve: Source SDK 2013 CBaseViewModel::CalcViewModelLag
// (the hands chase the view direction at 5/s, catching up faster past a max
// lag) and HL2MP CalcViewmodelBob (speed-scaled bob, vertical at twice the
// lateral rate, a little pitch and roll). CS:GO's defaults set the mix:
// cl_bobamt_lat 0.4 against cl_bobamt_vert 0.25 (lateral leads), cl_bobcycle
// 0.98 and cl_bob_lower_amt 21 (the hands drop and pull in while running).
//
// Units: metres and radians out (three.js view space), degrees and Source
// units per second in. Spring omegas are natural frequencies in rad/s.

import type { SpringParams } from './viewmodel-motion.types';

/**
 * Units of travel per footstep. The web game reads it from its footstep
 * sounds (AUDIO_CONFIG.stepDistance); the terminal port has no audio module,
 * so the value is kept here.
 */
export const STEP_DISTANCE = 85;

/** Ground run speed the bob is normalised against (knife run speed, u/s). */
export const RUN_SPEED = 250;

/** Below this distance from 1, a damping ratio counts as critical. */
export const SPRING_CRITICAL_EPSILON = 1e-4;

export const DEG2RAD = Math.PI / 180;

export const MOTION_CLOCK = {
  /**
   * Fixed internal step. 720 Hz is the lowest common multiple of 30, 60, 144
   * and 240, so those frame rates land on exact step boundaries and produce
   * the same curve. Other rates interpolate between the last two steps.
   */
  step: 1 / 720,
  /** Longest frame simulated (s). Anything longer is clipped, like a tab-out. */
  maxFrame: 0.1,
  /**
   * A view change faster than this over one frame (degrees per second) is a
   * teleport, a respawn or a pointer-lock spike, never a real flick: shift the
   * lag with it instead of swinging the hands across the screen. A rate, not a
   * per-frame angle, so a fast flick at low fps (3000 deg/s is 100 deg a frame
   * at 30 fps) still sways.
   */
  teleportRate: 6000,
  /** Slack on the step loop so float error never drops a whole step. */
  stepEpsilon: 1e-9,
  msPerSecond: 1000,
  /**
   * The viewmodel skips update() while hidden (third person, top-down,
   * switched off). Coming back after a pause this long (s of wall time)
   * resets the motion instead of springing from stale angles.
   */
  resetAfterGap: 0.25,
} as const;

export const BOB = {
  /**
   * Units of travel per footstep, shared with the footstep sounds so the dip
   * lands on the step cadence. One step is half a lateral cycle and one full
   * vertical cycle, which traces the figure-8.
   */
  stepDistance: STEP_DISTANCE,
  /** Peak lateral swing at full run speed (m). */
  lateral: 0.0062,
  /** Peak vertical swing at full run speed (m). Under lateral, as in CS:GO. */
  vertical: 0.0038,
  /** Peak roll with the lateral swing (rad). */
  roll: 0.012,
  /** Peak pitch with the vertical swing (rad). */
  pitch: 0.008,
  /**
   * The vertical trails the footfall a little (rad of the 2x cycle). Zero
   * makes a U shape; a small lag opens it into a figure-8.
   */
  verticalLag: 0.55,
  /** Running lowers the hands and pulls them in (cl_bob_lower_amt), metres at full speed. */
  lowerDown: 0.0045,
  lowerBack: 0.006,
  /** Bob amount while shift-walking, as a fraction. */
  walkScale: 0.55,
  /** Bob amount fully ducked, as a fraction. */
  crouchScale: 0.5,
  /** Fades the bob in and out; critical, so starting and stopping never jolt. */
  amount: { omega: 9, zeta: 1 },
  /** Speed (fraction of run speed) at which the bob reaches full size. */
  fullAt: 1,
} as const satisfies { amount: SpringParams } & Record<string, unknown>;

export const SWAY = {
  /**
   * Prefilter on the raw view angles: a fast critical spring that smooths
   * the per-frame count of mouse events (6 or 7 at 1000 Hz and 144 fps, for
   * example) before it reaches the hands. About 30 ms of smoothing.
   */
  prefilter: { omega: 60, zeta: 1 },
  /**
   * The hands' own heading chases the view. Slightly under-damped, so a
   * flick trails and then settles with a small overshoot. A steady turn of
   * W deg/s lags by about 2 * zeta / omega * W, ~0.1 s worth.
   */
  lag: { omega: 14, zeta: 0.74 },
  /** Soft limits on the lag (degrees). Smooth saturation, never a hard stop. */
  maxYawDeg: 8,
  maxPitchDeg: 6,
  /**
   * Past this lag (degrees) the lag spring runs proportionally faster, so a
   * big flick catches up quickly instead of sitting at the soft limit. Source
   * scales its catch-up speed the same way past MAX_VIEWMODEL_LAG. Smooth in
   * the lag, so velocity stays continuous (a hard clamp would kink it).
   */
  catchUpDeg: 10,
  /** Hands translate against the turn (m per degree of lag). */
  posPerYawDeg: 0.0022,
  posPerPitchDeg: 0.0018,
  /** Hands keep pointing where the view was (rad per degree of lag). */
  rotYawPerDeg: 0.35 * (Math.PI / 180),
  rotPitchPerDeg: 0.3 * (Math.PI / 180),
  /** Roll into the lag (rad per degree of yaw lag). */
  rollPerYawDeg: 0.22 * (Math.PI / 180),
} as const satisfies { prefilter: SpringParams; lag: SpringParams } & Record<string, unknown>;

export const STRAFE = {
  /** Roll at full run speed sideways (rad). Toward the direction of travel. */
  roll: 0.04,
  /** Hands drag against the sideways motion (m at full run speed). */
  shift: 0.005,
  spring: { omega: 7, zeta: 1 },
} as const satisfies { spring: SpringParams } & Record<string, unknown>;

export const AIR = {
  /** Jump lift: a target pulse the vertical spring chases (m), decaying with this time constant (s). */
  jumpLift: 0.007,
  jumpDecay: 0.09,
  /** Landing dip by impact speed (u/s): minDip at minSpeed, maxDip at maxSpeed and above (m). */
  minSpeed: 120,
  maxSpeed: 900,
  minDip: 0.005,
  maxDip: 0.022,
  landDecay: 0.05,
  /** Falling makes the hands float up a touch, full at this fall speed (u/s). */
  floatAt: 700,
  float: 0.004,
  /**
   * A hop between two frames (fast bhop at a low frame rate) shows up as the
   * vertical velocity flipping from falling to rising by at least this much
   * (u/s) without a grounded frame. Treated as a landing plus a jump.
   */
  hopFlip: 200,
  /**
   * Under-damped, but only just: the dip springs back with a small overshoot
   * (about 5% of the dip) and settles within about 0.3 s, a dip rather than
   * a bounce.
   */
  spring: { omega: 18, zeta: 0.65 },
  /** The hands tip with the vertical offset (rad per metre). */
  pitchPerMetre: 2.2,
} as const satisfies { spring: SpringParams } & Record<string, unknown>;

export const CROUCH = {
  /** Offset fully ducked (m, three.js view axes): a little down and in. */
  pos: [-0.004, -0.006, 0.002],
  roll: 0.03,
  /** Smooths the 64 Hz steps of the simulated duck fraction. */
  spring: { omega: 16, zeta: 1 },
} as const satisfies { spring: SpringParams; pos: readonly [number, number, number] } & Record<string, unknown>;

export const BREATHE = {
  /** Two incommensurate rates (Hz), so the idle never visibly loops. */
  rateA: 0.22,
  rateB: 0.22 * Math.SQRT2,
  pos: [0.0005, 0.0012, 0],
  pitch: 0.004,
  roll: 0.003,
  /** The slow rate's vertical carries this much of the fast one on top. */
  mixB: 0.5,
  /** Phase offsets (rad) so the channels never peak together. */
  phase: { y: 1.3, pitch: 0.7, roll: 2.1 },
  /** Fades out with speed: none at this fraction of run speed and above. */
  fadeAt: 0.5,
  spring: { omega: 4, zeta: 1 },
} as const satisfies { spring: SpringParams; pos: readonly [number, number, number] } & Record<string, unknown>;

export const INSPECT = {
  /** Bob and sway kept during an inspect, as a fraction. */
  scale: 0.3,
  spring: { omega: 8, zeta: 1 },
} as const satisfies { spring: SpringParams } & Record<string, unknown>;
