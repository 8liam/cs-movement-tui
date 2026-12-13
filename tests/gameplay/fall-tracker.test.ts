import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, PlayerController, World, brushFromAABB, vec3 } from '@unsurf/cs-movement';
import { fallDamageFor } from '../../src/gameplay/fallDamage';
import { FallTracker } from '../../src/gameplay/fallTracker';

const TICK = 1 / DEFAULT_SETTINGS.tickRate;

/** Drop a standing hull from `height` onto a floor; returns the damage on landing. */
function drop(height: number, inWater = false): number {
  const world = new World();
  world.solids.push(brushFromAABB(vec3(-256, -16, -256), vec3(256, 0, 256)));
  const c = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(0, height, 0));
  const fall = new FallTracker();
  for (let i = 0; i < 1000; i++) {
    fall.before(c);
    c.tick(TICK);
    const damage = fall.after(c, inWater);
    if (c.onGround) return damage;
  }
  throw new Error('never landed');
}

describe('FallTracker', () => {
  it('takes no damage from a short drop', () => {
    expect(drop(128)).toBe(0);
  });

  it('hurts on a long drop by the CS:GO formula', () => {
    const damage = drop(400);
    // 400u: about 800 u/s at impact, about 51 damage.
    expect(damage).toBeGreaterThan(40);
    expect(damage).toBeLessThan(60);
    expect(damage).toBeCloseTo(fallDamageFor(Math.sqrt(2 * 800 * 400)), -1);
  });

  it('kills on a very long drop', () => {
    expect(drop(2000)).toBe(100);
  });

  it('forgives a landing in water', () => {
    expect(drop(400, true)).toBe(0);
  });

  it('forgives the fall up to a ladder touch, not after it', () => {
    const fall = new FallTracker();
    const air = { onGround: false, velocity: { y: -900 }, onLadder: null, surfing: false };
    fall.before(air);
    fall.after({ ...air, onLadder: {} }, false);
    fall.before({ ...air, velocity: { y: -300 } });
    expect(fall.after({ ...air, onGround: true }, false)).toBe(0);
  });
});
