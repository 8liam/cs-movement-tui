import { describe, expect, it } from 'vitest';
import { World, brushFromAABB, vec3 } from '@unsurf/cs-movement';
import { findKnifeTarget, rayBox } from '../../src/chasemod/knife-hit';
import { createGamemodeWorld } from '../../src/chasemod/trace-adapter';
import { KNIFE_HIT } from '../../src/chasemod/chasemod.config';
import type { KnifeTarget } from '../../src/chasemod/chasemod.types';

const open = () => ({ fraction: 1 });
const eye = { x: 0, y: 64, z: 0 };
const ahead = { x: 0, y: 0, z: -1 };
const target = (id: string, x: number, z: number, height: number = KNIFE_HIT.standHeight): KnifeTarget => ({
  id,
  origin: { x, y: 0, z },
  height,
});

describe('rayBox', () => {
  it('measures entry distance', () => {
    expect(rayBox({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 10, y: -1, z: -1 }, { x: 12, y: 1, z: 1 })).toBeCloseTo(10);
  });
  it('misses a box beside the ray', () => {
    expect(rayBox({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 10, y: 5, z: -1 }, { x: 12, y: 6, z: 1 })).toBeNull();
  });
});

describe('findKnifeTarget', () => {
  it('hits a T straight ahead within reach', () => {
    expect(findKnifeTarget(eye, ahead, [target('t1', 0, -60)], open)?.id).toBe('t1');
  });

  it('misses a T behind the swing', () => {
    expect(findKnifeTarget(eye, ahead, [target('t1', 0, 60)], open)).toBeNull();
  });

  it('misses a T out of reach', () => {
    expect(findKnifeTarget(eye, ahead, [target('t1', 0, -(KNIFE_HIT.reach + 40))], open)).toBeNull();
  });

  it('forgives a near miss inside the cone', () => {
    // Ray passes beside the hull; its axis is ~19 degrees off.
    expect(findKnifeTarget(eye, ahead, [target('t1', 24, -70)], open)?.id).toBe('t1');
  });

  it('picks the nearest of two targets', () => {
    const hit = findKnifeTarget(eye, ahead, [target('far', 0, -80), target('near', 0, -40)], open);
    expect(hit?.id).toBe('near');
  });

  it('cannot swing over a ducked T when aiming high', () => {
    const high = { x: 0, y: 0.6, z: -0.8 };
    expect(findKnifeTarget(eye, high, [target('t1', 0, -70, KNIFE_HIT.duckHeight)], open, KNIFE_HIT.reach, 5)).toBeNull();
  });

  it('is blocked by a wall between attacker and target', () => {
    const world = new World();
    world.solids.push(brushFromAABB(vec3(-100, 0, -34), vec3(100, 200, -30)));
    const gm = createGamemodeWorld(world);
    expect(findKnifeTarget(eye, ahead, [target('t1', 0, -60)], (a, b) => gm.trace(a, b))).toBeNull();
  });
});
