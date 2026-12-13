import { HULL_HALF_WIDTH, vec3, type Vec3, type World } from '@unsurf/cs-movement';
import { SPAWN } from './chasemod.config';
import type { NavGraph } from './chasemod.types';
import { HULL_MAXS, HULL_MINS, distancesFrom, nearestNode } from './nav-grid';

/**
 * Free standing spots on rings around `centre`, nearest first. Each candidate
 * is lifted, dropped onto the floor with a hull trace and kept only if the
 * hull fits there and does not overlap an earlier slot. May return fewer than
 * `count` in a cramped spot.
 */
export function freeSlots(world: World, centre: Vec3, count: number): Vec3[] {
  const slots: Vec3[] = [];
  const minGap = HULL_HALF_WIDTH * 2 + 1;
  const tryAt = (x: number, z: number): void => {
    const top = vec3(x, centre.y + SPAWN.lift, z);
    if (!world.isPositionFree(top, HULL_MINS, HULL_MAXS)) return;
    const hit = world.trace(top, vec3(x, top.y - SPAWN.dropDistance, z), HULL_MINS, HULL_MAXS);
    if (hit.startSolid || hit.fraction >= 1) return;
    // A slot that drops off a ledge belongs to another floor.
    if (centre.y - hit.endPos.y > SPAWN.maxSlotDrop) return;
    const p = vec3(hit.endPos.x, hit.endPos.y, hit.endPos.z);
    if (slots.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < minGap)) return;
    slots.push(p);
  };
  tryAt(centre.x, centre.z);
  for (let ring = 1; ring <= SPAWN.rings && slots.length < count; ring++) {
    const n = SPAWN.perRing * ring;
    for (let i = 0; i < n && slots.length < count; i++) {
      const a = (i / n) * Math.PI * 2;
      tryAt(centre.x + Math.cos(a) * SPAWN.ringStep * ring, centre.z + Math.sin(a) * SPAWN.ringStep * ring);
    }
  }
  return slots;
}

/** `freeSlots`, with any shortfall stacked on the centre so everyone is seated. */
export function spawnSlots(world: World, centre: Vec3, count: number): Vec3[] {
  const slots = freeSlots(world, centre, count);
  while (slots.length < count) slots.push(vec3(centre.x, centre.y, centre.z));
  return slots;
}

/** Scored T spawn candidate; exported for tests. */
export interface SpawnCandidate {
  readonly pos: Vec3;
  /** Walk path length from the CT spawn, u. */
  readonly path: number;
  /** Straight-line distance from the CT spawn, u. */
  readonly straight: number;
}

/** Lower is better: closest to the target path length, on the CT floor. */
export function spawnScore(c: SpawnCandidate, ct: Vec3): number {
  return Math.abs(c.path - SPAWN.tTargetPath) + Math.abs(c.pos.y - ct.y) * SPAWN.tRiseWeight;
}

/** Can a candidate host the Ts at all: far enough by path and by line, on roughly the CT floor? */
export function isSeparated(c: SpawnCandidate, ct: Vec3): boolean {
  return c.path >= SPAWN.tMinPath && c.straight >= SPAWN.tMinStraight && Math.abs(c.pos.y - ct.y) <= SPAWN.tMaxRise;
}

/**
 * The T side's spawn: a walk-reachable spot well away from the CT spawn that
 * seats `count` players without stacking. On a map too small for the strict
 * separation, the reachable open spot furthest from the CTs by path. The CT
 * spawn itself only on a box with nowhere else to stand.
 */
export function pickTSpawn(world: World, nav: NavGraph, ct: Vec3, count: number): Vec3 {
  const start = nearestNode(nav, ct);
  if (start === null) return ct;
  const dist = distancesFrom(nav, start.id);
  const open: SpawnCandidate[] = [];
  for (const n of nav.nodes) {
    const path = dist[n.id] ?? Infinity;
    if (!Number.isFinite(path)) continue;
    // Only open floor: every grid neighbour present and walkable.
    if (n.edges.filter((e) => e.kind === 'walk').length < SPAWN.tMinWalkEdges) continue;
    open.push({ pos: vec3(n.x, n.y, n.z), path, straight: Math.hypot(n.x - ct.x, n.z - ct.z) });
  }
  const seats = (c: SpawnCandidate): boolean => freeSlots(world, c.pos, count).length >= count;
  const strict = open.filter((c) => isSeparated(c, ct)).sort((a, b) => spawnScore(a, ct) - spawnScore(b, ct));
  const best = strict.slice(0, SPAWN.tTries).find(seats);
  if (best !== undefined) return best.pos;
  const furthest = open
    .filter((c) => Math.abs(c.pos.y - ct.y) <= SPAWN.tMaxRise)
    .sort((a, b) => b.path - a.path)
    .slice(0, SPAWN.tTries)
    .find(seats);
  return furthest?.pos ?? ct;
}
