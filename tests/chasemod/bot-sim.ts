// Headless bot driver: a real PlayerController steered by a BotBrain, no rules.
import { DEFAULT_SETTINGS, PlayerController, World, brushFromAABB, vec3, type LadderVolume, type Vec3 } from '@unsurf/cs-movement';
import { BotBrain, viewForward, type BotSelf, type BotWorld } from '../../src/chasemod/bot-brain';
import { indexedTrace } from '../../src/chasemod/brush-index';
import { BOT, BOT_DEFAULT_DIFFICULTY, BOT_SKILL, KNIFE_HIT } from '../../src/chasemod/chasemod.config';
import type { BotIntent, BotPerception, BotSkill, NavGraph } from '../../src/chasemod/chasemod.types';
import { findKnifeTarget } from '../../src/chasemod/knife-hit';
import { hullClearWith } from '../../src/chasemod/nav-grid';
import type { Team } from '../../src/gamemode';

export const TICK = 1 / DEFAULT_SETTINGS.tickRate;

export function botWorld(world: World, nav: NavGraph | null): BotWorld {
  const hull = indexedTrace(world.solids);
  const zero = vec3(0, 0, 0);
  return {
    trace: (a, b) => {
      const hit = hull(vec3(a.x, a.y, a.z), vec3(b.x, b.y, b.z), zero, zero);
      return { fraction: hit.startSolid ? 0 : hit.fraction };
    },
    nav,
    strafe: { airAccelerate: DEFAULT_SETTINGS.airAccelerate, wishSpeed: DEFAULT_SETTINGS.runSpeed, dt: TICK },
    hullClear: hullClearWith(hull),
  };
}

export interface SimBot {
  readonly c: PlayerController;
  readonly brain: BotBrain;
  readonly team: Team;
}

export function makeBot(world: World, at: Vec3, team: Team, seed = 1, skill: BotSkill = BOT_SKILL[BOT_DEFAULT_DIFFICULTY]): SimBot {
  let s = seed;
  const random = (): number => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  return { c: new PlayerController(world, { ...DEFAULT_SETTINGS }, at), brain: new BotBrain(random, skill), team };
}

export const perceive = (id: string, team: Team, c: PlayerController): BotPerception => ({
  id,
  team,
  alive: true,
  origin: { x: c.origin.x, y: c.origin.y, z: c.origin.z },
  velocity: { x: c.velocity.x, y: c.velocity.y, z: c.velocity.z },
});

/** Run `bot` against `others` for up to `seconds`; stops early when `done` returns true. Returns elapsed seconds. */
export function run(bot: SimBot, others: () => BotPerception[], w: BotWorld, seconds: number, done: () => boolean, onTick?: (t: number) => void): number {
  let think = 0;
  let t = 0;
  for (; t < seconds; t += TICK) {
    const c = bot.c;
    const self = {
      team: bot.team,
      origin: c.origin,
      velocity: c.velocity,
      yaw: c.yaw,
      onGround: c.onGround,
      onLadder: c.onLadder !== null,
      blind: 0,
      hp: 100,
      canThrow: true,
      inventory: { flash: 0, decoy: 0 },
    };
    think -= TICK;
    if (think <= 0) {
      think = BOT.thinkInterval;
      bot.brain.think(BOT.thinkInterval, self, others(), w);
    }
    const i = bot.brain.steer(TICK, self, (id) => others().find((o) => o.id === id) ?? null, w);
    c.yaw = i.yaw;
    c.pitch = i.pitch;
    c.input.forward = i.forward;
    c.input.back = i.back;
    c.input.left = i.left;
    c.input.right = i.right;
    c.input.jump = i.jump;
    c.tick(TICK);
    onTick?.(t);
    if (done()) return t;
  }
  return t;
}

/**
 * Test arena: a 2048u floor with a 192u platform at the north end (z < 0),
 * a ladder on its south face at x = 0, and a wall across the middle of the
 * floor with a gap at its east end.
 */
export function arena(): { world: World; ladder: LadderVolume; start: Vec3; ledge: Vec3; wallGapX: number } {
  const world = new World();
  const box = (min: Vec3, max: Vec3): void => {
    world.solids.push(brushFromAABB(min, max));
  };
  box(vec3(-1024, -16, -1024), vec3(1024, 0, 1024));
  box(vec3(-1024, 0, -1024), vec3(1024, 192, 0));
  // Wall at z 400..416 from x -1024 to 600: the way round is the east gap.
  box(vec3(-1024, 0, 400), vec3(600, 128, 416));
  const ladder: LadderVolume = { ...brushFromAABB(vec3(-16, 0, 0), vec3(16, 192, 6)), facing: vec3(0, 0, 1) };
  world.ladders.push(ladder);
  return { world, ladder, start: vec3(0, 0, 200), ledge: vec3(0, 192, -160), wallGapX: 800 };
}

export interface DuelOptions {
  readonly ct: SimBot;
  /** A fleeing T bot, or null for a T that stands still at `tStart`. */
  readonly t: SimBot | null;
  readonly tStart: Vec3;
  readonly world: World;
  readonly w: BotWorld;
  readonly seconds: number;
}

function botSelf(bot: SimBot): BotSelf {
  const c = bot.c;
  return { team: bot.team, origin: c.origin, velocity: c.velocity, yaw: c.yaw, onGround: c.onGround, onLadder: c.onLadder !== null, blind: 0, hp: 100, canThrow: true, inventory: { flash: 0, decoy: 0 } };
}

function apply(c: PlayerController, i: BotIntent): void {
  c.yaw = i.yaw;
  c.pitch = i.pitch;
  c.input.forward = i.forward;
  c.input.back = i.back;
  c.input.left = i.left;
  c.input.right = i.right;
  c.input.jump = i.jump;
  c.tick(TICK);
}

/**
 * CT bot against a T (bot or standing still), no rules: returns the seconds until
 * the CT's first swing that the knife hit test accepts, or `seconds` if none lands.
 */
export function duel(o: DuelOptions): number {
  const tc = o.t?.c ?? new PlayerController(o.world, { ...DEFAULT_SETTINGS }, o.tStart);
  const tView = (): BotPerception => perceive('t', 't', tc);
  const ctView = (): BotPerception => perceive('ct', 'ct', o.ct.c);
  let think = 0;
  for (let time = 0; time < o.seconds; time += TICK) {
    think -= TICK;
    const thinking = think <= 0;
    if (thinking) think = BOT.thinkInterval;
    const ctSelf = botSelf(o.ct);
    if (thinking) o.ct.brain.think(BOT.thinkInterval, ctSelf, [tView()], o.w);
    const ci = o.ct.brain.steer(TICK, ctSelf, () => tView(), o.w);
    if (o.t !== null) {
      const tSelf = botSelf(o.t);
      if (thinking) o.t.brain.think(BOT.thinkInterval, tSelf, [ctView()], o.w);
      apply(tc, o.t.brain.steer(TICK, tSelf, () => ctView(), o.w));
    } else {
      tc.tick(TICK);
    }
    apply(o.ct.c, ci);
    if (ci.knife !== null) {
      const c = o.ct.c;
      const eye = vec3(c.origin.x, c.origin.y + c.eyeHeight, c.origin.z);
      const target = { id: 't', origin: vec3(tc.origin.x, tc.origin.y, tc.origin.z), height: KNIFE_HIT.standHeight };
      if (findKnifeTarget(eye, viewForward(c.yaw, c.pitch), [target], o.w.trace) !== null) return time;
    }
  }
  return o.seconds;
}
