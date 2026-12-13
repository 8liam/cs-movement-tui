// Headless offline match: a real World, the real rules, four bots, a fake viewmodel.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, PlayerController, World, brushFromAABB, vec3, type Vec3 } from '@unsurf/cs-movement';
import { GAMEMODE_DT } from '../../src/chasemod/chasemod.config';
import { ChasemodMatch, type MatchDeps, type MatchFrame } from '../../src/chasemod/match';
import { TEAM_COLOR } from '../../src/chasemod/match.config';
import { decodeCs2Collision } from '../../src/map/cs2/cs2.collision';
import type { Cs2Collision } from '../../src/map/cs2/cs2.types';
import { ROUND_CONFIG, type Team } from '../../src/gamemode';
import type { Loadout, LoadoutPatch } from '../../src/viewmodel/Viewmodel.types';
import type { SlashListener, ThrowListener, ViewmodelPort } from '../../src/viewmodel/viewmodel-port.types';

const TICK = 1 / 128;
const SECONDS = 60;
const BOTS = 4;
const HALF = 1500;
const WALL = 128;

const [CS2] = Object.values(
  import.meta.glob<Cs2Collision>('../../maps/jukecity-cs2/collision.json', { eager: true, import: 'default' }),
);

/** A 3000u square floor with walls and a few crates. */
function arena(): { world: World; spawn: Vec3 } {
  const world = new World();
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void => {
    world.solids.push(brushFromAABB(vec3(x0, y0, z0), vec3(x1, y1, z1)));
  };
  box(-HALF, -16, -HALF, HALF, 0, HALF);
  box(-HALF - 16, 0, -HALF, -HALF, WALL, HALF);
  box(HALF, 0, -HALF, HALF + 16, WALL, HALF);
  box(-HALF, 0, -HALF - 16, HALF, WALL, -HALF);
  box(-HALF, 0, HALF, HALF, WALL, HALF + 16);
  box(300, 0, 300, 400, 48, 400);
  box(-600, 0, 200, -500, 48, 700);
  return { world, spawn: vec3(0, 1, 0) };
}

class FakeViewmodel implements ViewmodelPort {
  readonly item = 'knife' as const;
  loadout: Loadout = { knifeAttacks: true, grenades: { flashbang: 0, decoy: 0 } };
  team: 't' | 'ct' | null = null;
  readonly throws = new Set<ThrowListener>();
  readonly slashes = new Set<SlashListener>();
  setLoadout(patch: LoadoutPatch): void {
    this.loadout = {
      knifeAttacks: patch.knifeAttacks ?? this.loadout.knifeAttacks,
      grenades: { ...this.loadout.grenades, ...patch.grenades },
    };
  }
  onThrow(listener: ThrowListener): () => void {
    this.throws.add(listener);
    return () => this.throws.delete(listener);
  }
  onSlash(listener: SlashListener): () => void {
    this.slashes.add(listener);
    return () => this.slashes.delete(listener);
  }
  select(): void {}
  cycle(): void {}
  setTeam(team: 't' | 'ct'): void {
    this.team = team;
  }
  dispatch(): void {}
  update(): void {}
  draw(): void {}
}

function seedRandom(seed: number): void {
  let s = seed;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  });
}

function makeMatch(world: World, spawn: Vec3, team: Team): { match: ChasemodMatch; vm: FakeViewmodel; player: PlayerController } {
  const settings = { ...DEFAULT_SETTINGS };
  const vm = new FakeViewmodel();
  const deps: MatchDeps = {
    world,
    settings,
    spawn,
    player: new PlayerController(world, settings, spawn),
    viewmodel: vm,
    fallDamage: { enabled: () => true, inWater: () => false },
    botDifficulty: 'normal',
  };
  return { match: new ChasemodMatch(deps, team, BOTS), vm, player: deps.player };
}

interface RunStats {
  readonly maxMove: number;
  readonly phases: Set<string>;
  readonly maxBoxes: number;
  readonly frames: number;
}

function run(match: ChasemodMatch, seconds: number, check: (f: MatchFrame) => void): RunStats {
  const start = new Map(match.botDebug().map((b) => [b.id, b.origin]));
  const phases = new Set<string>();
  let maxMove = 0;
  let maxBoxes = 0;
  let frames = 0;
  const ticks = Math.round(seconds / TICK);
  for (let i = 0; i < ticks; i++) {
    match.tick(TICK);
    phases.add(match.snapshot.phase.kind);
    if (i % 2 === 0) {
      const f = match.frame(TICK * 2, 1);
      check(f);
      maxBoxes = Math.max(maxBoxes, f.boxes.length);
      frames++;
    }
    for (const b of match.botDebug()) {
      const o = start.get(b.id);
      if (o !== undefined) maxMove = Math.max(maxMove, Math.hypot(b.origin.x - o.x, b.origin.z - o.z));
    }
  }
  return { maxMove, phases, maxBoxes, frames };
}

/** Frame invariants that hold every frame. */
function checkFrame(match: ChasemodMatch, f: MatchFrame): void {
  expect(f.flash).toBeGreaterThanOrEqual(0);
  expect(f.flash).toBeLessThanOrEqual(1);
  if (match.spectating) expect(f.camera).not.toBeNull();
  else expect(f.camera).toBeNull();
  for (const b of f.boxes) {
    expect(b.max.x).toBeGreaterThanOrEqual(b.min.x);
    expect(b.max.y).toBeGreaterThanOrEqual(b.min.y);
    expect(b.max.z).toBeGreaterThanOrEqual(b.min.z);
  }
}

describe.each(['t', 'ct'] as const)('offline match, local player on %s', (team) => {
  beforeEach(() => seedRandom(team === 't' ? 7 : 11));
  afterEach(() => vi.restoreAllMocks());

  it(`runs ${SECONDS}s with ${BOTS} bots: bots move, rounds progress, frame() draws boxes`, () => {
    const { world, spawn } = arena();
    const { match, vm } = makeMatch(world, spawn, team);
    expect(match.snapshot.players).toHaveLength(BOTS + 1);
    expect(match.view().team).toBe(team);

    const stats = run(match, SECONDS, (f) => checkFrame(match, f));
    expect(stats.frames).toBeGreaterThan(0);
    expect(stats.maxMove).toBeGreaterThan(200);
    expect(stats.phases.has('freeze')).toBe(true);
    expect(stats.phases.has('active')).toBe(true);
    // Two boxes (body and head) per visible bot.
    expect(stats.maxBoxes).toBeGreaterThanOrEqual(2);
    expect(vm.team).not.toBeNull();

    // The match frame carries team colours on bot bodies.
    const colors = new Set<number>(Object.values(TEAM_COLOR));
    const roundBefore = match.snapshot.round;
    match.fastForward(ROUND_CONFIG.roundTime + ROUND_CONFIG.roundEndTime + ROUND_CONFIG.ctFreezeTime + 1);
    expect(match.snapshot.round).toBeGreaterThan(roundBefore);

    // A fresh round: bots respawn alive and show as boxes.
    const after = run(match, 1, (f) => checkFrame(match, f));
    expect(after.maxBoxes).toBeGreaterThanOrEqual(2);
    const f = match.frame(TICK, 1);
    expect(f.boxes.some((b) => colors.has(b.color))).toBe(true);

    const hud = match.hud();
    expect(hud.alive.t + hud.alive.ct).toBeGreaterThan(0);
    match.dispose();
    expect(vm.throws.size).toBe(0);
    expect(vm.slashes.size).toBe(0);
  }, 60_000);
});

describe('spectating', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a dead local player gets a free-cam that flies with its input', () => {
    seedRandom(3);
    const { world, spawn } = arena();
    const { match, player } = makeMatch(world, spawn, 't');
    // Run until the CTs catch the idle local T (or give up after two rounds).
    let spectating = false;
    for (let i = 0; i < Math.round(240 / TICK) && !spectating; i++) {
      match.tick(TICK);
      spectating = match.spectating;
    }
    expect(spectating).toBe(true);
    const look = { forward: true, back: false, left: false, right: false, down: false, slow: false, yaw: 0, pitch: 0 };
    const a = match.frame(0.1, 1, look).camera;
    const b = match.frame(0.1, 1, look).camera;
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    if (a === null || b === null) return;
    expect(Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z)).toBeGreaterThan(1);
    expect(match.hud().spectating).toBe(true);

    // Default path: the free-cam reads the local controller's input and look, as the app writes them.
    player.input.forward = true;
    player.yaw = 90;
    player.pitch = 0;
    const c = match.frame(0.1, 1).camera;
    const d = match.frame(0.1, 1).camera;
    expect(c?.yaw).toBe(90);
    if (c === null || d === null) throw new Error('no free-cam');
    expect(Math.hypot(d.position.x - c.position.x, d.position.z - c.position.z)).toBeGreaterThan(1);
    match.dispose();
  }, 60_000);
});

describe.skipIf(!CS2)('offline match on the jukecity CS2 map', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(['t', 'ct'] as const)('runs %s side for a while without throwing', (team) => {
    seedRandom(5);
    if (!CS2) return;
    const map = decodeCs2Collision(CS2);
    const world = new World();
    world.solids.push(...map.solids);
    world.ladders.push(...map.ladders);
    const { match } = makeMatch(world, map.spawn, team);
    const stats = run(match, 20, (f) => checkFrame(match, f));
    expect(stats.maxMove).toBeGreaterThan(100);
    expect(match.snapshot.time).toBeGreaterThan(20 - GAMEMODE_DT * 2);
    match.dispose();
  }, 120_000);
});
