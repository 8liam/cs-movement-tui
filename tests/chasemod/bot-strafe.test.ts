import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, PlayerController, World, vec3 } from '@unsurf/cs-movement';
import { airStrafe, angleDiff, optimalStrafeAngle, turnPerTick, yawToward, type StrafeParams } from '../../src/chasemod/bot-strafe';
import { STRAFE } from '../../src/chasemod/chasemod.config';

const TICK = 1 / DEFAULT_SETTINGS.tickRate;
const HNS: StrafeParams = { airAccelerate: 100, wishSpeed: 250, dt: TICK };
const CSGO: StrafeParams = { airAccelerate: 12, wishSpeed: 250, dt: TICK };

describe('angle helpers', () => {
  it('wraps the signed difference into [-180, 180)', () => {
    expect(angleDiff(10, 350)).toBe(20);
    expect(angleDiff(350, 10)).toBe(-20);
    expect(angleDiff(180, 0)).toBe(-180);
  });
  it('matches the controller yaw convention: 0 looks down -Z, +90 looks down -X', () => {
    expect(yawToward({ x: 0, z: -1 })).toBeCloseTo(0);
    expect(yawToward({ x: -1, z: 0 })).toBeCloseTo(90);
    expect(yawToward({ x: 1, z: 0 })).toBeCloseTo(-90);
  });
});

describe('optimalStrafeAngle', () => {
  it('is square to the velocity when one tick of accel tops the 30 u/s cap', () => {
    expect(optimalStrafeAngle(300, HNS)).toBeCloseTo(90);
  });
  it('leans forward under a low airaccelerate', () => {
    const accel = 12 * 250 * TICK;
    expect(optimalStrafeAngle(300, CSGO)).toBeCloseTo((Math.acos((30 - accel) / 300) * 180) / Math.PI);
    expect(optimalStrafeAngle(300, CSGO)).toBeLessThan(90);
  });
  it('turns slower the faster the bot goes', () => {
    expect(turnPerTick(600, HNS)).toBeLessThan(turnPerTick(300, HNS));
  });
});

describe('airStrafe', () => {
  it('holds the side key toward the turn and looks along the velocity at 90 degrees optimal', () => {
    const left = airStrafe(0, 300, 60, HNS, 1);
    expect(left).toMatchObject({ left: true, right: false, forward: false });
    expect(left.yaw).toBeCloseTo(0);
    const right = airStrafe(0, 300, -60, HNS, 1);
    expect(right).toMatchObject({ left: false, right: true });
  });
  it('zigzags by the wobble side when already on course', () => {
    expect(airStrafe(0, 300, 0, HNS, 1).left).toBe(true);
    expect(airStrafe(0, 300, 0, HNS, -1).right).toBe(true);
  });
  it('falls back to forward with no speed to strafe off', () => {
    expect(airStrafe(0, STRAFE.minSpeed - 1, 45, HNS, 1)).toEqual({ yaw: 45, forward: true, left: false, right: false });
  });
});

// The sign check the derivation can get wrong: run the real controller in the air.
describe('airStrafe on a real PlayerController', () => {
  const airborne = (vx: number, vz: number): PlayerController => {
    const c = new PlayerController(new World(), { ...DEFAULT_SETTINGS }, vec3(0, 1000, 0));
    c.velocity.x = vx;
    c.velocity.z = vz;
    return c;
  };
  const flat = (c: PlayerController): number => Math.hypot(c.velocity.x, c.velocity.z);

  it('holding D while looking along the velocity swings the heading right (yaw falls)', () => {
    const c = airborne(0, -300);
    c.yaw = 0;
    c.input.right = true;
    c.tick(TICK);
    expect(yawToward(c.velocity)).toBeLessThan(0);
  });

  it('swings a 300 u/s heading 90 degrees left within half a second without losing speed', () => {
    const c = airborne(0, -300);
    const target = 90;
    let t = 0;
    for (; t < 0.5 && Math.abs(angleDiff(target, yawToward(c.velocity))) > 5; t += TICK) {
      const k = airStrafe(yawToward(c.velocity), flat(c), target, HNS, 1);
      c.yaw = k.yaw;
      c.input.forward = k.forward;
      c.input.left = k.left;
      c.input.right = k.right;
      c.tick(TICK);
    }
    expect(Math.abs(angleDiff(target, yawToward(c.velocity)))).toBeLessThanOrEqual(5);
    expect(flat(c)).toBeGreaterThanOrEqual(300);
  });

  it('gains speed on a straight line by zigzagging', () => {
    const c = airborne(0, -260);
    let wobble: 1 | -1 = 1;
    for (let i = 0; i < 64; i++) {
      if (i % Math.round(STRAFE.wobblePeriod / TICK) === 0) wobble = wobble === 1 ? -1 : 1;
      const k = airStrafe(yawToward(c.velocity), flat(c), 0, HNS, wobble);
      c.yaw = k.yaw;
      c.input.left = k.left;
      c.input.right = k.right;
      c.tick(TICK);
    }
    expect(flat(c)).toBeGreaterThan(300);
    expect(Math.abs(angleDiff(0, yawToward(c.velocity)))).toBeLessThan(30);
  });
});
