import { describe, expect, it } from 'vitest';
import { vec3 } from '@unsurf/cs-movement';
import { indexedTrace } from '../../src/chasemod/brush-index';
import { SPAWN } from '../../src/chasemod/chasemod.config';
import { buildNavGraph } from '../../src/chasemod/nav-grid';
import { freeSlots, isSeparated, pickTSpawn, spawnScore, spawnSlots } from '../../src/chasemod/spawns';
import { arena } from './bot-sim';

describe('spawn slots', () => {
  it('never overlaps two hulls', () => {
    const { world, start } = arena();
    const slots = freeSlots(world, start, 10);
    expect(slots).toHaveLength(10);
    for (const a of slots) for (const b of slots) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(32);
  });
  it('stacks only what does not fit', () => {
    const { world } = arena();
    // Wedged between the wall and nothing else: still seats everyone.
    expect(spawnSlots(world, vec3(0, 0, 200), 3)).toHaveLength(3);
  });
});

describe('T spawn choice', () => {
  const ct = vec3(0, 0, 0);
  it('requires distance by path and by line, on the CT floor', () => {
    expect(isSeparated({ pos: vec3(1200, 0, 0), path: 1600, straight: 1200 }, ct)).toBe(true);
    expect(isSeparated({ pos: vec3(300, 0, 0), path: 1600, straight: 300 }, ct)).toBe(false);
    expect(isSeparated({ pos: vec3(1200, 0, 0), path: SPAWN.tMinPath - 1, straight: 1200 }, ct)).toBe(false);
    expect(isSeparated({ pos: vec3(1200, 600, 0), path: 1600, straight: 1200 }, ct)).toBe(false);
  });
  it('prefers the target path length and level ground', () => {
    const near = spawnScore({ pos: vec3(0, 0, 0), path: SPAWN.tTargetPath, straight: 1000 }, ct);
    const far = spawnScore({ pos: vec3(0, 0, 0), path: SPAWN.tTargetPath + 800, straight: 1000 }, ct);
    const high = spawnScore({ pos: vec3(0, 100, 0), path: SPAWN.tTargetPath, straight: 1000 }, ct);
    expect(near).toBeLessThan(far);
    expect(near).toBeLessThan(high);
  });
  it('puts the Ts in a separate area from the CTs, with room for everyone', () => {
    const { world, start } = arena();
    const nav = buildNavGraph(indexedTrace(world.solids), [start], world.ladders);
    const t = pickTSpawn(world, nav, start, 6);
    expect(Math.hypot(t.x - start.x, t.z - start.z)).toBeGreaterThanOrEqual(SPAWN.tMinStraight);
    expect(Math.abs(t.y - start.y)).toBeLessThanOrEqual(SPAWN.tMaxRise);
    expect(freeSlots(world, t, 6)).toHaveLength(6);
  });
});
