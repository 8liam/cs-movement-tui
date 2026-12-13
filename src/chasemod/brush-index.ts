import { traceBox, type Brush, type TraceResult, type Vec3 } from '@unsurf/cs-movement';
import { NAV } from './chasemod.config';

/** Box sweep with the same semantics as `World.trace`. */
export type HullTrace = (start: Vec3, end: Vec3, mins: Vec3, maxs: Vec3) => TraceResult;

/**
 * `World.trace` tests every brush on every call. The nav build runs tens of
 * thousands of short sweeps, so bucket the brushes on an xz grid and hand the
 * library's own `traceBox` only the ones near the sweep.
 */
export function indexedTrace(solids: readonly Brush[]): HullTrace {
  const size = NAV.brushBucket;
  const buckets = new Map<string, number[]>();
  const key = (bx: number, bz: number): string => `${bx},${bz}`;
  solids.forEach((b, i) => {
    for (let bx = Math.floor(b.min.x / size); bx <= Math.floor(b.max.x / size); bx++) {
      for (let bz = Math.floor(b.min.z / size); bz <= Math.floor(b.max.z / size); bz++) {
        const k = key(bx, bz);
        const list = buckets.get(k);
        if (list === undefined) buckets.set(k, [i]);
        else list.push(i);
      }
    }
  });
  const stamp = new Uint32Array(solids.length);
  let epoch = 0;
  const near: Brush[] = [];
  return (start, end, mins, maxs) => {
    epoch++;
    near.length = 0;
    const x0 = Math.floor((Math.min(start.x, end.x) + mins.x - 1) / size);
    const x1 = Math.floor((Math.max(start.x, end.x) + maxs.x + 1) / size);
    const z0 = Math.floor((Math.min(start.z, end.z) + mins.z - 1) / size);
    const z1 = Math.floor((Math.max(start.z, end.z) + maxs.z + 1) / size);
    for (let bx = x0; bx <= x1; bx++) {
      for (let bz = z0; bz <= z1; bz++) {
        const list = buckets.get(key(bx, bz));
        if (list === undefined) continue;
        for (const i of list) {
          if (stamp[i] === epoch) continue;
          stamp[i] = epoch;
          const b = solids[i];
          if (b !== undefined) near.push(b);
        }
      }
    }
    return traceBox(start, end, mins, maxs, near);
  };
}
