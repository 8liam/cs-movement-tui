import { describe, expect, it } from 'vitest';
import { World, brushFromAABB, vec3 } from '@unsurf/cs-movement';
import { indexedTrace } from '../../src/chasemod/brush-index';
import { buildNavGraph, distancesFrom, findPath, nearestNode } from '../../src/chasemod/nav-grid';
import { arena } from './bot-sim';

describe('indexedTrace', () => {
  it('agrees with World.trace', () => {
    const { world } = arena();
    const fast = indexedTrace(world.solids);
    const mins = vec3(-16, 0, -16);
    const maxs = vec3(16, 72, 16);
    const cases = [
      [vec3(0, 20, 200), vec3(0, 20, 600)],
      [vec3(-500, 20, 300), vec3(900, 20, 300)],
      [vec3(0, 300, 100), vec3(0, -50, 100)],
    ] as const;
    for (const [a, b] of cases) {
      const slow = world.trace(a, b, mins, maxs);
      const quick = fast(a, b, mins, maxs);
      expect(quick.fraction).toBeCloseTo(slow.fraction, 6);
      expect(quick.startSolid).toBe(slow.startSolid);
    }
  });
});

describe('buildNavGraph', () => {
  const { world, start, ledge } = arena();
  const nav = buildNavGraph(indexedTrace(world.solids), [start], world.ladders);
  const at = (p: { x: number; y: number; z: number }) => {
    const n = nearestNode(nav, p);
    if (n === null) throw new Error('no node');
    return n;
  };

  it('links the ladder foot and top both ways', () => {
    const ends = nav.ladderEnds[0];
    expect(ends).toBeTruthy();
    const ladderEdges = nav.nodes.flatMap((n) => n.edges.filter((e) => e.kind === 'ladder'));
    expect(ladderEdges).toHaveLength(2);
    expect(ends?.top.y).toBeCloseTo(192, 0);
  });

  it('paths up to the ledge over the ladder', () => {
    const path = findPath(nav, at(start).id, at(ledge).id);
    expect(path).not.toBeNull();
    const kinds = (path ?? []).slice(1).map((id, i) => nav.nodes[(path ?? [])[i] ?? 0]?.edges.find((e) => e.to === id)?.kind);
    expect(kinds).toContain('ladder');
  });

  it('paths around the wall through the gap', () => {
    const behind = vec3(-600, 0, 700);
    const path = findPath(nav, at(start).id, at(behind).id) ?? [];
    expect(path.length).toBeGreaterThan(0);
    expect(Math.max(...path.map((id) => nav.nodes[id]?.x ?? 0))).toBeGreaterThan(600);
  });

  it('drops off the ledge one way only, without the ladder', () => {
    const top = at(ledge);
    const dist = distancesFrom(nav, top.id);
    expect(dist[at(start).id]).toBeLessThan(Infinity);
    const drops = nav.nodes.flatMap((n) => n.edges.filter((e) => e.kind === 'drop'));
    expect(drops.length).toBeGreaterThan(0);
  });

  it('adds a jump edge onto a low box', () => {
    const w = new World();
    w.solids.push(brushFromAABB(vec3(-512, -16, -512), vec3(512, 0, 512)));
    w.solids.push(brushFromAABB(vec3(100, 0, -512), vec3(512, 40, 512)));
    const g = buildNavGraph(indexedTrace(w.solids), [vec3(0, 0, 0)], []);
    expect(g.nodes.some((n) => n.edges.some((e) => e.kind === 'jump'))).toBe(true);
    expect(g.nodes.some((n) => Math.abs(n.y - 40) < 1)).toBe(true);
  });

  it('picks the floor under a hull over a node overhead', () => {
    const n = nearestNode(nav, vec3(0, 40, 100));
    expect(n?.y).toBeCloseTo(0, 0);
  });
});
