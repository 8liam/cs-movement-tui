// Pure collision decoding (no Three.js), shared with tests.
import { HULL_HALF_WIDTH, HULL_STAND_HEIGHT, traceBox, vec3 } from '@unsurf/cs-movement';
import type { Cs2Collision, Cs2World } from './cs2.types';

const v3 = ([x, y, z]: [number, number, number]) => vec3(x, y, z);

export function decodeCs2Collision(data: Cs2Collision): Cs2World {
  const solids = data.brushes.map((b) => ({
    planes: b.planes.map(([x, y, z, dist]) => ({ normal: vec3(x, y, z), dist })),
    min: v3(b.min),
    max: v3(b.max),
  }));
  const ladders = data.ladders.map((l) => ({
    planes: [
      { normal: vec3(1, 0, 0), dist: l.max[0] },
      { normal: vec3(-1, 0, 0), dist: -l.min[0] },
      { normal: vec3(0, 1, 0), dist: l.max[1] },
      { normal: vec3(0, -1, 0), dist: -l.min[1] },
      { normal: vec3(0, 0, 1), dist: l.max[2] },
      { normal: vec3(0, 0, -1), dist: -l.min[2] },
    ],
    min: v3(l.min),
    max: v3(l.max),
    facing: v3(l.facing),
  }));

  const mins = vec3(-HULL_HALF_WIDTH, 0, -HULL_HALF_WIDTH);
  const maxs = vec3(HULL_HALF_WIDTH, HULL_STAND_HEIGHT, HULL_HALF_WIDTH);
  const spawn = data.spawns
    .flatMap(([x, y, z]) => data.spawnLifts.map((lift) => vec3(x, y + lift, z)))
    .find((p) => !traceBox(p, p, mins, maxs, solids).startSolid);
  if (!spawn) throw new Error('No free spawn point in the CS2 map collision.');

  return { solids, ladders, water: data.water.map((w) => ({ min: v3(w.min), max: v3(w.max) })), spawn, sun: data.sun, lightmapScale: data.lightmapScale };
}
