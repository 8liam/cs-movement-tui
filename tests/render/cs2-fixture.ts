// Shared by scripts/bench-render and scripts/preview-render: loads the local CS2 map as painted brushes.
import { existsSync, readFileSync } from 'node:fs';
import { EYE_STAND } from '@unsurf/cs-movement';
import { decodeCs2Collision } from '../../src/map/cs2/cs2.collision';
import type { Cs2Collision } from '../../src/map/cs2/cs2.types';
import type { PaintedBrush, ViewCamera } from '../../src/render/render.types';

export const CS2_COLLISION_PATH = new URL('../../maps/jukecity-cs2/collision.json', import.meta.url);

/** One stand-in colour, so only the renderer's shading shows; the map layer picks real colours. */
const BRUSH_COLOR = 0xb4ac9c;

export interface Cs2Fixture {
  readonly brushes: PaintedBrush[];
  readonly spawnCamera: (yaw: number, pitch: number) => ViewCamera;
  /** A high, wide view down across the map from above spawn. */
  readonly overviewCamera: (yaw: number) => ViewCamera;
}

/** The map, or null with a message printed when the gitignored file is missing. */
export function loadCs2Fixture(): Cs2Fixture | null {
  if (!existsSync(CS2_COLLISION_PATH)) {
    console.log(`skip: ${CS2_COLLISION_PATH.pathname} not found (local only, gitignored)`);
    return null;
  }
  // Local dev file written by the web game's importer; decodeCs2Collision is the shape check.
  const data = JSON.parse(readFileSync(CS2_COLLISION_PATH, 'utf8')) as Cs2Collision;
  const world = decodeCs2Collision(data);
  const brushes = world.solids.map((brush) => ({ brush, color: BRUSH_COLOR }));
  const { x, y, z } = world.spawn;
  return {
    brushes,
    spawnCamera: (yaw, pitch) => ({ position: { x, y: y + EYE_STAND, z }, yaw, pitch, fov: 90 }),
    overviewCamera: (yaw) => ({ position: { x, y: y + OVERVIEW_HEIGHT, z }, yaw, pitch: OVERVIEW_PITCH, fov: 90 }),
  };
}

const OVERVIEW_HEIGHT = 1500;
const OVERVIEW_PITCH = -35;

export const SKY = 0x8fb4d8;
export const FOG = { color: SKY, near: 600, far: 3000 } as const;
