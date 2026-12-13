import { vec3, type World } from '@unsurf/cs-movement';
import type { GamemodeWorld, TraceHit, Vec3 } from '../gamemode';

const MISS: TraceHit = { fraction: 1, normal: null };

/**
 * The gamemode's point trace on top of the movement world's brush collision,
 * so grenades and flash sight lines see the same walls the player collides with.
 * A zero-size box sweep is a point trace. Results are copied: the gamemode keeps
 * them in plain-data state and the library reuses its vectors.
 */
export function createGamemodeWorld(world: World): GamemodeWorld {
  const zero = vec3(0, 0, 0);
  const start = vec3();
  const end = vec3();
  return {
    trace(from: Vec3, to: Vec3): TraceHit {
      start.x = from.x;
      start.y = from.y;
      start.z = from.z;
      end.x = to.x;
      end.y = to.y;
      end.z = to.z;
      const hit = world.trace(start, end, zero, zero);
      // Starting inside a brush: treat as blocked right away with no normal to bounce off.
      if (hit.startSolid) return { fraction: 0, normal: null };
      if (hit.fraction >= 1 || hit.normal === null) return MISS;
      const n = hit.normal;
      return { fraction: hit.fraction, normal: { x: n.x, y: n.y, z: n.z } };
    },
  };
}
