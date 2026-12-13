// cs2 cases run only where the local, gitignored CS2 import exists.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  HULL_HALF_WIDTH,
  HULL_STAND_HEIGHT,
  PlayerController,
  STANDABLE_NORMAL,
  World,
  traceBox,
  vec3,
} from '@unsurf/cs-movement';
import { classifyBrush } from '../../src/map/cs2/cs2-paint';
import { availableMaps, loadMap, resolveMapsDir } from '../../src/map/load-map';
import type { MapData } from '../../src/map/map.types';

/** Collision brushes emitted by the web game's MapBuilder.build(). */
const LEGACY_BRUSH_COUNT = 139;
const LEGACY_LADDER_COUNT = 5;
const TICK = 1 / 128;
const LAND_TICKS = 2 * 128;

const mins = vec3(-HULL_HALF_WIDTH, 0, -HULL_HALF_WIDTH);
const maxs = vec3(HULL_HALF_WIDTH, HULL_STAND_HEIGHT, HULL_HALF_WIDTH);

function worldOf(map: MapData): World {
  const world = new World();
  world.solids.push(...map.brushes.map((b) => b.brush));
  world.ladders.push(...map.ladders);
  return world;
}

describe.each(availableMaps())('map %s', (id) => {
  it('has a free spawn', async () => {
    const map = await loadMap(id);
    const solids = map.brushes.map((b) => b.brush);
    expect(traceBox(map.spawn, map.spawn, mins, maxs, solids).startSolid).toBe(false);
  });

  it('drops a player at spawn onto ground within 2 s', async () => {
    const map = await loadMap(id);
    const player = new PlayerController(worldOf(map), DEFAULT_SETTINGS, map.spawn);
    let ticks = 0;
    while (!player.onGround && ticks < LAND_TICKS) {
      player.tick(TICK);
      ticks++;
    }
    expect(player.onGround).toBe(true);
  });

  it('paints every brush with a valid colour', async () => {
    const map = await loadMap(id);
    for (const { color } of map.brushes) {
      expect(Number.isInteger(color) && color >= 0 && color <= 0xffffff).toBe(true);
    }
  });
});

describe('legacy map', () => {
  it('matches the web game MapBuilder brush and ladder counts', async () => {
    const map = await loadMap('legacy');
    expect(map.brushes).toHaveLength(LEGACY_BRUSH_COUNT);
    expect(map.ladders).toHaveLength(LEGACY_LADDER_COUNT);
  });

  it('has surf-steep planes', async () => {
    const map = await loadMap('legacy');
    const surfTops = map.brushes.filter(({ brush }) =>
      brush.planes.some((p) => p.normal.y > 0.1 && p.normal.y < STANDABLE_NORMAL),
    );
    expect(surfTops).toHaveLength(7);
  });
});

describe('availableMaps', () => {
  it('lists only legacy when the maps folder has no CS2 import', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cs-tui-maps-'));
    try {
      expect(availableMaps(dir)).toEqual(['legacy']);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it('resolves a relative maps dir against the package root, not cwd', () => {
    const dir = resolveMapsDir('maps');
    expect(isAbsolute(dir)).toBe(true);
    // The repo root is two levels above this test, whatever the clone is called.
    expect(dir).toBe(resolve(fileURLToPath(new URL('../..', import.meta.url)), 'maps'));
  });
});

describe.skipIf(!availableMaps().includes('cs2'))('cs2 paint', () => {
  it('finds every surface kind and varied colours', async () => {
    const map = await loadMap('cs2');
    const kinds = new Set(map.brushes.map(({ brush }) => classifyBrush(brush, map.spawn)));
    expect(kinds).toEqual(new Set(['floor', 'roof', 'wall', 'surf']));
    expect(new Set(map.brushes.map((b) => b.color)).size).toBeGreaterThan(50);
  });
});
