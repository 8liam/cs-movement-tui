import { GRAVITY, HULL_HALF_WIDTH, HULL_STAND_HEIGHT, STANDABLE_NORMAL, STEP_HEIGHT, vec3, type LadderVolume, type Vec3 } from '@unsurf/cs-movement';
import { fallDamageFor } from '../gameplay/fallDamage';
import type { HullTrace } from './brush-index';
import { NAV } from './chasemod.config';
import type { NavEdge, NavGraph, NavNode } from './chasemod.types';

/** Standing player hull, feet at the origin. Shared by every hull sweep in chasemod. */
export const HULL_MINS = vec3(-HULL_HALF_WIDTH, 0, -HULL_HALF_WIDTH);
export const HULL_MAXS = vec3(HULL_HALF_WIDTH, HULL_STAND_HEIGHT, HULL_HALF_WIDTH);
const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
];

const colKey = (ix: number, iz: number): string => `${ix},${iz}`;

/** Fall damage for a drop of `height` u, with the landing margin on top: the free-roam formula. */
export function dropDamage(height: number): number {
  return fallDamageFor(Math.sqrt(2 * GRAVITY * Math.max(0, height + NAV.dropLandMargin)));
}

/** Can a standing hull move in a straight line from `from` to `to` (feet), stepping small lips? */
export function hullClearWith(trace: HullTrace): (from: Vec3, to: Vec3) => boolean {
  return (from, to) => {
    const hit = trace(vec3(from.x, from.y + STEP_HEIGHT, from.z), vec3(to.x, Math.max(to.y, from.y) + STEP_HEIGHT, to.z), HULL_MINS, HULL_MAXS);
    return !hit.startSolid && hit.fraction >= 1;
  };
}

/** Drop a standing hull from `top` by up to `depth`; the floor it lands on, or null if none or too steep. */
function settle(trace: HullTrace, x: number, top: number, z: number, depth: number): Vec3 | null {
  const hit = trace(vec3(x, top, z), vec3(x, top - depth, z), HULL_MINS, HULL_MAXS);
  if (hit.startSolid || hit.fraction >= 1 || hit.normal === null || hit.normal.y < STANDABLE_NORMAL) return null;
  return vec3(hit.endPos.x, hit.endPos.y, hit.endPos.z);
}

/** Ladder end points a bot stands on: in front of the foot, and on the ledge behind the top. */
export interface LadderEnds {
  readonly foot: Vec3;
  readonly top: Vec3;
}

/**
 * Walkable grid flood-filled from `seeds` with hull sweeps, so every node is a
 * spot the player hull can stand and every edge is a move the controller can
 * make: a step (both ways), a drop (one way), a plain jump onto a low ledge, or
 * a ladder climb between its foot and its top ledge.
 */
export function buildNavGraph(trace: HullTrace, seeds: readonly Vec3[], ladders: readonly LadderVolume[]): NavGraph {
  const nodes: NavNode[] = [];
  const columns = new Map<string, number[]>();
  const queue: number[] = [];
  const cell = NAV.cell;

  const clear = (a: Vec3, b: Vec3): boolean => {
    const hit = trace(a, b, HULL_MINS, HULL_MAXS);
    return !hit.startSolid && hit.fraction >= 1;
  };

  const nodeAt = (ix: number, iz: number, y: number): NavNode | null => {
    for (const id of columns.get(colKey(ix, iz)) ?? []) {
      const n = nodes[id];
      if (n !== undefined && Math.abs(n.y - y) < NAV.mergeHeight) return n;
    }
    return null;
  };
  const add = (p: Vec3, offGrid: boolean): NavNode | null => {
    const ix = Math.round(p.x / cell);
    const iz = Math.round(p.z / cell);
    if (!offGrid) {
      const existing = nodeAt(ix, iz, p.y);
      if (existing !== null) return existing;
    }
    if (nodes.length >= NAV.maxNodes) return null;
    const n: NavNode = { id: nodes.length, x: p.x, y: p.y, z: p.z, ix, iz, edges: [] };
    nodes.push(n);
    const k = colKey(ix, iz);
    const col = columns.get(k);
    if (col === undefined) columns.set(k, [n.id]);
    else col.push(n.id);
    queue.push(n.id);
    return n;
  };
  const link = (a: NavNode, b: NavNode, kind: NavEdge['kind'], cost: number, ladder: number | null, damage = 0): void => {
    if (a.id === b.id || a.edges.some((e) => e.to === b.id)) return;
    a.edges.push({ to: b.id, kind, cost, ladder, damage });
  };

  const expand = (n: NavNode): void => {
    const base = vec3(n.x, n.y + STEP_HEIGHT, n.z);
    for (const [dx, dz] of DIRS) {
      const qx = (n.ix + dx) * cell;
      const qz = (n.iz + dz) * cell;
      const flat = Math.hypot(qx - n.x, qz - n.z);
      const ahead = vec3(qx, base.y, qz);
      if (clear(base, ahead)) {
        const land = settle(trace, qx, base.y, qz, STEP_HEIGHT + NAV.hurtDropMax);
        if (land === null) continue;
        const q = add(land, false);
        if (q === null) continue;
        const dy = q.y - n.y;
        if (dy < -NAV.maxDrop) {
          // Only where no free route exists: the penalty outweighs any detour.
          link(n, q, 'drop', flat + -dy * NAV.dropCostScale + NAV.hurtDropPenalty, null, dropDamage(-dy));
        } else if (dy < -STEP_HEIGHT) {
          link(n, q, 'drop', flat + -dy * NAV.dropCostScale, null);
        } else {
          link(n, q, 'walk', Math.hypot(flat, dy), null);
          link(q, n, 'walk', Math.hypot(flat, dy), null);
        }
        continue;
      }
      // Blocked at step height: a plain jump may still clear a low ledge.
      const lifted = vec3(n.x, n.y + NAV.jumpClear, n.z);
      if (!clear(vec3(n.x, n.y + NAV.startLift, n.z), lifted)) continue;
      const over = vec3(qx, lifted.y, qz);
      if (!clear(lifted, over)) continue;
      const land = settle(trace, qx, lifted.y, qz, NAV.jumpClear);
      if (land === null || land.y - n.y > NAV.jumpRise || land.y - n.y <= STEP_HEIGHT) continue;
      const q = add(land, false);
      if (q !== null) link(n, q, 'jump', flat + NAV.jumpCost, null);
    }
  };

  const ends: Array<LadderEnds | null> = ladders.map((l) => ladderEnds(l, trace));
  const ladderNodes: Array<readonly [NavNode, NavNode] | null> = ends.map((e) => {
    if (e === null) return null;
    const foot = add(e.foot, true);
    const top = add(e.top, true);
    return foot === null || top === null ? null : [foot, top];
  });

  for (const s of seeds) {
    const p = settle(trace, s.x, s.y + STEP_HEIGHT, s.z, STEP_HEIGHT + NAV.maxDrop);
    if (p !== null) add(p, false);
  }
  // Ladder ends are off-grid: link each to the grid cells around it.
  const anchor = (n: NavNode): void => {
    for (let ax = -1; ax <= 1; ax++) {
      for (let az = -1; az <= 1; az++) {
        const ix = Math.round(n.x / cell) + ax;
        const iz = Math.round(n.z / cell) + az;
        const base = vec3(n.x, n.y + STEP_HEIGHT, n.z);
        const ahead = vec3(ix * cell, base.y, iz * cell);
        if (!clear(base, ahead)) continue;
        const land = settle(trace, ahead.x, base.y, ahead.z, STEP_HEIGHT * NAV.anchorDropSteps);
        if (land === null) continue;
        const q = add(land, false);
        if (q === null) continue;
        const cost = Math.hypot(q.x - n.x, q.y - n.y, q.z - n.z);
        link(n, q, 'walk', cost, null);
        link(q, n, 'walk', cost, null);
      }
    }
  };

  let head = 0;
  while (head < queue.length) {
    const id = queue[head++];
    const n = id === undefined ? undefined : nodes[id];
    if (n === undefined) continue;
    const isLadderEnd = ladderNodes.some((pair) => pair !== null && (pair[0].id === n.id || pair[1].id === n.id));
    if (isLadderEnd) anchor(n);
    else expand(n);
  }

  ladderNodes.forEach((pair, i) => {
    if (pair === null) return;
    const [foot, top] = pair;
    const rise = top.y - foot.y;
    link(foot, top, 'ladder', Math.abs(rise) * NAV.ladderCostScale + NAV.ladderCost, i);
    link(top, foot, 'ladder', Math.abs(rise) * NAV.ladderCostScale + NAV.ladderCost, i);
  });

  return { cell, nodes, columns, ladders, ladderEnds: ends };
}

/**
 * Where a bot stands to start climbing a ladder, and the ledge it tops out on.
 * The foot is the lowest floor in front of the ladder from which the hull can
 * climb the face all the way to the top without bumping its head; ladders that
 * run down into a pit or under a slab get their foot on the floor above.
 */
export function ladderEnds(l: LadderVolume, trace: HullTrace): LadderEnds | null {
  const cx = (l.min.x + l.max.x) / 2;
  const cz = (l.min.z + l.max.z) / 2;
  const f = l.facing;
  // The volume's front face sits half its thickness in front of the centre.
  const half = Math.abs(f.x) * (l.max.x - l.min.x) / 2 + Math.abs(f.z) * (l.max.z - l.min.z) / 2;

  let top: Vec3 | null = null;
  for (const inset of NAV.ladderTopInsets) {
    for (const lift of NAV.ladderTopLifts) {
      if (top !== null) break;
      const back = half + HULL_HALF_WIDTH + inset;
      const p = settle(trace, cx - f.x * back, l.max.y + lift, cz - f.z * back, lift + NAV.ladderTopDrop);
      // Above this the hull leaves the ladder before it can reach the ledge.
      if (p !== null && p.y <= l.max.y + NAV.ladderTopMaxAbove) top = p;
    }
  }
  if (top === null) return null;

  const out = half + HULL_HALF_WIDTH + NAV.ladderStandoff;
  const fx = cx + f.x * out;
  const fz = cz + f.z * out;
  const hug = half + HULL_HALF_WIDTH + NAV.ladderHug;
  const hx = cx + f.x * hug;
  const hz = cz + f.z * hug;
  const climbable = (foot: Vec3): boolean => {
    const from = vec3(hx, Math.max(foot.y, l.min.y - HULL_STAND_HEIGHT) + STEP_HEIGHT, hz);
    const hit = trace(from, vec3(hx, l.max.y, hz), HULL_MINS, HULL_MAXS);
    return !hit.startSolid && hit.fraction >= 1;
  };
  for (let y = l.min.y + NAV.ladderFootLift; y <= top.y - NAV.ladderMinRise + STEP_HEIGHT; y += NAV.ladderFootLift) {
    const first = y === l.min.y + NAV.ladderFootLift;
    const foot = settle(trace, fx, y, fz, NAV.ladderFootLift + (first ? NAV.ladderHangDrop : 0));
    if (foot === null || top.y - foot.y < NAV.ladderMinRise) continue;
    // A ladder hanging above the floor is only usable if a jump gets the hull onto it.
    if (l.min.y - (foot.y + HULL_STAND_HEIGHT) > NAV.jumpRise) continue;
    if (climbable(foot)) return { foot, top };
  }
  return null;
}

/** Closest node a hull at `pos` is standing on or next to. */
export function nearestNode(g: NavGraph, pos: Vec3): NavNode | null {
  const ix = Math.round(pos.x / g.cell);
  const iz = Math.round(pos.z / g.cell);
  let best: NavNode | null = null;
  let bestScore = Infinity;
  const r = NAV.findRadius;
  for (let ax = -r; ax <= r; ax++) {
    for (let az = -r; az <= r; az++) {
      for (const id of g.columns.get(colKey(ix + ax, iz + az)) ?? []) {
        const n = g.nodes[id];
        if (n === undefined) continue;
        const dy = pos.y - n.y;
        // Nodes under the feet win over ones overhead: a bot can fall to them.
        const vertical = dy >= -STEP_HEIGHT ? dy * NAV.findBelowWeight : -dy * NAV.findAboveWeight;
        const score = Math.hypot(n.x - pos.x, n.z - pos.z) + vertical;
        if (score < bestScore) {
          bestScore = score;
          best = n;
        }
      }
    }
  }
  return best;
}

/** Nodes and ladders a search must route round, e.g. ones a bot just failed to use, and the most fall damage the whole path may cost. */
export interface PathAvoid {
  readonly nodes: { has(id: number): boolean };
  readonly ladders: { has(index: number): boolean };
  readonly maxFallDamage: number;
}

/** Per-graph A* buffers, reused across searches. A slot is live only when its stamp matches the search. */
interface SearchScratch {
  readonly gScore: Float64Array;
  readonly came: Int32Array;
  /** Fall damage summed along the best path found to each node. */
  readonly hurt: Float64Array;
  readonly seen: Uint32Array;
  readonly closed: Uint32Array;
  readonly heap: MinHeap;
  stamp: number;
}

const scratchByGraph = new WeakMap<NavGraph, SearchScratch>();

function scratchFor(g: NavGraph): SearchScratch {
  const n = g.nodes.length;
  const cached = scratchByGraph.get(g);
  if (cached !== undefined && cached.gScore.length === n && cached.stamp < NAV.stampWrap) return cached;
  const made: SearchScratch = {
    gScore: new Float64Array(n),
    came: new Int32Array(n),
    hurt: new Float64Array(n),
    seen: new Uint32Array(n),
    closed: new Uint32Array(n),
    heap: new MinHeap(),
    stamp: 0,
  };
  scratchByGraph.set(g, made);
  return made;
}

/**
 * A* over the graph. Returns node ids from start to goal, or null when
 * unreachable. Edges into `avoid.nodes` (other than the goal), ladder edges
 * in `avoid.ladders` are skipped, and so is any drop that takes the path's
 * summed fall damage past `avoid.maxFallDamage`.
 */
export function findPath(g: NavGraph, start: number, goal: number, avoid?: PathAvoid): number[] | null {
  if (start === goal) return [start];
  const goalNode = g.nodes[goal];
  if (goalNode === undefined || g.nodes[start] === undefined) return null;
  const sc = scratchFor(g);
  const stamp = ++sc.stamp;
  const { gScore, came, hurt, seen, closed, heap } = sc;
  heap.clear();
  const score = (id: number): number => (seen[id] === stamp ? (gScore[id] ?? Infinity) : Infinity);
  const h = (id: number): number => {
    const a = g.nodes[id];
    return a === undefined ? 0 : Math.hypot(a.x - goalNode.x, a.y - goalNode.y, a.z - goalNode.z);
  };
  gScore[start] = 0;
  came[start] = -1;
  hurt[start] = 0;
  seen[start] = stamp;
  heap.push(start, h(start));
  let expanded = 0;
  while (heap.size > 0 && expanded < NAV.searchLimit) {
    const cur = heap.pop();
    if (cur === goal) break;
    if (closed[cur] === stamp) continue;
    closed[cur] = stamp;
    expanded++;
    const node = g.nodes[cur];
    if (node === undefined) continue;
    const base = score(cur);
    const hurtHere = hurt[cur] ?? 0;
    for (const e of node.edges) {
      const hurtNext = hurtHere + e.damage;
      if (avoid !== undefined) {
        if (e.to !== goal && avoid.nodes.has(e.to)) continue;
        if (e.ladder !== null && avoid.ladders.has(e.ladder)) continue;
        if (hurtNext > avoid.maxFallDamage) continue;
      }
      const next = base + e.cost;
      if (next < score(e.to)) {
        gScore[e.to] = next;
        came[e.to] = cur;
        hurt[e.to] = hurtNext;
        seen[e.to] = stamp;
        heap.push(e.to, next + h(e.to));
      }
    }
  }
  if (seen[goal] !== stamp) return null;
  const path = [goal];
  let at = goal;
  while (at !== start) {
    at = came[at] ?? start;
    if (at < 0) return null;
    path.push(at);
  }
  return path.reverse();
}

/** Path distance from `start` to every node (Dijkstra). Unreached nodes stay Infinity. */
export function distancesFrom(g: NavGraph, start: number): Float64Array {
  const dist = new Float64Array(g.nodes.length).fill(Infinity);
  const heap = new MinHeap();
  dist[start] = 0;
  heap.push(start, 0);
  while (heap.size > 0) {
    const cur = heap.pop();
    const node = g.nodes[cur];
    if (node === undefined) continue;
    const base = dist[cur] ?? Infinity;
    for (const e of node.edges) {
      const next = base + e.cost;
      if (next < (dist[e.to] ?? Infinity)) {
        dist[e.to] = next;
        heap.push(e.to, next);
      }
    }
  }
  return dist;
}

/** Binary heap of (id, priority); stale duplicates are skipped by the callers. */
class MinHeap {
  private ids: number[] = [];
  private pri: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  clear(): void {
    this.ids.length = 0;
    this.pri.length = 0;
  }

  push(id: number, p: number): void {
    const ids = this.ids;
    const pri = this.pri;
    let i = ids.length;
    ids.push(id);
    pri.push(p);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if ((pri[parent] ?? 0) <= p) break;
      ids[i] = ids[parent] ?? 0;
      pri[i] = pri[parent] ?? 0;
      i = parent;
    }
    ids[i] = id;
    pri[i] = p;
  }

  pop(): number {
    const ids = this.ids;
    const pri = this.pri;
    const top = ids[0] ?? -1;
    const lastId = ids.pop() ?? 0;
    const lastP = pri.pop() ?? 0;
    const n = ids.length;
    if (n === 0) return top;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      if (l >= n) break;
      const r = l + 1;
      const c = r < n && (pri[r] ?? 0) < (pri[l] ?? 0) ? r : l;
      if ((pri[c] ?? 0) >= lastP) break;
      ids[i] = ids[c] ?? 0;
      pri[i] = pri[c] ?? 0;
      i = c;
    }
    ids[i] = lastId;
    pri[i] = lastP;
    return top;
  }
}
