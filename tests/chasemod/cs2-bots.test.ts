// Runs only where the local CS2 import exists (the assets are not committed).
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, PlayerController, World, vec3 } from '@unsurf/cs-movement';
import { indexedTrace } from '../../src/chasemod/brush-index';
import { SPAWN } from '../../src/chasemod/chasemod.config';
import { buildNavGraph, distancesFrom, nearestNode } from '../../src/chasemod/nav-grid';
import { freeSlots, pickTSpawn } from '../../src/chasemod/spawns';
import { decodeCs2Collision } from '../../src/map/cs2/cs2.collision';
import type { Cs2Collision } from '../../src/map/cs2/cs2.types';
import { botWorld, makeBot, perceive, run } from './bot-sim';

const [DATA] = Object.values(
  import.meta.glob<Cs2Collision>('../../maps/jukecity-cs2/collision.json', { eager: true, import: 'default' }),
);

describe.skipIf(!DATA)('bots on the jukecity CS2 map', () => {
  const load = () => {
    const map = decodeCs2Collision(DATA);
    const world = new World();
    world.solids.push(...map.solids);
    world.ladders.push(...map.ladders);
    const started = performance.now();
    const nav = buildNavGraph(indexedTrace(map.solids), [map.spawn], map.ladders);
    return { map, world, nav, buildMs: performance.now() - started };
  };
  const { map, world, nav, buildMs } = load();

  it('builds the walk grid fast enough for match start', () => {
    expect(buildMs).toBeLessThan(2000);
    expect(nav.nodes.length).toBeGreaterThan(5000);
    expect(nav.ladderEnds.filter((e) => e !== null).length).toBeGreaterThanOrEqual(20);
  });

  it('spawns the Ts in their own area, seated without stacking', () => {
    const t = pickTSpawn(world, nav, map.spawn, 10);
    const start = nearestNode(nav, map.spawn);
    const end = nearestNode(nav, t);
    expect(start && end).toBeTruthy();
    const path = start && end ? distancesFrom(nav, start.id)[end.id] : 0;
    expect(Math.hypot(t.x - map.spawn.x, t.z - map.spawn.z)).toBeGreaterThanOrEqual(SPAWN.tMinStraight);
    expect(path).toBeGreaterThanOrEqual(SPAWN.tMinPath);
    expect(freeSlots(world, t, 10)).toHaveLength(10);
  });

  it('a CT climbs every usable ladder and reaches a T standing on its ledge', () => {
    const failed: number[] = [];
    nav.ladderEnds.forEach((e, i) => {
      const ladder = map.ladders[i];
      if (e === null || ladder === undefined) return;
      const ct = makeBot(world, vec3(e.foot.x, e.foot.y + 1, e.foot.z), 'ct');
      const f = ladder.facing;
      // Stand the T a little further onto the ledge, or on the top point if the ledge is narrow.
      const back = vec3(e.top.x - f.x * 64, e.top.y + 1, e.top.z - f.z * 64);
      const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, world.isPositionFree(back, vec3(-16, 0, -16), vec3(16, 72, 16)) ? back : vec3(e.top.x, e.top.y + 1, e.top.z));
      for (let k = 0; k < 32; k++) t.tick(1 / 128);
      if (Math.abs(t.origin.y - e.top.y) > 20) t.origin = vec3(e.top.x, e.top.y + 1, e.top.z);
      const time = run(ct, () => [perceive('t', 't', t)], botWorld(world, nav), 12, () =>
        ct.c.onGround && Math.abs(ct.c.origin.y - t.origin.y) < 20 && Math.hypot(ct.c.origin.x - t.origin.x, ct.c.origin.z - t.origin.z) < 96,
      );
      if (time >= 12) failed.push(i);
    });
    expect(failed).toEqual([]);
  });

  it('a CT runs from its spawn to the T spawn', () => {
    const tSpawn = pickTSpawn(world, nav, map.spawn, 6);
    const ct = makeBot(world, map.spawn, 'ct');
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(tSpawn.x, tSpawn.y + 2, tSpawn.z));
    const time = run(ct, () => [perceive('t', 't', t)], botWorld(world, nav), 20, () =>
      Math.hypot(ct.c.origin.x - t.origin.x, ct.c.origin.z - t.origin.z) < 96,
    );
    expect(time).toBeLessThan(20);
  });
});
