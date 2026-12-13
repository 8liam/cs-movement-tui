import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, PlayerController, brushFromAABB, vec3, type LadderVolume } from '@unsurf/cs-movement';
import { ladderStep, startLadder, type LadderTask } from '../../src/chasemod/bot-ladder';
import { indexedTrace } from '../../src/chasemod/brush-index';
import { LADDER_BOT } from '../../src/chasemod/chasemod.config';
import { buildNavGraph } from '../../src/chasemod/nav-grid';
import { arena, botWorld, makeBot, perceive, run } from './bot-sim';

// Ladder on the +Z face of a wall at z = 0: climb by facing -Z (yaw 0).
const LADDER: LadderVolume = { ...brushFromAABB(vec3(-16, 0, 0), vec3(16, 192, 6)), facing: vec3(0, 0, 1) };
const FOOT = vec3(0, 0, 25);
const TOP = vec3(0, 192, -40);
const up = (): LadderTask => startLadder(LADDER, FOOT, TOP, 'up');
const sense = (y: number, z: number, onLadder: boolean, onGround: boolean) => ({ origin: vec3(0, y, z), onLadder, onGround });

describe('ladderStep going up', () => {
  it('walks into the face square on, then climbs looking 45 degrees up once gripped', () => {
    const a = ladderStep(up(), sense(0, 25, false, true), 0.01);
    expect(a.task.phase).toBe('approach');
    expect(a.control).toMatchObject({ forward: true, jump: false });
    expect(a.control.yaw).toBeCloseTo(0);
    const b = ladderStep(a.task, sense(10, 19, true, false), 0.01);
    expect(b.task.phase).toBe('climb');
    expect(b.control).toMatchObject({ yaw: 0, pitch: LADDER_BOT.climbPitch, forward: true, jump: false });
  });

  it('never presses jump while gripping (a jump pushes off along facing)', () => {
    let task: LadderTask = { ...up(), phase: 'climb' };
    for (let y = 0; y < 180; y += 10) {
      const r = ladderStep(task, sense(y, 19, true, false), 0.05);
      expect(r.control.jump).toBe(false);
      task = r.task;
    }
  });

  it('tops out onto the ledge and finishes there', () => {
    const climb: LadderTask = { ...up(), phase: 'climb' };
    const exit = ladderStep(climb, sense(LADDER.max.y, 19, false, false), 0.01);
    expect(exit.task.phase).toBe('exit');
    expect(exit.control.forward).toBe(true);
    expect(exit.control.pitch).toBe(0);
    const done = ladderStep(exit.task, sense(TOP.y, TOP.z + 4, false, true), 0.01);
    expect(done.task.phase).toBe('done');
  });

  it('retries after falling off, then gives up', () => {
    let task: LadderTask = { ...up(), phase: 'climb' };
    for (let i = 0; i < LADDER_BOT.maxRetries; i++) {
      task = ladderStep(task, sense(0, 25, false, true), 0.01).task;
      expect(task.phase).toBe('approach');
      task = { ...task, phase: 'climb' };
    }
    expect(ladderStep(task, sense(0, 25, false, true), 0.01).task.phase).toBe('abort');
  });

  it('aborts an approach that never grips', () => {
    expect(ladderStep(up(), sense(0, 80, false, true), LADDER_BOT.approachTimeout + 0.1).task.phase).toBe('abort');
  });

  it('jumps for a ladder whose bottom hangs above the hull', () => {
    const hanging: LadderVolume = { ...LADDER, min: vec3(-16, 100, 0) };
    const r = ladderStep(startLadder(hanging, FOOT, TOP, 'up'), sense(0, 25, false, true), 0.01);
    expect(r.control.jump).toBe(true);
  });
});

describe('ladderStep going down', () => {
  const down = (): LadderTask => startLadder(LADDER, FOOT, TOP, 'down');
  it('faces out and looks down to descend', () => {
    const r = ladderStep({ ...down(), phase: 'climb' }, sense(100, 19, true, false), 0.01);
    expect(r.control.pitch).toBe(-LADDER_BOT.climbPitch);
    expect(r.control.forward).toBe(true);
    expect(Math.abs(r.control.yaw)).toBeCloseTo(180);
    expect(r.control.jump).toBe(false);
  });
  it('pushes off at the bottom, where the floor stops the descent', () => {
    const r = ladderStep({ ...down(), phase: 'climb' }, sense(FOOT.y + 2, 19, true, true), 0.01);
    expect(r.control.jump).toBe(true);
  });
  it('is done standing at the foot', () => {
    expect(ladderStep({ ...down(), phase: 'climb' }, sense(FOOT.y, 30, false, true), 0.01).task.phase).toBe('done');
  });
});

describe('bot on a real ladder', () => {
  it('a CT climbs the arena ladder and reaches a T on the ledge', () => {
    const { world, start, ledge } = arena();
    const nav = buildNavGraph(indexedTrace(world.solids), [start], world.ladders);
    expect(nav.ladderEnds[0]).not.toBeNull();
    const ct = makeBot(world, start, 'ct');
    const t = new PlayerController(world, { ...DEFAULT_SETTINGS }, vec3(ledge.x, ledge.y + 1, ledge.z));
    let climbed = false;
    const time = run(
      ct,
      () => [perceive('t', 't', t)],
      botWorld(world, nav),
      10,
      () => ct.c.onGround && ct.c.origin.y > 190 && Math.hypot(ct.c.origin.x - t.origin.x, ct.c.origin.z - t.origin.z) < 96,
      () => {
        if (ct.c.onLadder !== null) climbed = true;
      },
    );
    expect(climbed).toBe(true);
    expect(time).toBeLessThan(10);
  });
});
