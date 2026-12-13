import { describe, expect, it } from 'vitest';
import { ItemController } from '../../src/viewmodel/ItemController';
import { DEPLOY_RISE, DRAW_CLIP, HOLSTER_TIME, INSPECT_CLIP } from '../../src/viewmodel/Viewmodel.config';
import { clipLength, clipReady, flagTime } from '../../src/viewmodel/ViewmodelData';
import type { ItemEvent } from '../../src/viewmodel/Viewmodel.types';

const STEP = 1 / 120;

/** Advance in small steps, collecting every event. */
function run(c: ItemController, seconds: number): ItemEvent[] {
  const events: ItemEvent[] = [];
  for (let t = 0; t < seconds; t += STEP) events.push(...c.update(STEP));
  return events;
}

function ready(c: ItemController): ItemController {
  run(c, HOLSTER_TIME + clipLength('nadeDraw') + 0.05);
  expect(c.state.kind).toBe('idle');
  return c;
}

describe('ItemController', () => {
  it('starts drawing the knife, then idles', () => {
    const c = new ItemController();
    expect(c.item).toBe('knife');
    expect(c.state.kind).toBe('drawing');
    ready(c);
  });

  it('switches slots through a holster then a draw', () => {
    const c = ready(new ItemController());
    c.handle({ type: 'select', item: 'flashbang' });
    expect(c.state.kind).toBe('holstering');
    const events = run(c, HOLSTER_TIME + STEP);
    expect(events).toContainEqual({ type: 'switched', item: 'flashbang' });
    expect(c.item).toBe('flashbang');
    expect(c.state.kind).toBe('drawing');
  });

  it('cycles and skips empty grenade slots', () => {
    const c = ready(new ItemController());
    c.setLoadout({ grenades: { flashbang: 0 } });
    c.handle({ type: 'cycle', dir: 1 });
    run(c, HOLSTER_TIME + STEP);
    expect(c.item).toBe('decoy');
    c.handle({ type: 'select', item: 'flashbang' });
    expect(c.state.kind).toBe('drawing');
    expect(c.nextAvailable('decoy', 1)).toBe('knife');
  });

  it('ignores F mid-inspect and cancels inspect on attack', () => {
    const c = ready(new ItemController());
    c.handle({ type: 'inspect' });
    run(c, 0.5);
    const s = c.state;
    expect(s.kind === 'inspecting' && s.t > 0.4).toBe(true);
    c.handle({ type: 'inspect' });
    const again = c.state;
    expect(again.kind === 'inspecting' && again.t > 0.4).toBe(true);
    c.handle({ type: 'primaryDown' });
    expect(c.state).toMatchObject({ kind: 'slashing', clip: 'knifeSlashPrimary' });
  });

  it('cancels inspect on switch', () => {
    const c = ready(new ItemController());
    c.handle({ type: 'inspect' });
    c.handle({ type: 'select', item: 'decoy' });
    expect(c.state.kind).toBe('holstering');
  });

  it('respects knifeAttacks = false', () => {
    const c = ready(new ItemController());
    c.setLoadout({ knifeAttacks: false });
    c.handle({ type: 'primaryDown' });
    c.handle({ type: 'secondaryDown' });
    expect(c.state.kind).toBe('idle');
  });

  it('holds cocked until release, throws once, then redraws', () => {
    const c = ready(new ItemController());
    c.handle({ type: 'select', item: 'flashbang' });
    ready(c);
    c.handle({ type: 'primaryDown' });
    run(c, clipLength('pinPull') + STEP);
    expect(c.state.kind).toBe('cocked');
    c.handle({ type: 'primaryUp' });
    const events = run(c, flagTime('throw', 'release') + STEP);
    expect(events).toEqual([{ type: 'throw', kind: 'flashbang' }]);
    expect(c.loadout.grenades.flashbang).toBe(1);
    run(c, clipLength('throw'));
    expect(c.item).toBe('flashbang');
    expect(c.state.kind).toBe('drawing');
  });

  it('keeps a cocked grenade held through releaseButtons, so a menu click does not throw it', () => {
    const c = ready(new ItemController());
    c.handle({ type: 'select', item: 'flashbang' });
    ready(c);
    c.handle({ type: 'primaryDown' });
    run(c, clipLength('pinPull') + STEP);
    expect(c.state.kind).toBe('cocked');
    // Esc drops pointer lock; the click on the menu then releases mouse1.
    c.handle({ type: 'releaseButtons' });
    c.handle({ type: 'primaryUp' });
    expect(run(c, clipLength('throw'))).toEqual([]);
    expect(c.state.kind).toBe('cocked');
    expect(c.loadout.grenades.flashbang).toBe(2);
    // Back in game: the next click throws.
    c.handle({ type: 'primaryDown' });
    c.handle({ type: 'primaryUp' });
    expect(run(c, flagTime('throw', 'release') + STEP)).toEqual([{ type: 'throw', kind: 'flashbang' }]);
  });

  it('queues a release made during the pin pull', () => {
    const c = ready(new ItemController());
    c.handle({ type: 'select', item: 'decoy' });
    ready(c);
    c.handle({ type: 'primaryDown' });
    c.handle({ type: 'primaryUp' });
    const events = run(c, clipLength('pinPull') + clipLength('throw') + STEP);
    expect(events).toContainEqual({ type: 'throw', kind: 'decoy' });
    // Last decoy gone: the hand comes back with the next available item.
    expect(c.loadout.grenades.decoy).toBe(0);
    expect(c.item).toBe('knife');
  });

  it('puts away a grenade whose slot is emptied by setLoadout', () => {
    const c = ready(new ItemController());
    c.handle({ type: 'select', item: 'decoy' });
    ready(c);
    c.setLoadout({ grenades: { decoy: 0 } });
    expect(c.state).toMatchObject({ kind: 'holstering', next: 'knife' });
  });

  it('lets an inspect cut a draw short without dropping the rig back in place', () => {
    const c = new ItemController();
    run(c, 0.25);
    const before = c.deploy();
    expect(before).toBeGreaterThan(0);
    c.handle({ type: 'inspect' });
    expect(c.state.kind).toBe('inspecting');
    // The rise keeps going on the draw's clock instead of snapping to 0.
    expect(c.deploy()).toBeCloseTo(before, 6);
    c.update(STEP);
    expect(c.deploy()).toBeLessThan(before);
    run(c, clipLength('knifeDraw'));
    expect(c.deploy()).toBe(0);
  });

  it('lowers from where a draw had got to when switching mid-draw', () => {
    const c = new ItemController();
    run(c, 0.25);
    const before = c.deploy();
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(1);
    c.handle({ type: 'select', item: 'flashbang' });
    expect(c.state.kind).toBe('holstering');
    expect(c.deploy()).toBeCloseTo(before, 6);
    c.update(STEP);
    expect(c.deploy()).toBeGreaterThan(before);
    const events: ItemEvent[] = [];
    let last = c.deploy();
    for (let t = STEP; t < HOLSTER_TIME - 1e-9; t += STEP) {
      events.push(...c.update(STEP));
      expect(c.deploy()).toBeGreaterThanOrEqual(last);
      last = c.deploy();
    }
    expect(last).toBeCloseTo(1, 2);
    events.push(...c.update(STEP));
    expect(events).toContainEqual({ type: 'switched', item: 'flashbang' });
  });

  it('still waits for the draw before an attack', () => {
    const c = new ItemController();
    run(c, 0.1);
    c.handle({ type: 'primaryDown' });
    expect(c.state.kind).toBe('drawing');
  });

  it('carries time past a boundary into the next state', () => {
    const c = ready(new ItemController());
    c.handle({ type: 'select', item: 'flashbang' });
    run(c, HOLSTER_TIME - STEP / 2);
    c.update(0.05);
    const s = c.state;
    expect(s.kind).toBe('drawing');
    if (s.kind === 'drawing') expect(s.t).toBeGreaterThan(0.04);
  });

  it('keeps the draw gate when an inspect cuts the draw short', () => {
    for (const item of ['knife', 'flashbang'] as const) {
      const c = new ItemController();
      if (item !== 'knife') {
        ready(c);
        c.handle({ type: 'select', item });
        run(c, HOLSTER_TIME + STEP);
      }
      run(c, 0.1);
      c.handle({ type: 'inspect' });
      expect(c.state.kind).toBe('inspecting');
      c.handle({ type: 'primaryDown' });
      c.handle({ type: 'secondaryDown' });
      expect(c.state.kind, item).toBe('inspecting');
      run(c, clipReady(DRAW_CLIP[item]));
      c.handle({ type: 'primaryDown' });
      expect(c.state.kind, item).toBe(item === 'knife' ? 'slashing' : 'pinPull');
    }
  });

  it('opens a gate a frame of float error early, so a press on the gate is not dropped', () => {
    const c = ready(new ItemController());
    const frame = 1 / 60;
    c.handle({ type: 'primaryDown' });
    // 24 steps of 1/60 sum to 0.39999999999999997, a hair under the 0.4 gate.
    for (let i = 0; i < Math.round(clipReady('knifeSlashPrimary') / frame); i++) c.update(frame);
    c.handle({ type: 'primaryDown' });
    const s = c.state;
    expect(s.kind).toBe('slashing');
    if (s.kind === 'slashing') expect(s.t).toBe(0);
  });

  it('raises the knife by its rise time, before the draw gate opens', () => {
    const rise = DEPLOY_RISE.knife;
    expect(rise).toBeDefined();
    if (rise === undefined) return;
    expect(rise).toBeLessThan(clipReady('knifeDraw'));
    const c = new ItemController();
    run(c, rise / 2);
    expect(c.deploy()).toBeGreaterThan(0);
    run(c, rise / 2 + STEP);
    expect(c.deploy()).toBe(0);
    c.handle({ type: 'primaryDown' });
    expect(c.state.kind).toBe('drawing');
  });
});

describe('grenade timing (unchanged by the clip re-author)', () => {
  // Gameplay gates as they were before the clips grew settle tails: the
  // clips may run longer, their `ready` keeps these.
  const GATES = { nadeDraw: 0.8, pinPull: 0.45, throw: 0.5, release: 0.1 } as const;

  it('keeps the draw, pin pull, throw and release gates', () => {
    expect(clipReady('nadeDraw')).toBeCloseTo(GATES.nadeDraw, 9);
    expect(clipLength('nadeDraw')).toBeCloseTo(GATES.nadeDraw, 9); // the deploy rise runs on it too
    expect(clipReady('pinPull')).toBeCloseTo(GATES.pinPull, 9);
    expect(clipReady('throw')).toBeCloseTo(GATES.throw, 9);
    expect(flagTime('throw', 'release')).toBeCloseTo(GATES.release, 9);
    expect(clipLength('pinPull')).toBeGreaterThanOrEqual(GATES.pinPull);
    expect(clipLength('throw')).toBeGreaterThanOrEqual(GATES.throw);
  });

  it('throws at the pin pull gate, releases 0.1 s in and redraws at the throw gate', () => {
    const c = ready(new ItemController());
    c.handle({ type: 'select', item: 'flashbang' });
    run(c, HOLSTER_TIME + clipLength('nadeDraw') + 0.05);
    c.handle({ type: 'primaryDown' });
    c.handle({ type: 'primaryUp' });
    // Step until each boundary and note the time it fell on.
    let now = 0;
    const until = (done: (events: ItemEvent[]) => boolean): number => {
      for (let n = 0; n < 1000; n++) {
        now += STEP;
        if (done(c.update(STEP))) return now;
      }
      throw new Error('boundary never reached');
    };
    const thrown = until(() => c.state.kind === 'throwing');
    const released = until((events) => events.some((e) => e.type === 'throw'));
    const redrawn = until(() => c.state.kind === 'drawing');
    expect(Math.abs(thrown - GATES.pinPull)).toBeLessThanOrEqual(STEP + 1e-9);
    expect(Math.abs(released - GATES.pinPull - GATES.release)).toBeLessThanOrEqual(STEP + 1e-9);
    expect(Math.abs(redrawn - GATES.pinPull - GATES.throw)).toBeLessThanOrEqual(STEP + 1e-9);
  });

  it('allows the pin pull only once the draw gate has passed', () => {
    const c = ready(new ItemController());
    c.handle({ type: 'select', item: 'decoy' });
    run(c, HOLSTER_TIME + GATES.nadeDraw - 0.02);
    c.handle({ type: 'primaryDown' });
    expect(c.state.kind).toBe('drawing');
    run(c, 0.04);
    c.handle({ type: 'primaryDown' });
    expect(c.state.kind).toBe('pinPull');
  });

  it('plays each grenade its own inspect', () => {
    expect(INSPECT_CLIP.flashbang).toBe('flashInspect');
    expect(INSPECT_CLIP.decoy).toBe('decoyInspect');
  });
});
