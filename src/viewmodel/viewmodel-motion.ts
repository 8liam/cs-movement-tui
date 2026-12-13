// Procedural viewmodel motion: bob, view lag (sway), strafe roll, jump and
// land, crouch and idle breathing, composed into one offset for the rig.
//
// Pure: no three.js, no DOM, no wall clock. Everything runs on a fixed
// internal step (MOTION_CLOCK.step) fed by the frame's dt, with the frame's
// inputs interpolated across the steps, and every smoothed quantity is an
// analytic second-order spring. That gives the same curve at 30 fps as at
// 240, and keeps velocity continuous through starts, stops and landings:
// nothing here is ever set directly, only a spring's target moves.

import { createSpring, snapSpring, stepSpring } from './viewmodel-spring';
import { AIR, BOB, DEG2RAD, BREATHE, CROUCH, INSPECT, MOTION_CLOCK, RUN_SPEED, STRAFE, SWAY } from './viewmodel-motion.config';
import type { MotionInput, MotionPose } from './viewmodel-motion.types';

const TAU = Math.PI * 2;

/** Inputs that vary smoothly within a frame and are interpolated per step. */
interface Continuous {
  /** Unwrapped yaw (degrees). */
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  duck: number;
}

/** Inputs that switch at frame boundaries. */
interface Discrete {
  onGround: boolean;
  walking: boolean;
  inspecting: boolean;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Wrap an angle difference into [-180, 180). */
function wrap180(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

/**
 * Smooth saturation: linear near zero, approaching +-limit, with a
 * continuous derivative everywhere (a hard clamp would kink the velocity).
 */
export function softClamp(x: number, limit: number): number {
  const r = x / limit;
  return x / Math.sqrt(1 + r * r);
}

/**
 * Time scale for the lag spring. Past SWAY.catchUpDeg the spring runs
 * proportionally faster, which shortens a big flick's trail without
 * changing its settle (stiffening it instead overshoots once it lets go).
 * The lag spring's velocity is in this warped time; the scale is continuous
 * in the lag, so the real velocity stays continuous too.
 */
function catchUp(lagDeg: number): number {
  return Math.max(1, Math.abs(lagDeg) / SWAY.catchUpDeg);
}

function readContinuous(input: MotionInput, yaw: number): Continuous {
  const { x, y, z } = input.velocity;
  return { yaw, pitch: input.pitch, vx: x, vy: y, vz: z, duck: clamp(input.duckFrac, 0, 1) };
}

function lerpContinuous(a: Continuous, b: Continuous, t: number, out: Continuous): Continuous {
  out.yaw = lerp(a.yaw, b.yaw, t);
  out.pitch = lerp(a.pitch, b.pitch, t);
  out.vx = lerp(a.vx, b.vx, t);
  out.vy = lerp(a.vy, b.vy, t);
  out.vz = lerp(a.vz, b.vz, t);
  out.duck = lerp(a.duck, b.duck, t);
  return out;
}

function horizontalSpeed(c: Continuous): number {
  return Math.hypot(c.vx, c.vz);
}

/** Velocity along the camera's right: (cos yaw, 0, -sin yaw) for rotation.y = yaw (YXZ). */
function lateralSpeed(c: Continuous): number {
  const psi = c.yaw * DEG2RAD;
  return c.vx * Math.cos(psi) - c.vz * Math.sin(psi);
}

/** Landing dip target for an impact speed (u/s), as a negative offset (m). */
export function landingDip(impact: number): number {
  if (impact < AIR.minSpeed) return 0;
  const t = clamp((impact - AIR.minSpeed) / (AIR.maxSpeed - AIR.minSpeed), 0, 1);
  return -lerp(AIR.minDip, AIR.maxDip, t);
}

const POSE_SIZE = 6;

export class ViewmodelMotion {
  /** The latest offset. Mutated in place by update(); read, don't keep. */
  readonly pose: MotionPose = { pos: [0, 0, 0], rot: [0, 0, 0] };

  /** Player bob scale (settings), multiplies bob and the running lower. */
  bobScale = 1;

  private initialised = false;
  private acc = 0;
  private prevIn: Continuous = { yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, duck: 0 };
  private readonly stepIn: Continuous = { yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, duck: 0 };
  private held: Discrete = { onGround: true, walking: false, inspecting: false };
  private rawYaw = 0;

  // View lag: a fast prefilter on the raw angles, then the slower lag spring.
  private readonly fastYaw = createSpring();
  private readonly fastPitch = createSpring();
  private readonly lagYaw = createSpring();
  private readonly lagPitch = createSpring();

  private readonly bobAmount = createSpring();
  private readonly strafe = createSpring();
  private readonly vertical = createSpring();
  private readonly crouch = createSpring();
  private readonly idle = createSpring(1);
  private readonly inspect = createSpring(1);

  private phase = 0;
  private clock = 0;
  private jumpPulse = 0;
  private landPulse = 0;
  private peakFall = 0;
  /** Vertical acceleration over the last all-airborne frame (u/s^2). */
  private airAccel = 0;

  private readonly prevPose = new Float64Array(POSE_SIZE);
  private readonly currPose = new Float64Array(POSE_SIZE);

  /**
   * Advance by one frame. `dt` is the frame time in seconds; frames longer
   * than MOTION_CLOCK.maxFrame are clipped, and a non-positive or non-finite
   * dt leaves the pose as it was.
   */
  update(dt: number, input: MotionInput): MotionPose {
    if (!this.initialised) this.reset(input);
    if (!(dt > 0) || !Number.isFinite(dt)) return this.pose;
    const frame = Math.min(dt, MOTION_CLOCK.maxFrame);

    // Unwrap yaw so a pass through +-180 is a small step, not a full turn.
    const dYaw = wrap180(input.yaw - this.rawYaw);
    this.rawYaw = input.yaw;
    const dPitch = input.pitch - this.prevIn.pitch;
    let yaw = this.prevIn.yaw + dYaw;
    const teleport = MOTION_CLOCK.teleportRate * dt;
    if (Math.abs(dYaw) > teleport || Math.abs(dPitch) > teleport) {
      // Not a flick: carry the lag along so the hands don't swing.
      this.shiftView(dYaw, dPitch);
      this.prevIn.yaw += dYaw;
      this.prevIn.pitch += dPitch;
      yaw = this.prevIn.yaw;
    }
    const curr = readContinuous(input, yaw);
    // Vertical speed jumps on a ground edge (zeroed on landing, kicked on a
    // jump). That jump belongs at the edge, the end of this frame, so don't
    // ramp toward it: hold the old value on takeoff, and on landing carry the
    // fall on at the last frame's acceleration to the moment of impact.
    let vyEnd = curr.vy;
    if (input.onGround !== this.held.onGround) {
      vyEnd = this.held.onGround ? this.prevIn.vy : this.prevIn.vy + Math.min(0, this.airAccel) * frame;
    }

    const h = MOTION_CLOCK.step;
    const start = this.acc;
    this.acc += frame;
    for (let k = 1; this.acc >= h - MOTION_CLOCK.stepEpsilon; k++) {
      const t = Math.min(1, (k * h - start) / frame);
      lerpContinuous(this.prevIn, curr, t, this.stepIn);
      this.stepIn.vy = lerp(this.prevIn.vy, vyEnd, t);
      this.step(h, this.stepIn, this.held);
      this.acc -= h;
    }
    this.acc = Math.max(0, this.acc);

    // Edges take effect from the end of this frame, so a landing reported on
    // the same simulated instant lands at the same time at any frame rate.
    this.applyEdges(input, curr, vyEnd);
    this.airAccel = !input.onGround && !this.held.onGround ? (curr.vy - this.prevIn.vy) / frame : 0;
    this.prevIn = curr;
    this.held = { onGround: input.onGround, walking: input.walking, inspecting: input.inspecting };

    this.writePose(this.acc / h);
    return this.pose;
  }

  /** Drop all motion and settle at rest on this input (first frame, or after a gap). */
  reset(input: MotionInput): void {
    this.initialised = true;
    this.rawYaw = input.yaw;
    const c = readContinuous(input, input.yaw);
    this.prevIn = c;
    this.held = { onGround: input.onGround, walking: input.walking, inspecting: input.inspecting };
    this.acc = 0;
    snapSpring(this.fastYaw, c.yaw);
    snapSpring(this.lagYaw, c.yaw);
    snapSpring(this.fastPitch, c.pitch);
    snapSpring(this.lagPitch, c.pitch);
    snapSpring(this.bobAmount, this.bobTarget(c, this.held));
    snapSpring(this.strafe, this.strafeTarget(c));
    snapSpring(this.vertical, 0);
    snapSpring(this.crouch, c.duck);
    snapSpring(this.idle, this.idleTarget(c));
    snapSpring(this.inspect, this.held.inspecting ? INSPECT.scale : 1);
    this.jumpPulse = 0;
    this.landPulse = 0;
    this.peakFall = 0;
    this.airAccel = 0;
    this.computePose(this.currPose);
    this.prevPose.set(this.currPose);
    this.writePose(0);
  }

  // -- internals ---------------------------------------------------------------

  private shiftView(dYaw: number, dPitch: number): void {
    this.fastYaw.pos += dYaw;
    this.lagYaw.pos += dYaw;
    this.fastPitch.pos += dPitch;
    this.lagPitch.pos += dPitch;
  }

  private bobTarget(c: Continuous, d: Discrete): number {
    if (!d.onGround) return 0;
    const speed = Math.min(1, horizontalSpeed(c) / (RUN_SPEED * BOB.fullAt));
    const walk = d.walking ? BOB.walkScale : 1;
    const crouch = lerp(1, BOB.crouchScale, c.duck);
    return speed * walk * crouch;
  }

  private strafeTarget(c: Continuous): number {
    return clamp(lateralSpeed(c) / RUN_SPEED, -1, 1);
  }

  private idleTarget(c: Continuous): number {
    return 1 - Math.min(1, horizontalSpeed(c) / (RUN_SPEED * BREATHE.fadeAt));
  }

  private step(h: number, c: Continuous, d: Discrete): void {
    // View lag. The lag chases the filtered view, never the raw one.
    stepSpring(this.fastYaw, c.yaw, SWAY.prefilter, h);
    stepSpring(this.fastPitch, c.pitch, SWAY.prefilter, h);
    stepSpring(this.lagYaw, this.fastYaw.pos, SWAY.lag, h * catchUp(this.lagYaw.pos - this.fastYaw.pos));
    stepSpring(this.lagPitch, this.fastPitch.pos, SWAY.lag, h * catchUp(this.lagPitch.pos - this.fastPitch.pos));

    // Bob: phase by distance on the ground, so cadence follows the footsteps.
    stepSpring(this.bobAmount, this.bobTarget(c, d), BOB.amount, h);
    if (d.onGround) this.phase = (this.phase + (horizontalSpeed(c) * h * Math.PI) / BOB.stepDistance) % TAU;

    stepSpring(this.strafe, this.strafeTarget(c), STRAFE.spring, h);

    // Jump and land: decaying target pulses plus a float while falling.
    this.jumpPulse *= Math.exp(-h / AIR.jumpDecay);
    this.landPulse *= Math.exp(-h / AIR.landDecay);
    const float = d.onGround ? 0 : clamp(-c.vy / AIR.floatAt, 0, 1) * AIR.float;
    stepSpring(this.vertical, this.jumpPulse + this.landPulse + float, AIR.spring, h);

    stepSpring(this.crouch, c.duck, CROUCH.spring, h);
    stepSpring(this.idle, this.idleTarget(c), BREATHE.spring, h);
    stepSpring(this.inspect, d.inspecting ? INSPECT.scale : 1, INSPECT.spring, h);
    this.clock += h;

    this.prevPose.set(this.currPose);
    this.computePose(this.currPose);
  }

  /** `vyEnd` is the vertical speed at the end of the frame, extrapolated to impact on a landing. */
  private applyEdges(input: MotionInput, c: Continuous, vyEnd: number): void {
    const was = this.held.onGround;
    const now = input.onGround;
    const prevVy = this.prevIn.vy;
    // A hop that started and ended between two frames: fell, now rising.
    const hidden = !was && !now && prevVy < 0 && c.vy > 0 && c.vy - prevVy > AIR.hopFlip;
    if (!was) this.peakFall = Math.max(this.peakFall, -prevVy, -vyEnd);
    if ((!was && now) || hidden) {
      this.landPulse += landingDip(this.peakFall);
      this.peakFall = 0;
    }
    if ((was && !now && c.vy > 0) || hidden) this.jumpPulse += AIR.jumpLift;
  }

  private computePose(out: Float64Array): void {
    const insp = this.inspect.pos;
    const amp = this.bobAmount.pos * this.bobScale * insp;
    const lat = Math.sin(this.phase);
    const vert = -Math.cos(2 * this.phase + BOB.verticalLag);

    const yawLag = softClamp(this.lagYaw.pos - this.fastYaw.pos, SWAY.maxYawDeg) * insp;
    const pitchLag = softClamp(this.lagPitch.pos - this.fastPitch.pos, SWAY.maxPitchDeg) * insp;

    const s = this.strafe.pos;
    const v = this.vertical.pos;
    const cr = this.crouch.pos;
    const w = this.idle.pos;
    const a = TAU * BREATHE.rateA * this.clock;
    const b = TAU * BREATHE.rateB * this.clock;
    const breatheY = (Math.sin(a) + BREATHE.mixB * Math.sin(b + BREATHE.phase.y)) / (1 + BREATHE.mixB);

    // Position (m).
    out[0] = amp * BOB.lateral * lat - yawLag * SWAY.posPerYawDeg - s * STRAFE.shift + cr * CROUCH.pos[0] + w * BREATHE.pos[0] * Math.sin(b);
    out[1] =
      amp * (BOB.vertical * vert - BOB.lowerDown) + pitchLag * SWAY.posPerPitchDeg + v + cr * CROUCH.pos[1] + w * BREATHE.pos[1] * breatheY;
    out[2] = amp * BOB.lowerBack + cr * CROUCH.pos[2];
    // Rotation (rad).
    out[3] = amp * BOB.pitch * vert + pitchLag * SWAY.rotPitchPerDeg + v * AIR.pitchPerMetre + w * BREATHE.pitch * Math.sin(a + BREATHE.phase.pitch);
    out[4] = yawLag * SWAY.rotYawPerDeg;
    out[5] = amp * BOB.roll * lat + yawLag * SWAY.rollPerYawDeg - s * STRAFE.roll + cr * CROUCH.roll + w * BREATHE.roll * Math.sin(b + BREATHE.phase.roll);
  }

  private writePose(alpha: number): void {
    const p = this.pose;
    for (let i = 0; i < 3; i++) {
      p.pos[i] = lerp(this.prevPose[i], this.currPose[i], alpha);
      p.rot[i] = lerp(this.prevPose[i + 3], this.currPose[i + 3], alpha);
    }
  }
}
