import { describe, expect, it } from 'vitest';
import { World, brushFromAABB, vec3 } from '@unsurf/cs-movement';
import { createGamemodeWorld } from '../../src/chasemod/trace-adapter';
import { createGamemodeState, addPlayer, step, GRENADE_PHYSICS, ROUND_CONFIG } from '../../src/gamemode';
import type { StepInputs } from '../../src/gamemode';

function boxWorld(): World {
  const world = new World();
  // Floor top at y=0, wall face at x=100.
  world.solids.push(brushFromAABB(vec3(-1000, -32, -1000), vec3(1000, 0, 1000)));
  world.solids.push(brushFromAABB(vec3(100, 0, -1000), vec3(132, 400, 1000)));
  return world;
}

describe('gamemode trace adapter', () => {
  const gm = createGamemodeWorld(boxWorld());

  it('returns a clean miss in open air', () => {
    expect(gm.trace({ x: 0, y: 50, z: 0 }, { x: 50, y: 50, z: 0 })).toEqual({ fraction: 1, normal: null });
  });

  it('stops at a wall with the outward normal', () => {
    const hit = gm.trace({ x: 0, y: 50, z: 0 }, { x: 200, y: 50, z: 0 });
    expect(hit.fraction).toBeGreaterThan(0.45);
    expect(hit.fraction).toBeLessThan(0.55);
    expect(hit.normal).not.toBeNull();
    expect(hit.normal?.x).toBeCloseTo(-1);
  });

  it('hits the floor with an upward normal', () => {
    const hit = gm.trace({ x: 0, y: 50, z: 0 }, { x: 0, y: -50, z: 0 });
    expect(hit.fraction).toBeCloseTo(0.5, 1);
    expect(hit.normal?.y).toBeCloseTo(1);
  });

  it('keeps line of sight from a grenade resting on the floor', () => {
    const resting = { x: 0, y: GRENADE_PHYSICS.surfaceEpsilon, z: 0 };
    expect(gm.trace(resting, { x: 40, y: 64, z: 40 }).fraction).toBe(1);
  });

  it('copies the normal so later traces cannot change it', () => {
    const first = gm.trace({ x: 0, y: 50, z: 0 }, { x: 200, y: 50, z: 0 });
    gm.trace({ x: 0, y: 50, z: 0 }, { x: 0, y: -50, z: 0 });
    expect(first.normal?.x).toBeCloseTo(-1);
  });

  it('bounces a thrown grenade off the wall and lands it on the floor', () => {
    let s = addPlayer(addPlayer(createGamemodeState(), 'ct1'), 't1');
    const dt = 1 / 64;
    const pose = (x: number) => ({ origin: { x, y: 0, z: 0 }, eye: { x, y: 64, z: 0 }, forward: { x: 1, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 } });
    const base: StepInputs = { ct1: pose(-500), t1: pose(0) };
    const ticks = Math.ceil((ROUND_CONFIG.ctFreezeTime + 0.1) / dt);
    for (let i = 0; i < ticks; i++) s = step(s, dt, base, gm).state;
    expect(s.phase.kind).toBe('active');
    const thrown = step(s, dt, { ...base, t1: { ...pose(0), throw: 'decoy' } }, gm);
    s = thrown.state;
    let bounced = false;
    let rested = false;
    for (let i = 0; i < 64 * 3; i++) {
      const r = step(s, dt, base, gm);
      s = r.state;
      for (const e of r.events) {
        if (e.type === 'grenadeBounced') bounced = true;
        if (e.type === 'grenadeRested') {
          rested = true;
          expect(e.pos.x).toBeLessThan(100);
          expect(e.pos.y).toBeGreaterThanOrEqual(0);
        }
      }
      if (rested) break;
    }
    expect(bounced).toBe(true);
    expect(rested).toBe(true);
  });
});
