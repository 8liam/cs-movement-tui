import type { LadderVolume, Vec3 } from '@unsurf/cs-movement';
import type { PaintedBrush } from '../render/render.types';

/** Everything a loaded map hands the game: collision, paint, spawn and water. */
export interface MapData {
  readonly id: MapId;
  readonly brushes: readonly PaintedBrush[];
  readonly ladders: readonly LadderVolume[];
  readonly water: ReadonlyArray<{ readonly min: Vec3; readonly max: Vec3 }>;
  readonly spawn: Vec3;
  readonly sky: number;
}

export const MAP_IDS = ['legacy', 'cs2'] as const;
export type MapId = (typeof MAP_IDS)[number];
