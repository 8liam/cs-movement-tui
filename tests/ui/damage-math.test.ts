import { describe, expect, it } from 'vitest';
import { viewForward } from '../../src/chasemod/bot-brain';
import { DAMAGE_ARC, DAMAGE_VIGNETTE, HEALTH_FX } from '../../src/ui/DamageHud.config';
import { fadeAt, indicatorAngle, isLowHealth, sourceAngle, vignettePeak } from '../../src/ui/damage-math';

const ORIGIN = { x: 0, z: 0 };

/** A point `dist` units along the view's forward (ahead) or right (strafe) axis, built from the game's own forward vector. */
function along(yaw: number, ahead: number, right: number): { x: number; z: number } {
  const f = viewForward(yaw, 0);
  // Right is forward turned 90 degrees clockwise seen from above (y up): (-f.z, f.x).
  const r = { x: -f.z, z: f.x };
  return { x: f.x * ahead + r.x * right, z: f.z * ahead + r.z * right };
}

describe('indicatorAngle', () => {
  for (const yaw of [0, 37, 90, -135, 180, 270]) {
    it(`points ahead, right, behind and left at yaw ${yaw}`, () => {
      expect(indicatorAngle(yaw, ORIGIN, along(yaw, 100, 0))).toBeCloseTo(0, 6);
      expect(indicatorAngle(yaw, ORIGIN, along(yaw, 0, 100))).toBeCloseTo(90, 6);
      expect(Math.abs(indicatorAngle(yaw, ORIGIN, along(yaw, -100, 0)))).toBeCloseTo(180, 6);
      expect(indicatorAngle(yaw, ORIGIN, along(yaw, 0, -100))).toBeCloseTo(-90, 6);
      expect(indicatorAngle(yaw, ORIGIN, along(yaw, 50, 50))).toBeCloseTo(45, 6);
    });
  }

  it('matches the camera: at yaw 0 the view looks down -z and +x is on the right', () => {
    expect(indicatorAngle(0, ORIGIN, { x: 0, z: -10 })).toBeCloseTo(0, 6);
    expect(indicatorAngle(0, ORIGIN, { x: 10, z: 0 })).toBeCloseTo(90, 6);
  });

  it('is relative to the viewer position', () => {
    const viewer = { x: 500, z: -300 };
    const target = { x: viewer.x + 10, z: viewer.z };
    expect(indicatorAngle(0, viewer, target)).toBeCloseTo(90, 6);
  });

  it('turning toward the attacker swings the arc back to the top', () => {
    const attacker = along(0, 0, 100);
    const before = indicatorAngle(0, ORIGIN, attacker);
    // Yaw grows to the left (rotation.y), so a right turn lowers it.
    const after = indicatorAngle(-90, ORIGIN, attacker);
    expect(before).toBeCloseTo(90, 6);
    expect(after).toBeCloseTo(0, 6);
  });

  it('returns 0 for an attacker on top of the player', () => {
    expect(indicatorAngle(45, ORIGIN, ORIGIN)).toBe(0);
  });
});

describe('sourceAngle', () => {
  it('points falls straight down', () => {
    expect(sourceAngle({ kind: 'fall' }, 123, ORIGIN)).toBe(DAMAGE_ARC.fallAngle);
  });
  it('uses the attacker position otherwise', () => {
    expect(sourceAngle({ kind: 'attacker', position: along(10, 0, -40) }, 10, ORIGIN)).toBeCloseTo(-90, 6);
  });
});

describe('vignettePeak', () => {
  it('is 0 for no damage', () => {
    expect(vignettePeak(0)).toBe(0);
    expect(vignettePeak(-5)).toBe(0);
    expect(vignettePeak(Number.NaN)).toBe(0);
  });
  it('starts at the floor so a scrape still reads', () => {
    expect(vignettePeak(1)).toBeGreaterThanOrEqual(DAMAGE_VIGNETTE.minPeak);
    expect(vignettePeak(1)).toBeLessThan(DAMAGE_VIGNETTE.minPeak + 0.05);
  });
  it('grows with damage and caps at 1', () => {
    expect(vignettePeak(10)).toBeLessThan(vignettePeak(30));
    expect(vignettePeak(DAMAGE_VIGNETTE.fullAt)).toBeCloseTo(1, 6);
    expect(vignettePeak(DAMAGE_VIGNETTE.fullAt * 3)).toBe(1);
  });
  it('a knife hit (50) is full strength', () => {
    expect(vignettePeak(50)).toBe(1);
  });
});

describe('fadeAt', () => {
  it('is at peak on the frame of the hit and through the hold', () => {
    expect(fadeAt(0.8, 0, 0.1, 0.5)).toBe(0.8);
    expect(fadeAt(0.8, 0.1, 0.1, 0.5)).toBe(0.8);
  });
  it('fades linearly, then stays at 0', () => {
    expect(fadeAt(0.8, 0.35, 0.1, 0.5)).toBeCloseTo(0.4, 6);
    expect(fadeAt(0.8, 0.6, 0.1, 0.5)).toBe(0);
    expect(fadeAt(0.8, 5, 0.1, 0.5)).toBe(0);
  });
  it('is 0, never NaN, for no peak or an infinite age', () => {
    expect(fadeAt(0, Number.POSITIVE_INFINITY, 0.1, 0.5)).toBe(0);
    expect(fadeAt(0.8, Number.POSITIVE_INFINITY, 0.1, 0.5)).toBe(0);
    expect(fadeAt(0, 0, 0.1, 0.5)).toBe(0);
  });
  it('is visible within 100 ms of any hit', () => {
    expect(fadeAt(vignettePeak(1), 0.1, DAMAGE_VIGNETTE.hold, DAMAGE_VIGNETTE.fade)).toBeGreaterThan(0.3);
  });
});

describe('isLowHealth', () => {
  it('is true below the threshold only while alive', () => {
    expect(isLowHealth(HEALTH_FX.lowHp - 1)).toBe(true);
    expect(isLowHealth(1)).toBe(true);
    expect(isLowHealth(HEALTH_FX.lowHp)).toBe(false);
    expect(isLowHealth(100)).toBe(false);
    expect(isLowHealth(0)).toBe(false);
  });
});
