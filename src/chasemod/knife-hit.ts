import type { Vec3 } from '../gamemode';
import { KNIFE_HIT } from './chasemod.config';
import type { KnifeHit, KnifeTarget, PointTrace } from './chasemod.types';
import { DEG } from './geom';

/** Ray vs axis-aligned box (slab test). Distance along the unit ray to entry, or null. */
export function rayBox(origin: Vec3, dir: Vec3, min: Vec3, max: Vec3): number | null {
  let tMin = 0;
  let tMax = Infinity;
  for (const axis of ['x', 'y', 'z'] as const) {
    const o = origin[axis];
    const d = dir[axis];
    if (Math.abs(d) < 1e-9) {
      if (o < min[axis] || o > max[axis]) return null;
      continue;
    }
    let t1 = (min[axis] - o) / d;
    let t2 = (max[axis] - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin;
}

/** Closest point of a box to p. */
function closestOnBox(p: Vec3, min: Vec3, max: Vec3): Vec3 {
  return {
    x: Math.min(Math.max(p.x, min.x), max.x),
    y: Math.min(Math.max(p.y, min.y), max.y),
    z: Math.min(Math.max(p.z, min.z), max.z),
  };
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);

/**
 * Which target a swing from `eye` along unit `forward` hits: the nearest hull
 * the crosshair ray enters within reach, else the nearest hull whose centre
 * axis sits inside the forgiveness cone. A wall between the eye and the hit point
 * blocks it. Returns null on a miss.
 */
export function findKnifeTarget(
  eye: Vec3,
  forward: Vec3,
  targets: readonly KnifeTarget[],
  trace: PointTrace,
  reach: number = KNIFE_HIT.reach,
  coneDeg: number = KNIFE_HIT.coneDeg,
): KnifeHit | null {
  const cosCone = Math.cos(coneDeg * DEG);
  const hw = KNIFE_HIT.hullHalfWidth;
  let best: KnifeHit | null = null;
  for (const t of targets) {
    const min = { x: t.origin.x - hw, y: t.origin.y, z: t.origin.z - hw };
    const max = { x: t.origin.x + hw, y: t.origin.y + t.height, z: t.origin.z + hw };
    let distance: number | null = null;
    let point: Vec3 | null = null;
    const along = rayBox(eye, forward, min, max);
    if (along !== null && along <= reach) {
      distance = along;
      point = { x: eye.x + forward.x * along, y: eye.y + forward.y * along, z: eye.z + forward.z * along };
    } else {
      // Aim point on the hull's vertical axis at eye height, so a level swing at the chest counts.
      const centre = { x: t.origin.x, y: Math.min(Math.max(eye.y, t.origin.y), t.origin.y + t.height), z: t.origin.z };
      const toCentre = sub(centre, eye);
      const cl = len(toCentre);
      const near = closestOnBox(eye, min, max);
      const surface = len(sub(near, eye));
      const cos = cl === 0 ? 1 : (toCentre.x * forward.x + toCentre.y * forward.y + toCentre.z * forward.z) / cl;
      if (surface <= reach && cos >= cosCone) {
        distance = surface;
        point = near;
      }
    }
    if (distance === null || point === null) continue;
    if (best !== null && distance >= best.distance) continue;
    if (trace(eye, point).fraction < 1) continue;
    best = { id: t.id, distance };
  }
  return best;
}
