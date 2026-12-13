import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, PlayerController, World, brushFromAABB, vec3, type Vec3 } from '@unsurf/cs-movement';
import { angleDiff, leadPoint, viewForward, yawToward } from '../../src/chasemod/bot-brain';
import { findKnifeTarget } from '../../src/chasemod/knife-hit';
import { indexedTrace } from '../../src/chasemod/brush-index';
import { BOT, BOT_SKILL, KNIFE_HIT, LADDER_BOT } from '../../src/chasemod/chasemod.config';
import type { BotPerception, BotSkill } from '../../src/chasemod/chasemod.types';
import { buildNavGraph } from '../../src/chasemod/nav-grid';
import { TICK, arena, botWorld, duel, makeBot, perceive, run } from './bot-sim';

describe('leadPoint', () => {
  it('aims ahead of a moving target by the time to close the gap', () => {
    const p = leadPoint(vec3(0, 0, 0), vec3(0, 0, -520), vec3(250, 0, 0), 260, 10);
    expect(p.x).toBeCloseTo(500);
    expect(p.z).toBeCloseTo(-520);
  });
  it('caps the lead time', () => {
    expect(leadPoint(vec3(0, 0, 0), vec3(0, 0, -5000), vec3(100, 0, 0), 260, 0.5).x).toBeCloseTo(50);
  });
});

describe('BotBrain chasing', () => {
  it('runs round the wall, bunny hops with air strafes on the way, and knifes the T', () => {
    const { world, start } = arena();
    const nav = buildNavGraph(indexedTrace(world.solids), [start], world.ladders);
    const ct = makeBot(world, start, 'ct', 1, BOT_SKILL.hard);
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(-600, 1, 700));
    let strafed = 0;
    let swung = false;
    run(
      ct,
      () => [perceive('t', 't', t)],
      botWorld(world, nav),
      15,
      () => swung,
      () => {
        if (!ct.c.onGround && ct.c.input.left !== ct.c.input.right) strafed++;
      },
    );
    // run() only applies movement keys; ask the brain directly for the swing.
    const self = { team: 'ct' as const, origin: ct.c.origin, velocity: ct.c.velocity, yaw: ct.c.yaw, onGround: true, onLadder: false, blind: 0, hp: 100, canThrow: true, inventory: { flash: 0, decoy: 0 } };
    const w = botWorld(world, nav);
    for (let i = 0; i < 64 && !swung; i++) {
      if (i % 12 === 0) ct.brain.think(BOT.thinkInterval, self, [perceive('t', 't', t)], w);
      swung = ct.brain.steer(TICK, self, () => perceive('t', 't', t), w).knife !== null;
    }
    expect(Math.hypot(ct.c.origin.x - t.origin.x, ct.c.origin.z - t.origin.z)).toBeLessThan(BOT.swingRange + 16);
    expect(strafed).toBeGreaterThan(0);
    expect(swung).toBe(true);
  });

  it('does not swing while flashed', () => {
    const { world, start } = arena();
    const ct = makeBot(world, start, 'ct');
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(start.x, 1, start.z - 40));
    const self = { team: 'ct' as const, origin: ct.c.origin, velocity: ct.c.velocity, yaw: 0, onGround: true, onLadder: false, blind: 1, hp: 100, canThrow: true, inventory: { flash: 0, decoy: 0 } };
    const w = botWorld(world, null);
    ct.brain.think(BOT.thinkInterval, self, [perceive('t', 't', t)], w);
    for (let i = 0; i < 32; i++) expect(ct.brain.steer(TICK, self, () => perceive('t', 't', t), w).knife).toBeNull();
  });

  it('recovers from running into a wall: strafes, jumps, or backs off', () => {
    const { world } = arena();
    // No nav grid: straight at a T behind the wall pins the bot against it.
    const ct = makeBot(world, vec3(0, 0, 360), 'ct', 1, BOT_SKILL.hard);
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(0, 1, 700));
    let recovered = false;
    run(ct, () => [perceive('t', 't', t)], botWorld(world, null), 3, () => recovered, () => {
      if (ct.c.input.jump && ct.c.input.left !== ct.c.input.right) recovered = true;
    });
    expect(recovered).toBe(true);
  });
});

describe('BotBrain knifing', () => {
  it('lands swings on a T strafing side to side, by the rules hit test', () => {
    const { world } = arena();
    const w = botWorld(world, null);
    const ct = makeBot(world, vec3(0, 0, 900), 'ct', 1, BOT_SKILL.hard);
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(0, 1, 760));
    t.yaw = 0;
    let swings = 0;
    let hits = 0;
    let think = 0;
    for (let time = 0; time < 6; time += TICK) {
      // A juking T: A and D swapped every 0.4 s, standing its ground.
      const left = Math.floor(time / 0.4) % 2 === 0;
      t.input.left = left;
      t.input.right = !left;
      t.tick(TICK);
      const c = ct.c;
      const self = { team: 'ct' as const, origin: c.origin, velocity: c.velocity, yaw: c.yaw, onGround: c.onGround, onLadder: c.onLadder !== null, blind: 0, hp: 100, canThrow: true, inventory: { flash: 0, decoy: 0 } };
      think -= TICK;
      if (think <= 0) {
        think = BOT.thinkInterval;
        ct.brain.think(BOT.thinkInterval, self, [perceive('t', 't', t)], w);
      }
      const i = ct.brain.steer(TICK, self, () => perceive('t', 't', t), w);
      c.yaw = i.yaw;
      c.pitch = i.pitch;
      c.input.forward = i.forward;
      c.input.back = i.back;
      c.input.left = i.left;
      c.input.right = i.right;
      c.input.jump = i.jump;
      c.tick(TICK);
      if (i.knife !== null) {
        swings++;
        const eye = vec3(c.origin.x, c.origin.y + c.eyeHeight, c.origin.z);
        const target = { id: 't', origin: vec3(t.origin.x, t.origin.y, t.origin.z), height: KNIFE_HIT.standHeight };
        if (findKnifeTarget(eye, viewForward(c.yaw, c.pitch), [target], w.trace) !== null) hits++;
      }
    }
    expect(swings).toBeGreaterThan(3);
    expect(hits / swings).toBeGreaterThanOrEqual(0.8);
  });
});

const box = (world: World, min: Vec3, max: Vec3): void => {
  world.solids.push(brushFromAABB(min, max));
};
const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);

describe('BotBrain getting unstuck', () => {
  it('paths round a low rail instead of pressing into it at a T it can see', () => {
    const world = new World();
    box(world, vec3(-1024, -16, -1024), vec3(1024, 0, 1024));
    // Waist-high rail: the T is in plain sight over it but the hull cannot step it.
    box(world, vec3(-200, 0, -60), vec3(200, 40, -52));
    const start = vec3(0, 0, 0);
    const nav = buildNavGraph(indexedTrace(world.solids), [start], world.ladders);
    const ct = makeBot(world, start, 'ct');
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(0, 1, -130));
    run(ct, () => [perceive('t', 't', t)], botWorld(world, nav), 6, () => flat(ct.c.origin, t.origin) < BOT.swingRange);
    expect(flat(ct.c.origin, t.origin)).toBeLessThan(BOT.swingRange);
  });

  it('stays off a ladder it just failed to climb', () => {
    const { world, start, ledge } = arena();
    const nav = buildNavGraph(indexedTrace(world.solids), [start], world.ladders);
    const ends = nav.ladderEnds[0];
    expect(ends).toBeTruthy();
    if (ends === null || ends === undefined) return;
    const ct = makeBot(world, start, 'ct');
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(ledge.x, ledge.y + 1, ledge.z));
    // Pinned at the foot and never gripping: every climb times out and aborts.
    const self = { team: 'ct' as const, origin: ends.foot, velocity: vec3(0, 0, 0), yaw: 0, onGround: true, onLadder: false, blind: 0, hp: 100, canThrow: true, inventory: { flash: 0, decoy: 0 } };
    const w = botWorld(world, nav);
    let started = false;
    let abortedAt = -1;
    let restarted = false;
    let think = 0;
    for (let time = 0; time < LADDER_BOT.approachTimeout + BOT.avoidTime / 2; time += TICK) {
      think -= TICK;
      if (think <= 0) {
        think = BOT.thinkInterval;
        ct.brain.think(BOT.thinkInterval, self, [perceive('t', 't', t)], w);
      }
      ct.brain.steer(TICK, self, () => perceive('t', 't', t), w);
      const phase = ct.brain.ladderPhase;
      if (phase !== null && abortedAt >= 0) restarted = true;
      if (phase !== null) started = true;
      else if (started && abortedAt < 0) abortedAt = time;
    }
    expect(started).toBe(true);
    expect(abortedAt).toBeGreaterThan(0);
    expect(restarted).toBe(false);
  });

  it('holds the knife the tick a flash lands, before the next think', () => {
    const { world, start } = arena();
    const ct = makeBot(world, start, 'ct', 1, BOT_SKILL.hard);
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(start.x, 1, start.z - 40));
    const seeing = { team: 'ct' as const, origin: ct.c.origin, velocity: ct.c.velocity, yaw: 0, onGround: true, onLadder: false, blind: 0, hp: 100, canThrow: true, inventory: { flash: 0, decoy: 0 } };
    const flashed = { ...seeing, blind: 1 };
    const w = botWorld(world, null);
    ct.brain.think(BOT.thinkInterval, seeing, [perceive('t', 't', t)], w);
    for (let i = 0; i < 8; i++) expect(ct.brain.steer(TICK, flashed, () => perceive('t', 't', t), w).knife).toBeNull();
    // Same plan, eyes clear: in reach, so it swings.
    expect(ct.brain.steer(TICK, seeing, () => perceive('t', 't', t), w).knife).not.toBeNull();
  });

  it('routes round a gap its grid thinks is open but is blocked', () => {
    // Wall with a short middle gap and a long way round at the east end.
    const build = (blocked: boolean): World => {
      const world = new World();
      box(world, vec3(-1024, -16, -1024), vec3(1024, 0, 1024));
      box(world, vec3(-1024, 0, 400), vec3(-24, 128, 416));
      box(world, vec3(24, 0, 400), vec3(600, 128, 416));
      if (blocked) box(world, vec3(-24, 0, 400), vec3(24, 128, 416));
      return world;
    };
    const start = vec3(0, 0, 200);
    const open = build(false);
    const nav = buildNavGraph(indexedTrace(open.solids), [start], open.ladders);
    const world = build(true);
    const ct = makeBot(world, start, 'ct', 1, BOT_SKILL.hard);
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(0, 1, 700));
    run(ct, () => [perceive('t', 't', t)], botWorld(world, nav), 15, () => flat(ct.c.origin, t.origin) < BOT.swingRange);
    expect(flat(ct.c.origin, t.origin)).toBeLessThan(BOT.swingRange);
  });
});

const selfOf = (bot: { c: PlayerController; team: 'ct' | 't' }) => ({
  team: bot.team,
  origin: bot.c.origin,
  velocity: bot.c.velocity,
  yaw: bot.c.yaw,
  onGround: bot.c.onGround,
  onLadder: false,
  blind: 0,
  hp: 100, canThrow: true, inventory: { flash: 0, decoy: 0 },
});

describe('BotBrain reaction delay', () => {
  it('does not swing at a T that just came into sight until its reaction time has passed', () => {
    const { world, start } = arena();
    const skill = { ...BOT_SKILL.normal, reactionTime: 0.4, swingChance: 1, aimErrorDeg: 0, swingConeDeg: 180 };
    const ct = makeBot(world, start, 'ct', 1, skill);
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(start.x, 1, start.z - 50));
    const w = botWorld(world, null);
    const self = { ...selfOf(ct), onGround: true };
    let firstSwing = -1;
    for (let time = 0, think = 0; time < 1.5 && firstSwing < 0; time += TICK) {
      think -= TICK;
      if (think <= 0) {
        think = BOT.thinkInterval;
        ct.brain.think(BOT.thinkInterval, self, [perceive('t', 't', t)], w);
      }
      if (ct.brain.steer(TICK, self, () => perceive('t', 't', t), w).knife !== null) firstSwing = time;
    }
    expect(firstSwing).toBeGreaterThanOrEqual(skill.reactionTime - BOT.thinkInterval);
    expect(firstSwing).toBeLessThan(skill.reactionTime + 2 * BOT.thinkInterval);
  });
});

describe('BotBrain T jukes', () => {
  /** A CT that keeps `gap` u behind the fleeing T, moving `extra` u/s faster than it along the line. */
  const jukes = (gap: number, extra: number): boolean => {
    const world = new World();
    box(world, vec3(-4096, -16, -4096), vec3(4096, 0, 4096));
    const t = makeBot(world, vec3(0, 0, 0), 't', 3, { ...BOT_SKILL.normal, jukeChance: 1, reactionTime: 0 });
    const ct = () => {
      const speed = Math.hypot(t.c.velocity.x, t.c.velocity.z);
      return { id: 'ct', team: 'ct' as const, alive: true, origin: vec3(t.c.origin.x, 0, t.c.origin.z + gap), velocity: vec3(0, 0, -(speed + extra)) };
    };
    let juked = false;
    run(t, () => [ct()], botWorld(world, null), 2, () => juked, () => {
      if (t.brain.juking) juked = true;
    });
    return juked;
  };

  it('jukes when a CT closes in', () => {
    expect(jukes(250, 200)).toBe(true);
  });

  it('just runs from a CT that is far off', () => {
    expect(jukes(1500, 200)).toBe(false);
  });

  it('just runs from a CT that is near but not gaining', () => {
    expect(jukes(250, 0)).toBe(false);
  });
});

describe('BotBrain T throws', () => {
  /** Time a T facing a closing CT releases a flash, or null; the rules take throws only while `open(time)`. */
  const releaseAt = (open: (time: number) => boolean, seconds: number): { time: number; yaw: number; want: number } | null => {
    const world = new World();
    box(world, vec3(-4096, -16, -4096), vec3(4096, 0, 4096));
    const t = makeBot(world, vec3(0, 0, 0), 't', 3, { ...BOT_SKILL.easy, jukeThrowChance: 1, reactionTime: 0 });
    const w = botWorld(world, null);
    const ct = (): BotPerception => {
      const speed = Math.hypot(t.c.velocity.x, t.c.velocity.z);
      return { id: 'ct', team: 'ct', alive: true, origin: vec3(t.c.origin.x, 0, t.c.origin.z + 300), velocity: vec3(0, 0, -(speed + 200)) };
    };
    for (let time = 0, think = 0; time < seconds; time += TICK) {
      const self = { ...selfOf(t), canThrow: open(time), inventory: { flash: 2, decoy: 0 } };
      think -= TICK;
      if (think <= 0) {
        think = BOT.thinkInterval;
        t.brain.think(BOT.thinkInterval, self, [ct()], w);
      }
      const c = ct();
      const i = t.brain.steer(TICK, self, () => c, w);
      if (i.throw !== null) return { time, yaw: i.yaw, want: yawToward({ x: c.origin.x - t.c.origin.x, z: c.origin.z - t.c.origin.z }) };
      t.c.yaw = i.yaw;
      t.c.input.forward = i.forward;
      t.c.input.left = i.left;
      t.c.input.right = i.right;
      t.c.input.jump = i.jump;
      t.c.tick(TICK);
    }
    return null;
  };

  it('turns to face a closing CT before releasing a flash', () => {
    const released = releaseAt(() => true, 3);
    expect(released).not.toBeNull();
    if (released === null) return;
    expect(Math.abs(angleDiff(released.want, released.yaw))).toBeLessThanOrEqual(BOT.throwFaceDeg);
  });

  it('holds the flash through freeze and throws once the phase opens, cooldown intact', () => {
    // Longer than this T takes to throw with the phase open.
    const freeze = 4;
    const released = releaseAt((time) => time >= freeze, freeze + 3);
    expect(released).not.toBeNull();
    if (released === null) return;
    expect(released.time).toBeGreaterThanOrEqual(freeze);
    // Well inside the throw interval: no cooldown was burned on a rejected throw.
    expect(released.time - freeze).toBeLessThan(BOT.throwInterval / 2);
  });
});

describe('BotBrain CT pursuit', () => {
  it('runs down a T walking away from it', () => {
    const world = new World();
    box(world, vec3(-2048, -16, -2048), vec3(2048, 0, 2048));
    const ct = makeBot(world, vec3(0, 0, 1200), 'ct');
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(0, 1, 700));
    t.yaw = 0;
    t.input.forward = true;
    t.input.walk = true;
    const elapsed = run(ct, () => [perceive('t', 't', t)], botWorld(world, null), 10, () => flat(ct.c.origin, t.origin) < BOT.swingRange, () => t.tick(TICK));
    expect(elapsed).toBeLessThan(10);
  });

  it('caps its bunny hop speed on normal, unlike hard', () => {
    const top = (skill: BotSkill): number => {
      const { world, start } = arena();
      const nav = buildNavGraph(indexedTrace(world.solids), [start], world.ladders);
      const ct = makeBot(world, start, 'ct', 1, skill);
      const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(-600, 1, 700));
      let fastest = 0;
      run(ct, () => [perceive('t', 't', t)], botWorld(world, nav), 6, () => false, () => {
        fastest = Math.max(fastest, Math.hypot(ct.c.velocity.x, ct.c.velocity.z));
      });
      return fastest;
    };
    const normal = top(BOT_SKILL.normal);
    expect(normal).toBeLessThan(top(BOT_SKILL.hard));
    expect(normal).toBeLessThan(BOT_SKILL.normal.chaseHopMaxSpeed + 40);
  });

  it('without perfect knowledge, does not walk straight to a T it has never seen', () => {
    const world = new World();
    box(world, vec3(-2048, -16, -2048), vec3(2048, 0, 2048));
    // A tall pillar hides the T from the CT.
    box(world, vec3(-256, 0, -64), vec3(256, 256, 64));
    const start = vec3(0, 0, 600);
    const nav = buildNavGraph(indexedTrace(world.solids), [start], world.ladders);
    const w = botWorld(world, nav);
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(0, 1, -300));
    const reach = (skill: BotSkill): number => {
      const ct = makeBot(world, start, 'ct', 5, skill);
      return run(ct, () => [perceive('t', 't', t)], w, 12, () => flat(ct.c.origin, t.origin) < BOT.swingRange);
    };
    // Hard knows where the T is and runs the shortest way; normal only has wide guesses to search.
    const hard = reach(BOT_SKILL.hard);
    const normal = reach({ ...BOT_SKILL.normal, hintError: 1500, hintInterval: 100 });
    expect(hard).toBeLessThan(8);
    expect(normal).toBeGreaterThan(hard + 1);
  });
});

describe('CT bot against T bot (headless duel)', () => {
  const { world, start } = arena();
  const nav = buildNavGraph(indexedTrace(world.solids), [start], world.ladders);
  const w = botWorld(world, nav);
  const seeds = [1, 2, 3, 4, 5, 6];
  const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
  /** Pre-tuning bots: hard CT numbers, and a T that never jukes. */
  const legacyT = { ...BOT_SKILL.hard, jukeChance: 0, jukeThrowChance: 0 };

  it('a juking T survives a normal CT longer than a plain T survived the old CT', () => {
    const tStart = vec3(500, 1, 800);
    const before = seeds.map((s) => duel({ ct: makeBot(world, start, 'ct', s, BOT_SKILL.hard), t: makeBot(world, tStart, 't', s * 7 + 3, legacyT), tStart, world, w, seconds: 40 }));
    const after = seeds.map((s) => duel({ ct: makeBot(world, start, 'ct', s), t: makeBot(world, tStart, 't', s * 7 + 3), tStart, world, w, seconds: 40 }));
    expect(mean(after)).toBeGreaterThan(mean(before) * 2);
  }, 60000);

  it('a normal CT still catches a T standing still behind the wall', () => {
    const times = seeds.map((s) => duel({ ct: makeBot(world, start, 'ct', s), t: null, tStart: vec3(-600, 1, 700), world, w, seconds: 30 }));
    expect(Math.max(...times)).toBeLessThan(30);
  }, 60000);
});

describe('BotBrain with no path', () => {
  it('runs stuck recovery instead of standing idle forever', () => {
    const world = new World();
    // The CT's floor and the T's floor, split by a pit no straight run crosses.
    box(world, vec3(-512, -16, 0), vec3(512, 0, 512));
    box(world, vec3(-512, -16, -768), vec3(512, 0, -256));
    box(world, vec3(-4096, -2016, -4096), vec3(4096, -2000, 4096));
    // The grid covers only a far island, so neither bot is on it.
    box(world, vec3(2800, -16, -256), vec3(3400, 0, 256));
    const nav = buildNavGraph(indexedTrace(world.solids), [vec3(3100, 0, 0)], world.ladders);
    const start = vec3(0, 1, 256);
    const ct = makeBot(world, start, 'ct', 5, BOT_SKILL.hard);
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(0, 1, -512));
    let moved = 0;
    run(ct, () => [perceive('t', 't', t)], botWorld(world, nav), 3, () => false, () => {
      moved = Math.max(moved, Math.hypot(ct.c.origin.x - start.x, ct.c.origin.z - start.z));
    });
    expect(moved).toBeGreaterThan(BOT.stuckDist);
  });
});
