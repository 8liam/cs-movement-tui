import type { Brush, LadderVolume, Vec3 } from '@unsurf/cs-movement';

type Triple = [number, number, number];
type Bounds = { min: Triple; max: Triple };

export type Cs2Sun = {
  /** Unit vector towards the sun. */
  direction: Triple;
  /** sRGB, 0..1. */
  color: Triple;
  brightness: number;
};

/** Shape of collision.json, written by the web game's scripts/cs2-import.mjs. */
export type Cs2Collision = {
  spawns: Triple[];
  spawnLifts: number[];
  brushes: Array<Bounds & { planes: Array<[number, number, number, number]> }>;
  ladders: Array<Bounds & { facing: Triple }>;
  water: Bounds[];
  sun: Cs2Sun;
  /** Linear multiplier undoing the 8-bit lightmap encoding. */
  lightmapScale: number;
};

export type Cs2World = {
  solids: Brush[];
  ladders: LadderVolume[];
  water: Array<{ min: Vec3; max: Vec3 }>;
  spawn: Vec3;
  sun: Cs2Sun;
  lightmapScale: number;
};
