// Guards the procedural viewmodel motion against the things that make it
// feel wrong: a curve that changes with frame rate, a jolt (velocity jump)
// when starting, stopping or landing, NaN after a huge frame, bob in the air,
// and sway that swings on a wrap or a teleport.
//
// The scripted inputs are piecewise linear with breakpoints on a 1/6 s grid,
// which every tested frame rate (30, 60, 144, 240) lands on exactly. Since
// the motion interpolates inputs linearly within a frame, those rates feed
// the internal 720 Hz step identical inputs and must give the same curve.

import { describe, expect, it } from 'vitest';
import { ViewmodelMotion, softClamp } from '../../src/viewmodel/viewmodel-motion';
import { createSpring, stepSpring } from '../../src/viewmodel/viewmodel-spring';
import { AIR, BOB, RUN_SPEED } from '../../src/viewmodel/viewmodel-motion.config';
import type { MotionInput } from '../../src/viewmodel/viewmodel-motion.types';

/** Piecewise-linear interpolation through [t, value] knots. */
function knots(points: readonly (readonly [number, number])[], t: number): number {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [t1, v1] = points[i];
    if (t <= t1) {
      const [t0, v0] = points[i - 1];
      return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
  }
  return points[points.length - 1][1];
}

const S = 1 / 6;
const JUMP_AT = 12 * S; // 2.0 s
const LAND_AT = 17 * S; // 2.833 s
const JUMP_SPEED = 301;
const GRAVITY = 800;
/** Float slack on grid comparisons (n / fps is not exact). */
const EDGE = 1e-9;

/**
 * Run forward, flick right and back, strafe, jump and land hard enough for a
 * dip, then duck while standing. Yaw 0 faces -z, so forward speed is -z.
 */
function script(t: number): MotionInput {
  const forward = knots([[0, 0], [3 * S, 0], [4 * S, RUN_SPEED], [10 * S, RUN_SPEED], [11 * S, 0], [JUMP_AT, 0], [LAND_AT, 0], [18 * S, 0]], t);
  const lateral = knots([[0, 0], [5 * S, 0], [6 * S, RUN_SPEED * 0.8], [8 * S, RUN_SPEED * 0.8], [9 * S, 0]], t);
  // Edges are inclusive at grid points so every frame rate sees them on the same frame.
  const airborne = t >= JUMP_AT - EDGE && t < LAND_AT - EDGE;
  return {
    velocity: { x: lateral, y: airborne ? JUMP_SPEED - GRAVITY * (t - JUMP_AT) : 0, z: -forward },
    onGround: !airborne,
    duckFrac: knots([[0, 0], [19 * S, 0], [20 * S, 1], [22 * S, 1], [23 * S, 0]], t),
    walking: false,
    yaw: knots([[0, 0], [6 * S, 0], [7 * S, -70], [9 * S, -70], [10 * S, 0]], t),
    pitch: knots([[0, 0], [14 * S, 0], [15 * S, 20], [16 * S, 0]], t),
    inspecting: t >= 21 * S - EDGE && t < 23 * S - EDGE,
  };
}

interface Sample {
  t: number;
  v: number[];
}

function simulate(fps: number, duration: number, input: (t: number) => MotionInput = script): Sample[] {
  const m = new ViewmodelMotion();
  const out: Sample[] = [];
  const frames = Math.round(duration * fps);
  m.reset(input(0));
  for (let n = 1; n <= frames; n++) {
    const t = n / fps;
    const p = m.update(1 / fps, input(t));
    out.push({ t, v: [...p.pos, ...p.rot] });
  }
  return out;
}

/** Linear lookup into a sampled curve. */
function at(curve: Sample[], t: number, ch: number): number {
  let i = curve.findIndex((s) => s.t >= t - 1e-12);
  if (i <= 0) return curve[Math.max(0, i)].v[ch];
  const a = curve[i - 1];
  const b = curve[i];
  return a.v[ch] + ((b.v[ch] - a.v[ch]) * (t - a.t)) / (b.t - a.t);
}

const DURATION = 24 * S;
const CHANNELS = 6;

describe('viewmodel motion frame-rate independence', () => {
  const ref = simulate(720, DURATION);

  it.each([30, 60, 144, 240])('%i fps follows the 720 Hz reference curve', (fps) => {
    const run = simulate(fps, DURATION);
    for (let ch = 0; ch < CHANNELS; ch++) {
      let worst = 0;
      for (const s of run) worst = Math.max(worst, Math.abs(s.v[ch] - at(ref, s.t, ch)));
      expect(worst, `channel ${ch}`).toBeLessThan(1e-7);
    }
  });

  it('an unaligned 165 fps stays within 2% of each channel range', () => {
    const run = simulate(165, DURATION);
    for (let ch = 0; ch < CHANNELS; ch++) {
      const vals = ref.map((s) => s.v[ch]);
      const range = Math.max(...vals) - Math.min(...vals);
      let worst = 0;
      for (const s of run) worst = Math.max(worst, Math.abs(s.v[ch] - at(ref, s.t, ch)));
      expect(worst, `channel ${ch}`).toBeLessThan(range * 0.02 + 1e-9);
    }
  });
});

describe('viewmodel motion continuity', () => {
  /** Largest frame-to-frame change in finite-difference velocity. */
  function maxVelocityJump(curve: Sample[], fps: number, ch: number): number {
    let worst = 0;
    for (let i = 2; i < curve.length; i++) {
      const v1 = (curve[i - 1].v[ch] - curve[i - 2].v[ch]) * fps;
      const v2 = (curve[i].v[ch] - curve[i - 1].v[ch]) * fps;
      worst = Math.max(worst, Math.abs(v2 - v1));
    }
    return worst;
  }

  // Velocity continuous means the per-frame velocity change shrinks with the
  // frame time (here 3x shorter); a velocity step would stay the same size.
  it('velocity has no steps through start, stop, flick, jump, landing and duck', () => {
    const coarse = simulate(240, DURATION);
    const fine = simulate(720, DURATION);
    for (let ch = 0; ch < CHANNELS; ch++) {
      const a = maxVelocityJump(coarse, 240, ch);
      const b = maxVelocityJump(fine, 720, ch);
      if (a < 1e-9) continue;
      expect(b / a, `channel ${ch}`).toBeLessThan(0.5);
    }
  });

  it('landing dips the hands, springs back a little past rest and settles fast', () => {
    // A standing jump against the same run without it, so breathing cancels.
    const jumpAt = 0.5;
    const landAt = jumpAt + (2 * JUMP_SPEED) / GRAVITY;
    const stand = (jump: boolean) => (t: number): MotionInput => {
      const airborne = jump && t > jumpAt && t <= landAt;
      return { ...script(0), velocity: { x: 0, y: airborne ? JUMP_SPEED - GRAVITY * (t - jumpAt) : 0, z: 0 }, onGround: !airborne };
    };
    const fps = 720;
    const withJump = simulate(fps, 2, stand(true));
    const without = simulate(fps, 2, stand(false));
    const dy = withJump.map((s, i) => ({ t: s.t, y: s.v[1] - without[i].v[1] })).filter((s) => s.t > landAt);
    const low = dy.reduce((a, s) => (s.y < a.y ? s : a));
    expect(low.y).toBeLessThan(-AIR.minDip * 0.5);
    expect(low.t - landAt).toBeLessThan(0.13);
    // Under-damped, only just: a dip with a small overshoot (under 30% of
    // the dip, CS lands without a bounce), inside 5% of the dip by 0.35 s.
    const over = Math.max(...dy.filter((s) => s.t > low.t).map((s) => s.y));
    expect(over).toBeGreaterThan(0);
    expect(over).toBeLessThan(-low.y * 0.3);
    const settled = dy.filter((s) => s.t - landAt >= 0.35);
    expect(Math.max(...settled.map((s) => Math.abs(s.y)))).toBeLessThan(-low.y * 0.05);
    expect(Math.abs(dy[dy.length - 1].y)).toBeLessThan(1e-4);
  });
});

describe('viewmodel motion robustness', () => {
  it('a huge, zero, negative or NaN dt never produces NaN', () => {
    const m = new ViewmodelMotion();
    const input = script(1.2);
    for (const dt of [1e6, Number.NaN, Number.POSITIVE_INFINITY, -1, 0, 0.5, 1 / 60]) {
      const p = m.update(dt, input);
      for (const x of [...p.pos, ...p.rot]) expect(Number.isFinite(x)).toBe(true);
    }
  });

  it('the spring settles exactly on target after a huge step', () => {
    for (const zeta of [0.3, 0.74, 1]) {
      const s = createSpring(5);
      s.vel = -40;
      stepSpring(s, 2, { omega: 12, zeta }, 1e6);
      expect(s.pos).toBeCloseTo(2, 9);
      expect(s.vel).toBeCloseTo(0, 9);
    }
  });

  it('softClamp is linear near zero and bounded', () => {
    expect(softClamp(0.01, 8)).toBeCloseTo(0.01, 5);
    expect(Math.abs(softClamp(1e6, 8))).toBeLessThan(8);
  });

  it('yaw wrapping through 180 does not swing the hands', () => {
    const m = new ViewmodelMotion();
    const base = { ...script(0), yaw: 179 };
    m.reset(base);
    const p = m.update(1 / 60, { ...base, yaw: -179 });
    expect(Math.abs(p.rot[1])).toBeLessThan(0.01);
  });

  it('a teleport-sized view jump carries the lag along instead of swinging', () => {
    const m = new ViewmodelMotion();
    const base = script(0);
    m.reset(base);
    const p = m.update(1 / 60, { ...base, yaw: 150 });
    expect(Math.abs(p.rot[1])).toBeLessThan(1e-6);
    expect(Math.abs(p.pos[0])).toBeLessThan(1e-3);
  });

  it('a fast real flick at low fps still sways', () => {
    // 110 deg in one 30 fps frame is 3300 deg/s: a flick, not a teleport.
    const m = new ViewmodelMotion();
    const base = script(0);
    m.reset(base);
    const p = m.update(1 / 30, { ...base, yaw: -110 });
    expect(p.rot[1]).toBeGreaterThan(1e-3);
  });
});

describe('viewmodel motion behaviour', () => {
  const run = (over: Partial<MotionInput>) => (): MotionInput => ({
    velocity: { x: 0, y: 0, z: -RUN_SPEED },
    onGround: true,
    duckFrac: 0,
    walking: false,
    yaw: 0,
    pitch: 0,
    inspecting: false,
    ...over,
    ...(over.velocity ? {} : { velocity: { x: 0, y: over.onGround === false ? -100 : 0, z: -RUN_SPEED } }),
  });

  /** Peak-to-peak of a channel over the last second of a 3 s run. */
  function swing(input: (t: number) => MotionInput, ch: number): number {
    const vals = simulate(120, 3, input).filter((s) => s.t > 2).map((s) => s.v[ch]);
    return Math.max(...vals) - Math.min(...vals);
  }

  it('running bobs laterally at about the configured size', () => {
    const pp = swing(run({}), 0);
    expect(pp).toBeGreaterThan(BOB.lateral * 1.6);
    expect(pp).toBeLessThan(BOB.lateral * 2.4);
  });

  it('shift-walking and ducking bob less, and the air not at all', () => {
    const full = swing(run({}), 0);
    expect(swing(run({ walking: true }), 0)).toBeLessThan(full * (BOB.walkScale + 0.05));
    expect(swing(run({ duckFrac: 1 }), 0)).toBeLessThan(full * (BOB.crouchScale + 0.05));
    expect(swing(run({ onGround: false }), 0)).toBeLessThan(full * 0.02);
  });

  it('one footstep of travel is one vertical bob cycle', () => {
    // 2 * stepDistance of travel returns the phase to where it started.
    const fps = 720;
    const steps = (2 * BOB.stepDistance) / RUN_SPEED;
    const curve = simulate(fps, 3, run({}));
    const t0 = 2;
    expect(at(curve, t0 + steps, 1)).toBeCloseTo(at(curve, t0, 1), 4);
    expect(at(curve, t0 + steps, 0)).toBeCloseTo(at(curve, t0, 0), 4);
  });

  it('turning right lags the hands left and settles back', () => {
    const turn = (t: number): MotionInput => ({ ...run({ velocity: { x: 0, y: 0, z: 0 } })(), yaw: knots([[0, 0], [0.5, 0], [0.6, -40]], t) });
    const curve = simulate(240, 2.5, turn);
    const peak = curve.reduce((a, s) => (s.v[4] > a.v[4] ? s : a));
    expect(peak.v[4]).toBeGreaterThan(0); // yaw toward where the view was
    expect(peak.v[0]).toBeLessThan(0); // translated left
    expect(Math.abs(curve[curve.length - 1].v[4])).toBeLessThan(peak.v[4] * 0.01);
  });

  it('looking up drops the hands, like Source view lag', () => {
    const look = (t: number): MotionInput => ({ ...run({ velocity: { x: 0, y: 0, z: 0 } })(), pitch: knots([[0, 0], [0.5, 0], [0.6, 30]], t) });
    const curve = simulate(240, 1, look);
    expect(Math.min(...curve.map((s) => s.v[1]))).toBeLessThan(0);
  });

  it('a hop hidden between two frames still dips the hands', () => {
    // Falling, then rising with no grounded frame seen: a landing plus a jump.
    const heights = (flip: boolean): number[] => {
      const m = new ViewmodelMotion();
      const air = run({ velocity: { x: 0, y: -400, z: -RUN_SPEED }, onGround: false })();
      m.reset(air);
      m.update(1 / 30, air);
      const after = { ...air, velocity: { x: 0, y: flip ? 300 : -420, z: -RUN_SPEED } };
      return Array.from({ length: 6 }, () => m.update(1 / 30, after).pos[1]);
    };
    const hop = heights(true);
    const fall = heights(false);
    expect(Math.min(...hop.map((y, i) => y - fall[i]))).toBeLessThan(-1e-3);
  });

  it('bobScale 0 stops the bob and 2 doubles it', () => {
    const lateral = (scale: number): number => {
      const m = new ViewmodelMotion();
      m.bobScale = scale;
      const input = run({})();
      m.reset(input);
      const xs: number[] = [];
      for (let n = 1; n <= 360; n++) {
        const x = m.update(1 / 120, input).pos[0];
        if (n > 240) xs.push(x);
      }
      return Math.max(...xs) - Math.min(...xs);
    };
    const one = lateral(1);
    expect(lateral(0)).toBeLessThan(one * 0.01);
    expect(lateral(2) / one).toBeGreaterThan(1.8);
    expect(lateral(2) / one).toBeLessThan(2.2);
  });

  it('strafing right rolls the hands right (clockwise)', () => {
    const strafe = run({ velocity: { x: RUN_SPEED, y: 0, z: 0 } });
    const curve = simulate(120, 2, strafe);
    const late = curve.filter((s) => s.t > 1.5);
    const meanRoll = late.reduce((a, s) => a + s.v[5], 0) / late.length;
    expect(meanRoll).toBeLessThan(0);
  });
});
