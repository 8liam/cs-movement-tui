import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadMapMesh } from '../../src/map-mesh/load-map-mesh';
import { decodeMapMesh, encodeMapMesh } from '../../src/map-mesh/map-mesh-file';
import { CS2_BAKE, MAP_MESH_FILE, MATERIAL_FLAGS } from '../../src/map-mesh/map-mesh.config';
import type { TexturedMesh } from '../../src/map-mesh/map-mesh.types';

const ROOT = join(import.meta.dirname, '../..');
const MESH_PATH = join(ROOT, CS2_BAKE.dir, MAP_MESH_FILE.name);
const COLLISION_PATH = join(ROOT, CS2_BAKE.dir, CS2_BAKE.collision);
/** Allowed gap between render and collision extents, in units. */
const TOLERANCE = 64;
/** Brushes thinner than this on some axis are the invisible clip slabs boxing in the map. */
const CLIP_SLAB = 2;

type Box = { min: number[]; max: number[] };
const isBox = (v: unknown): v is Box =>
  typeof v === 'object' && v !== null && 'min' in v && 'max' in v && Array.isArray(v.min) && Array.isArray(v.max);
const brushBoxes = (v: unknown): Box[] => {
  if (typeof v !== 'object' || v === null || !('brushes' in v) || !Array.isArray(v.brushes)) throw new Error('No brushes');
  return v.brushes.filter(isBox);
};

const tiny: TexturedMesh = {
  positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  uvs: Float32Array.from([0, 0, 1, 0, 0, 1]),
  light: Float32Array.from([1, 1, 1, 0.5, 0.5, 0.5, 2, 2, 2]),
  indices: Uint32Array.from([0, 1, 2]),
  triangleMaterials: Uint16Array.from([0]),
  textures: [
    {
      name: 'odd',
      width: 1,
      height: 1,
      rgb: Uint8Array.from([10, 20, 30]),
      alpha: Uint8Array.from([128]),
      flags: MATERIAL_FLAGS.blend | MATERIAL_FLAGS.overlay,
      alphaCutoff: 0,
      opacity: 0.45,
    },
  ],
  bounds: { min: [0, 0, 0], max: [1, 1, 0] },
};

describe('map mesh file', () => {
  it('round-trips through encode and decode', () => {
    // Offset the bytes inside a larger buffer, as Node's readFile pool may.
    const encoded = encodeMapMesh(tiny);
    const shifted = new Uint8Array(encoded.byteLength + 1);
    shifted.set(encoded, 1);
    const decoded = decodeMapMesh(shifted.subarray(1));
    expect(Array.from(decoded.positions)).toEqual(Array.from(tiny.positions));
    expect(Array.from(decoded.light)).toEqual(Array.from(tiny.light));
    expect(Array.from(decoded.indices)).toEqual([0, 1, 2]);
    expect(decoded.textures[0]).toMatchObject({ name: 'odd', width: 1, height: 1, opacity: 0.45 });
    expect(Array.from(decoded.textures[0]?.rgb ?? [])).toEqual([10, 20, 30]);
    expect(Array.from(decoded.textures[0]?.alpha ?? [])).toEqual([128]);
  });

  it('rejects a file without the magic', () => {
    const encoded = encodeMapMesh(tiny);
    encoded[0] = 0;
    expect(() => decodeMapMesh(encoded)).toThrow(/Not a terminal map mesh/);
  });
});

describe.runIf(existsSync(MESH_PATH) && existsSync(COLLISION_PATH))('baked jukecity mesh', () => {
  it('loads with consistent counts', async () => {
    const mesh = await loadMapMesh(MESH_PATH);
    expect(mesh.indices.length / 3).toBeGreaterThan(1000);
    expect(mesh.textures.length).toBeGreaterThan(10);
    expect(mesh.textures.every((t) => t.width <= CS2_BAKE.textureMax && t.height <= CS2_BAKE.textureMax)).toBe(true);
    expect(mesh.light.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
  });

  it('lines up with the collision brushes on every axis (axis transform)', async () => {
    const mesh = await loadMapMesh(MESH_PATH);
    const brushes = brushBoxes(JSON.parse(readFileSync(COLLISION_PATH, 'utf8')));
    // The far and top extents come from solid brushes: the clip slabs boxing the map, including a
    // sky cap at y 1514, sit well past any visible surface. Near extents use every brush.
    const solid = brushes.filter((b) => [0, 1, 2].every((a) => (b.max[a] ?? 0) - (b.min[a] ?? 0) >= CLIP_SLAB));
    for (let a = 0; a < 3; a++) {
      const min = Math.min(...brushes.map((b) => b.min[a] ?? 0));
      const max = Math.max(...solid.map((b) => b.max[a] ?? 0));
      // Per-axis min and max catch swapped axes and sign flips (the extents are asymmetric).
      expect(Math.abs((mesh.bounds.min[a] ?? 0) - min)).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs((mesh.bounds.max[a] ?? 0) - max)).toBeLessThanOrEqual(TOLERANCE);
    }
  });
});
