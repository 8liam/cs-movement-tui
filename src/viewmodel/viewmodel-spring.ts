// Analytic damped spring. Solves x'' = -w^2 (x - target) - 2 z w x' exactly
// for a target held constant over the step, so any dt (even a huge one
// after a tab-out) gives a finite, correct answer and never blows up the way
// explicit Euler does. Closed forms after Ryan Juckett, "Damped Springs".

import { SPRING_CRITICAL_EPSILON } from './viewmodel-motion.config';
import type { SpringParams, SpringState } from './viewmodel-motion.types';

export function createSpring(pos = 0): SpringState {
  return { pos, vel: 0 };
}

/** Advance `s` toward `target` by `dt` seconds, in place. */
export function stepSpring(s: SpringState, target: number, p: SpringParams, dt: number): void {
  if (!(dt > 0)) return;
  const w = p.omega;
  const z = Math.min(1, Math.max(0, p.zeta));
  const x0 = s.pos - target;
  const v0 = s.vel;
  if (1 - z < SPRING_CRITICAL_EPSILON) {
    // Critically damped: fastest settle with no overshoot.
    const e = Math.exp(-w * dt);
    const c = v0 + w * x0;
    s.pos = target + e * (x0 + c * dt);
    s.vel = e * (v0 - w * dt * c);
    return;
  }
  // Under-damped: decaying oscillation at the damped frequency.
  const a = z * w;
  const wd = w * Math.sqrt(1 - z * z);
  const e = Math.exp(-a * dt);
  const cos = Math.cos(wd * dt);
  const sin = Math.sin(wd * dt);
  const b = (v0 + a * x0) / wd;
  s.pos = target + e * (x0 * cos + b * sin);
  s.vel = e * (v0 * cos - (a * b + x0 * wd) * sin);
}

/** Jump straight to `pos` at rest. */
export function snapSpring(s: SpringState, pos: number): void {
  s.pos = pos;
  s.vel = 0;
}
