// Loads a map by id: the built-in legacy map, or the local CS2 import.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CS2_MAP } from './cs2/cs2.config';
import { decodeCs2Collision } from './cs2/cs2.collision';
import { loadMapMesh } from '../map-mesh/load-map-mesh';
import { MAP_MESH_FILE } from '../map-mesh/map-mesh.config';
import { paintCs2Brushes } from './cs2/cs2-paint';
import type { Cs2Collision } from './cs2/cs2.types';
import { buildLegacyMap } from './legacy/legacy-map';
import { CS2_FILES, MAPS_DIR } from './map.config';
import type { MapData, MapId } from './map.types';

export interface LoadMapOptions {
  /** Folder holding map imports. Default: env CS_TUI_MAPS_DIR, else <package root>/maps. Relative paths resolve against the package root. */
  readonly mapsDir?: string;
}

const PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function resolveMapsDir(mapsDir?: string): string {
  return resolve(PACKAGE_ROOT, mapsDir || process.env[MAPS_DIR.env] || MAPS_DIR.defaultSubdir);
}

function cs2CollisionPath(mapsDir?: string): string {
  return join(resolveMapsDir(mapsDir), CS2_FILES.dir, CS2_FILES.collision);
}

export function availableMaps(mapsDir?: string): MapId[] {
  return existsSync(cs2CollisionPath(mapsDir)) ? ['legacy', 'cs2'] : ['legacy'];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNumArray = (v: unknown, len?: number): boolean =>
  Array.isArray(v) && (len === undefined || v.length === len) && v.every((n) => typeof n === 'number');
const isBounds = (v: unknown): boolean => isRecord(v) && isNumArray(v.min, 3) && isNumArray(v.max, 3);

/** Shape check for collision.json before it is trusted as Cs2Collision. */
export function isCs2Collision(v: unknown): v is Cs2Collision {
  if (!isRecord(v) || !isRecord(v.sun)) return false;
  const { spawns, spawnLifts, brushes, ladders, water, sun, lightmapScale } = v;
  return (
    Array.isArray(spawns) && spawns.every((s) => isNumArray(s, 3)) &&
    isNumArray(spawnLifts) &&
    Array.isArray(brushes) &&
    brushes.every((b) => isBounds(b) && isRecord(b) && Array.isArray(b.planes) && b.planes.every((p) => isNumArray(p, 4))) &&
    Array.isArray(ladders) && ladders.every((l) => isBounds(l) && isRecord(l) && isNumArray(l.facing, 3)) &&
    Array.isArray(water) && water.every(isBounds) &&
    isNumArray(sun.direction, 3) && isNumArray(sun.color, 3) && typeof sun.brightness === 'number' &&
    typeof lightmapScale === 'number'
  );
}

async function loadCs2(mapsDir?: string): Promise<MapData> {
  const path = cs2CollisionPath(mapsDir);
  const raw: unknown = JSON.parse(await readFile(path, 'utf8'));
  if (!isCs2Collision(raw)) throw new Error(`Malformed CS2 collision file: ${path}`);
  const world = decodeCs2Collision(raw);
  const meshPath = join(resolveMapsDir(mapsDir), CS2_FILES.dir, MAP_MESH_FILE.name);
  const mesh = existsSync(meshPath) ? await loadMapMesh(meshPath) : undefined;
  return {
    id: 'cs2',
    brushes: paintCs2Brushes(world.solids, world.spawn),
    ladders: world.ladders,
    water: world.water,
    spawn: world.spawn,
    sky: CS2_MAP.sky,
    ...(mesh === undefined ? {} : { mesh }),
  };
}

export async function loadMap(id: MapId, options: LoadMapOptions = {}): Promise<MapData> {
  switch (id) {
    case 'legacy':
      return buildLegacyMap();
    case 'cs2':
      return loadCs2(options.mapsDir);
  }
}
