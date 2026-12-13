import { AIR_SPEED_CAP } from '@unsurf/cs-movement';
import { STRAFE } from './chasemod.config';
import { DEG } from './geom';

/** Signed shortest turn from `b` to `a`, degrees in [-180, 180). Positive turns left. */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % 360;
  if (d >= 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

/** PlayerController yaw (degrees) that faces along d: 0 looks down -Z, grows to the left. */
export const yawToward = (d: { readonly x: number; readonly z: number }): number => Math.atan2(-d.x, -d.z) / DEG;

/** What the air-acceleration formula depends on; read from the shared movement settings. */
export interface StrafeParams {
  readonly airAccelerate: number;
  /** Wish speed the side key asks for (the run speed). */
  readonly wishSpeed: number;
  readonly dt: number;
}

/**
 * Angle between velocity and wish direction that gains the most speed in one
 * tick, degrees. Air acceleration adds up to `accel = airaccel * wishspeed * dt`
 * along the wish direction but never past the 30 u/s cap on that axis. With
 * `accel >= 30` the best wish is square to the velocity (the full 30 goes
 * sideways); below that the wish leans forward so the add is exactly `accel`.
 */
export function optimalStrafeAngle(speed: number, p: StrafeParams): number {
  if (speed <= 0) return 0;
  const accel = p.airAccelerate * p.wishSpeed * p.dt;
  const along = Math.max(0, AIR_SPEED_CAP - accel);
  return Math.acos(Math.min(1, along / speed)) / DEG;
}

/** Most the velocity heading can swing in one optimal tick, degrees. */
export function turnPerTick(speed: number, p: StrafeParams): number {
  if (speed <= 0) return 180;
  const accel = Math.min(p.airAccelerate * p.wishSpeed * p.dt, AIR_SPEED_CAP);
  const theta = optimalStrafeAngle(speed, p) * DEG;
  return Math.atan2(accel * Math.sin(theta), speed + accel * Math.cos(theta)) / DEG;
}

export interface StrafeKeys {
  readonly yaw: number;
  readonly forward: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

/**
 * One airborne tick of a CS air strafe toward `desiredYaw`: view and side key
 * set so the wish direction sits at the optimal angle off the velocity, on the
 * side the heading has to swing. A side key moves along the view's left or
 * right, so holding left puts the wish 90 degrees left of the view.
 *
 * Inside the deadband the heading is already right: `wobble` (+1 left, -1
 * right) picks the side so a caller alternating it zigzags and keeps gaining
 * speed instead of oscillating around the line.
 */
export function airStrafe(velYaw: number, speed: number, desiredYaw: number, p: StrafeParams, wobble: 1 | -1): StrafeKeys {
  if (speed < STRAFE.minSpeed) return { yaw: desiredYaw, forward: true, left: false, right: false };
  const err = angleDiff(desiredYaw, velYaw);
  const side: 1 | -1 = Math.abs(err) <= turnPerTick(speed, p) * STRAFE.deadbandTicks ? wobble : err > 0 ? 1 : -1;
  const theta = optimalStrafeAngle(speed, p);
  return side === 1
    ? { yaw: velYaw + theta - 90, forward: false, left: true, right: false }
    : { yaw: velYaw - theta + 90, forward: false, left: false, right: true };
}
