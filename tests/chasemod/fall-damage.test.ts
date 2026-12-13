import { describe, expect, it } from 'vitest';
import { GRAVITY, World, brushFromAABB, vec3 } from '@unsurf/cs-movement';
import { addPlayer, createGamemodeState, type GamemodeState } from '../../src/gamemode';
import { indexedTrace } from '../../src/chasemod/brush-index';
import { NAV } from '../../src/chasemod/chasemod.config';
import { applyFallDamage } from '../../src/chasemod/fall-damage';
import { damageSourceOf, localDamageOf } from '../../src/chasemod/local-damage';
import { buildNavGraph, dropDamage, findPath, nearestNode } from '../../src/chasemod/nav-grid';
import { SAFE_FALL_SPEED } from '../../src/gameplay/fallDamage.config';
import { FallTracker } from '../../src/gameplay/fallTracker';
import { botWorld, makeBot, run } from './bot-sim';

const inPhase = (kind: 'active' | 'waiting'): GamemodeState => {
  const s = addPlayer(addPlayer(createGamemodeState(), 'ct1'), 't1');
  return kind === 'active' ? { ...s, phase: { kind: 'active', endsAt: 999 } } : s;
};

describe('applyFallDamage', () => {
  it('takes HP off a live player mid-round', () => {
    const { state, events } = applyFallDamage(inPhase('active'), 't1', 30);
    expect(state.players.find((p) => p.id === 't1')?.hp).toBe(70);
    expect(events).toEqual([{ type: 'playerDamaged', playerId: 't1', attackerId: null, damage: 30, hp: 70 }]);
  });

  it('kills at zero with no attacker', () => {
    const { state, events } = applyFallDamage(inPhase('active'), 'ct1', 100);
    const p = state.players.find((q) => q.id === 'ct1');
    expect(p?.alive).toBe(false);
    expect(p?.hp).toBe(0);
    expect(events).toEqual([
      { type: 'playerDamaged', playerId: 'ct1', attackerId: null, damage: 100, hp: 0 },
      { type: 'playerKilled', playerId: 'ct1', attackerId: null },
    ]);
  });

  it('does nothing while waiting for players', () => {
    const s = inPhase('waiting');
    expect(applyFallDamage(s, 't1', 50).state).toBe(s);
    expect(applyFallDamage(s, 't1', 50).events).toEqual([]);
  });
});

describe('local damage source', () => {
  const nowhere = (): null => null;

  it('a match fall reaches the HUD as the fall arc', () => {
    const [e] = applyFallDamage(inPhase('active'), 't1', 30).events;
    if (e?.type !== 'playerDamaged') throw new Error('expected playerDamaged');
    const hit = localDamageOf(e, nowhere);
    expect(hit).toEqual({ cause: 'fall', damage: 30, hp: 70 });
    expect(damageSourceOf(hit)).toEqual({ kind: 'fall' });
  });

  it('points at a known attacker', () => {
    const hit = localDamageOf({ attackerId: 'ct1', damage: 40, hp: 60 }, () => ({ x: 5, z: -3 }));
    expect(damageSourceOf(hit)).toEqual({ kind: 'attacker', position: { x: 5, z: -3 } });
  });

  it('shows unknown only when the attacker has no position', () => {
    const hit = localDamageOf({ attackerId: 'ct1', damage: 40, hp: 60 }, nowhere);
    expect(damageSourceOf(hit)).toEqual({ kind: 'unknown' });
  });
});

describe('bot fall damage', () => {
  it('a bot that runs off a high ledge takes damage by the same formula', () => {
    const world = new World();
    world.solids.push(brushFromAABB(vec3(-1024, -16, -1024), vec3(1024, 0, 1024)));
    world.solids.push(brushFromAABB(vec3(-1024, 0, -1024), vec3(1024, 400, 0)));
    const bot = makeBot(world, vec3(0, 401, -100), 't');
    const fall = new FallTracker();
    let damage = 0;
    // No nav: a T flees straight away from a CT behind it, off the ledge.
    const ct = { id: 'ct', team: 'ct' as const, alive: true, origin: vec3(0, 400, -400), velocity: vec3(0, 0, 0) };
    const tick = bot.c.tick.bind(bot.c);
    bot.c.tick = (dt: number): void => {
      fall.before(bot.c);
      tick(dt);
      damage += fall.after(bot.c, false);
    };
    run(bot, () => [ct], botWorld(world, null), 4, () => damage > 0);
    expect(damage).toBeGreaterThan(30);
  });

  it('builds free drops up to the damage-free height, hurting ones within the HP budget', () => {
    const world = new World();
    world.solids.push(brushFromAABB(vec3(-1536, -16, -1024), vec3(1536, 0, 1024)));
    // A 128u ledge (safe), a 300u cliff (hurts) and a 600u cliff (past the budget), all on the north side.
    world.solids.push(brushFromAABB(vec3(0, 0, -1024), vec3(1024, 128, 0)));
    world.solids.push(brushFromAABB(vec3(-1024, 0, -1024), vec3(0, 300, 0)));
    world.solids.push(brushFromAABB(vec3(-1536, 0, -1024), vec3(-1024, 600, 0)));
    const seeds = [vec3(500, 128, -500), vec3(-500, 300, -500), vec3(-1280, 600, -500)];
    const nav = buildNavGraph(indexedTrace(world.solids), seeds, world.ladders);
    const drops = nav.nodes.flatMap((n) => n.edges.filter((e) => e.kind === 'drop').map((e) => ({ e, h: n.y - (nav.nodes[e.to]?.y ?? n.y) })));
    const free = drops.filter((d) => d.e.damage === 0);
    const hurt = drops.filter((d) => d.e.damage > 0);
    expect(free.length).toBeGreaterThan(0);
    expect(Math.max(...free.map((d) => d.h))).toBeLessThanOrEqual(NAV.maxDrop);
    // The deepest free drop lands under the threshold, landing margin included.
    expect(Math.sqrt(2 * GRAVITY * (NAV.maxDrop + NAV.dropLandMargin))).toBeLessThan(SAFE_FALL_SPEED + 1);
    expect(hurt.length).toBeGreaterThan(0);
    for (const d of hurt) {
      expect(d.h).toBeGreaterThan(NAV.maxDrop);
      expect(d.h).toBeLessThanOrEqual(NAV.hurtDropMax);
      expect(d.e.damage).toBeCloseTo(dropDamage(d.h), 6);
      expect(d.e.damage).toBeLessThanOrEqual(NAV.hurtDropMaxDamage);
      expect(d.e.cost).toBeGreaterThanOrEqual(NAV.hurtDropPenalty);
    }
    // No edge off the 600u cliff: that fall costs more than the budget.
    expect(drops.some((d) => d.h > 500)).toBe(false);
    // A full-HP bot survives the worst allowed drop with margin.
    expect(100 - NAV.hurtDropMaxDamage).toBeGreaterThanOrEqual(NAV.fallHpMargin);
  });

  it('takes a hurting drop only when no free route exists, and only within the HP it has', () => {
    const world = new World();
    world.solids.push(brushFromAABB(vec3(-1024, -16, -1024), vec3(1024, 0, 1024)));
    world.solids.push(brushFromAABB(vec3(-1024, 0, -1024), vec3(1024, 300, 0)));
    const top = vec3(0, 300, -500);
    const nav = buildNavGraph(indexedTrace(world.solids), [top], world.ladders);
    const from = nearestNode(nav, top);
    const to = nearestNode(nav, vec3(0, 0, 500));
    if (from === null || to === null) throw new Error('no nodes');
    const none = { nodes: new Set<number>(), ladders: new Set<number>() };
    const path = findPath(nav, from.id, to.id, { ...none, maxFallDamage: 100 - NAV.fallHpMargin });
    expect(path).not.toBeNull();
    const damage = (path ?? []).slice(1).reduce((sum, id, i) => sum + (nav.nodes[(path ?? [])[i] ?? -1]?.edges.find((e) => e.to === id)?.damage ?? 0), 0);
    expect(damage).toBeGreaterThan(0);
    expect(damage).toBeLessThanOrEqual(NAV.hurtDropMaxDamage);
    // Too hurt to afford the drop: no path.
    expect(findPath(nav, from.id, to.id, { ...none, maxFallDamage: damage - 1 })).toBeNull();

    // Two stacked hurting drops that a full-HP bot could take one at a time but not both.
    const tiers = new World();
    tiers.solids.push(brushFromAABB(vec3(-1024, -16, -1024), vec3(1024, 0, 1024)));
    tiers.solids.push(brushFromAABB(vec3(-1024, 0, -1024), vec3(1024, 360, 512)));
    tiers.solids.push(brushFromAABB(vec3(-1024, 360, -1024), vec3(1024, 720, 0)));
    const high = vec3(0, 720, -500);
    const tierNav = buildNavGraph(indexedTrace(tiers.solids), [high], tiers.ladders);
    const h = nearestNode(tierNav, high);
    const mid = nearestNode(tierNav, vec3(0, 360, 256));
    const low = nearestNode(tierNav, vec3(0, 0, 800));
    if (h === null || mid === null || low === null) throw new Error('no nodes');
    expect(mid.y).toBeCloseTo(360, 0);
    expect(2 * dropDamage(360)).toBeGreaterThan(100 - NAV.fallHpMargin);
    const fullHp = { ...none, maxFallDamage: 100 - NAV.fallHpMargin };
    expect(findPath(tierNav, h.id, mid.id, fullHp)).not.toBeNull();
    expect(findPath(tierNav, h.id, low.id, fullHp)).toBeNull();

    // With stairs down beside the cliff, the free route wins even though it is longer.
    const stairs = new World();
    stairs.solids.push(...world.solids.slice(0, 2));
    for (let i = 0; i < 18; i++) stairs.solids.push(brushFromAABB(vec3(1024, 0, -1024 + i * 32), vec3(1280, 300 - i * 16, -992 + i * 32)));
    stairs.solids.push(brushFromAABB(vec3(1024, -16, -1024), vec3(1280, 0, 1024)));
    const nav2 = buildNavGraph(indexedTrace(stairs.solids), [top], stairs.ladders);
    const a = nearestNode(nav2, top);
    const b = nearestNode(nav2, vec3(0, 0, 500));
    if (a === null || b === null) throw new Error('no nodes');
    const route = findPath(nav2, a.id, b.id, { ...none, maxFallDamage: 100 }) ?? [];
    expect(route.length).toBeGreaterThan(0);
    const hurtOnRoute = route.slice(1).some((id, i) => (nav2.nodes[route[i] ?? -1]?.edges.find((e) => e.to === id)?.damage ?? 0) > 0);
    expect(hurtOnRoute).toBe(false);
  });
});
