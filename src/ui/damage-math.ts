// Pure maths for damage feedback: no DOM, so tests run under node.

import { DAMAGE_ARC, DAMAGE_VIGNETTE, HEALTH_FX } from './DamageHud.config';
import type { ArcSource, GroundPoint } from './DamageHud.types';

const DEG = Math.PI / 180;

/**
 * Screen angle of a world point from the player's view, in degrees clockwise
 * from screen-up: 0 ahead, 90 right, 180 behind, -90 left. Yaw follows the
 * PlayerController convention (camera.rotation.y = yaw), so forward is
 * (-sin yaw, -cos yaw) and right is (cos yaw, -sin yaw) on the x/z plane.
 */
export function indicatorAngle(yawDeg: number, viewer: GroundPoint, target: GroundPoint): number {
  const dx = target.x - viewer.x;
  const dz = target.z - viewer.z;
  const s = Math.sin(yawDeg * DEG);
  const c = Math.cos(yawDeg * DEG);
  const ahead = -s * dx - c * dz;
  const right = c * dx - s * dz;
  if (ahead === 0 && right === 0) return 0;
  return Math.atan2(right, ahead) / DEG;
}

/** Arc rotation for a hit: toward the attacker, or straight down for a fall. */
export function sourceAngle(source: ArcSource, yawDeg: number, viewer: GroundPoint): number {
  return source.kind === 'fall' ? DAMAGE_ARC.fallAngle : indicatorAngle(yawDeg, viewer, source.position);
}

/** Peak vignette opacity for a hit: a floor so any hit reads, full at `fullAt` HP. */
export function vignettePeak(damage: number): number {
  if (!(damage > 0)) return 0;
  const { minPeak, fullAt } = DAMAGE_VIGNETTE;
  return Math.min(1, minPeak + (1 - minPeak) * (damage / fullAt));
}

/** Opacity `age` seconds after a hit of peak `peak`: instant rise, hold, linear fade. */
export function fadeAt(peak: number, age: number, hold: number, fade: number): number {
  if (!(peak > 0) || age < 0 || age >= hold + fade) return 0;
  if (age <= hold) return peak;
  return peak * (1 - (age - hold) / fade);
}

export function isLowHealth(hp: number): boolean {
  return hp > 0 && hp < HEALTH_FX.lowHp;
}
