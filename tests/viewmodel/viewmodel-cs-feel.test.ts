// Ported from the web game's tests/viewmodel-cs-feel.test.ts. Blocks that drive ViewmodelClipPlayer
// or clip-smoothness (three.js quaternion blending) are not ported; the
// terminal viewmodel blends in 2D instead.
// CS-feel engine rules for the viewmodel's item state machine and clip
// player. Gates are read from the shipped clip library, never hard-coded.

import { describe, expect, it } from 'vitest';
import { ItemController, deployEase } from '../../src/viewmodel/ItemController';
import { COCKED_IDLE, DEPLOY_EASE, DEPLOY_RISE, DRAW_CLIP, HOLSTER_TIME, KNIFE_ATTACK_INPUT } from '../../src/viewmodel/Viewmodel.config';
import { LIBRARY, clipLength, clipReady, flagTime } from '../../src/viewmodel/ViewmodelData';
import { mulberry32 } from '../../src/viewmodel/clip-select';
import type { ItemEvent, ItemInput } from '../../src/viewmodel/Viewmodel.types';

const STEP = 1 / 120;

const FRAME_60 = 1 / 60;

function run(c: ItemController, seconds: number, step = STEP): ItemEvent[] {
  const events: ItemEvent[] = [];
  for (let t = 0; t < seconds - 1e-9; t += step) events.push(...c.update(step));
  return events;
}

const controller = (): ItemController => new ItemController({ rng: mulberry32(7) });

/** A knife idling after its draw. */
function idleKnife(): ItemController {
  const c = controller();
  run(c, clipLength('knifeDraw') + 0.05);
  expect(c.state.kind).toBe('idle');
  return c;
}

/** A flashbang idling after its draw. */
function idleFlash(): ItemController {
  const c = idleKnife();
  c.handle({ type: 'select', item: 'flashbang' });
  run(c, HOLSTER_TIME + clipLength('nadeDraw') + 0.05);
  expect(c.state.kind).toBe('idle');
  return c;
}

const click = (c: ItemController, down: ItemInput['type'], up: ItemInput['type']): ItemEvent[] => {
  const events = c.handle({ type: down } as ItemInput);
  c.handle({ type: up } as ItemInput);
  return events;
};

const slashes = (events: readonly ItemEvent[]): number => events.filter((e) => e.type === 'slash').length;

describe('draw rise (issue 1, knife round 2 item 8)', () => {
  it('rises every item fast with an ease-out, inside its draw gate', () => {
    for (const kind of ['knife', 'flashbang', 'decoy'] as const) {
      const rise = DEPLOY_RISE[kind];
      expect(rise).toBeDefined();
      if (rise === undefined) return;
      expect(rise).toBeLessThanOrEqual(0.3 + 1e-9);
      expect(rise).toBeLessThan(clipReady(DRAW_CLIP[kind]));
      expect(DEPLOY_EASE[kind]).toBe('outCubic');
    }
    expect(clipReady('knifeDraw')).toBe(0.65);
    // Ease-out: leaves at full speed (slope 3), lands at rest.
    const h = 1e-6;
    expect(deployEase('outCubic', h) / h).toBeCloseTo(3, 4);
    expect((1 - deployEase('outCubic', 1 - h)) / h).toBeLessThan(1e-4);
  });

  it('has the grenade most of the way up 0.15 s after the key, and the draw gate where it was', () => {
    const c = idleKnife();
    c.handle({ type: 'select', item: 'flashbang' });
    let before = c.deploy();
    let t = 0;
    let pulled = -1;
    for (; t < 1.2; t += STEP) {
      c.update(STEP);
      const d = c.deploy();
      // Down through the 0.05 s holster, then up through the rise: steep, never a jump.
      expect(Math.abs(d - before)).toBeLessThan(0.3);
      before = d;
      if (Math.abs(t + STEP - 0.15) < 1e-9) expect(d).toBeLessThan(0.4);
      if (pulled < 0 && c.item === 'flashbang' && c.state.kind === 'drawing') {
        c.handle({ type: 'primaryDown' });
        const after: string = c.state.kind;
        if (after === 'pinPull') pulled = t + STEP;
        else c.handle({ type: 'primaryUp' });
      }
    }
    expect(Math.abs(pulled - HOLSTER_TIME - clipReady('nadeDraw'))).toBeLessThanOrEqual(STEP + 1e-9);
  });
});

describe('knife attack input (issue 3)', () => {
  it('repeats a held slash at each gate, carrying the overshoot', () => {
    const c = idleKnife();
    const events = [...c.handle({ type: 'primaryDown' })];
    const starts: number[] = [0];
    let now = 0;
    let s = c.state;
    while (now < 2) {
      events.push(...c.update(STEP));
      now += STEP;
      if (c.state !== s) {
        if (s.kind !== 'slashing') throw new Error('expected a slash');
        const next = c.state;
        if (next.kind !== 'slashing') throw new Error(`expected a repeat, got ${next.kind}`);
        // The new slash starts at the old one's gate, not at the frame.
        expect(next.t).toBeCloseTo(now - starts[starts.length - 1] - LIBRARY.ready(s.clip), 9);
        starts.push(now - next.t);
        s = next;
      }
    }
    expect(starts.length).toBe(slashes(events));
    expect(starts.length).toBeGreaterThanOrEqual(Math.floor(2 / clipReady('knifeSlashPrimary')));
    c.handle({ type: 'primaryUp' });
    expect(slashes(run(c, 2))).toBe(0);
    expect(c.state.kind).toBe('idle');
  });

  it('repeats a held stab at its gate', () => {
    const c = idleKnife();
    const events = [...c.handle({ type: 'secondaryDown' })];
    events.push(...run(c, clipReady('knifeSlashSecondary') + STEP));
    expect(slashes(events)).toBe(2);
    expect(events.every((e) => e.type !== 'slash' || e.action === 'knifeSlashSecondary')).toBe(true);
    c.handle({ type: 'secondaryUp' });
    expect(slashes(run(c, 2))).toBe(0);
  });

  it('keeps a press made within the buffer before the gate and drops an earlier one', () => {
    const { buffer } = KNIFE_ATTACK_INPUT;
    expect(buffer).toBeGreaterThan(0.1 - 1e-9);
    expect(buffer).toBeLessThan(0.15 + 1e-9);
    for (const [down, up, action] of [
      ['primaryDown', 'primaryUp', 'knifeSlashPrimary'],
      ['secondaryDown', 'secondaryUp', 'knifeSlashSecondary'],
    ] as const) {
      const gate = clipReady(action);
      const attempt = (early: number): number => {
        const c = idleKnife();
        let n = slashes(click(c, down, up));
        n += slashes(run(c, gate - early));
        n += slashes(click(c, down, up));
        return n + slashes(run(c, early + 0.05));
      };
      expect(attempt(buffer - 2 * STEP), action).toBe(2);
      expect(attempt(buffer + 2 * STEP), action).toBe(1);
    }
  });

  it('starts a buffered press at the gate itself', () => {
    const c = idleKnife();
    click(c, 'primaryDown', 'primaryUp');
    const first = c.state;
    if (first.kind !== 'slashing') throw new Error('expected a slash');
    run(c, clipReady(first.clip) - 0.05);
    click(c, 'primaryDown', 'primaryUp');
    expect(c.state).toBe(first);
    run(c, 0.05 + STEP);
    const s = c.state;
    expect(s.kind === 'slashing' && s !== first).toBe(true);
    if (s.kind === 'slashing') expect(s.t).toBeLessThanOrEqual(STEP + 1e-9);
  });

  it('forgets held buttons when focus or pointer lock is lost', () => {
    const c = idleKnife();
    c.handle({ type: 'primaryDown' });
    c.handle({ type: 'releaseButtons' });
    expect(slashes(run(c, 2))).toBe(0);
  });

  it('does not repeat or buffer grenade pin pulls', () => {
    const c = idleKnife();
    c.handle({ type: 'select', item: 'flashbang' });
    run(c, HOLSTER_TIME + clipReady('nadeDraw') - 0.05);
    click(c, 'primaryDown', 'primaryUp');
    run(c, 0.1);
    expect(c.state.kind).not.toBe('pinPull');
  });
});

describe('holster (issue 5)', () => {
  it('switches within 0.05 s, three frames at 60 fps, from a fully lowered rig', () => {
    expect(HOLSTER_TIME).toBeGreaterThan(0);
    expect(HOLSTER_TIME).toBeLessThanOrEqual(0.05);
    const c = idleKnife();
    c.handle({ type: 'select', item: 'flashbang' });
    let frames = 0;
    while (c.item === 'knife') {
      c.update(FRAME_60);
      frames++;
    }
    expect(frames).toBe(Math.round(HOLSTER_TIME / FRAME_60));
    // The new item's pose replaces the old one only while the rig is out of view.
    expect(c.deploy()).toBeGreaterThan(0.95);
  });
});

describe('cocked grenade (issue 8)', () => {
  it('overlays an idle loop of the held grenade, fading in from zero', () => {
    const loop = LIBRARY.idles.flashbang.map((l) => l.clip);
    expect(loop).toContain(COCKED_IDLE.clip);
    expect(LIBRARY.idles.decoy.map((l) => l.clip)).toContain(COCKED_IDLE.clip);
    const c = idleFlash();
    c.handle({ type: 'primaryDown' });
    run(c, clipLength('pinPull') + STEP);
    expect(c.state.kind).toBe('cocked');
    const first = c.request();
    expect(first?.overlay?.name).toBe(COCKED_IDLE.clip);
    expect(first?.overlay?.weight ?? 1).toBeLessThan(0.05);
    expect(first?.t).toBe(clipLength('pinPull'));
    run(c, COCKED_IDLE.fadeIn + 1);
    const later = c.request();
    expect(later?.overlay?.weight).toBe(1);
    expect((later?.overlay?.t ?? 0) - (first?.overlay?.t ?? 0)).toBeCloseTo(COCKED_IDLE.fadeIn + 1, 1);
  });

  it('keeps the throw and release timing of a long hold', () => {
    const c = idleFlash();
    c.handle({ type: 'primaryDown' });
    run(c, 2);
    expect(c.state.kind).toBe('cocked');
    c.handle({ type: 'primaryUp' });
    expect(c.state.kind).toBe('throwing');
    let now = 0;
    let released = -1;
    while (c.state.kind === 'throwing') {
      if (c.update(STEP).some((e) => e.type === 'throw')) released = now + STEP;
      now += STEP;
    }
    expect(Math.abs(released - flagTime('throw', 'release'))).toBeLessThanOrEqual(STEP + 1e-9);
    expect(Math.abs(now - clipReady('throw'))).toBeLessThanOrEqual(STEP + 1e-9);
  });

});

describe('throw follow-through slot (issue 10)', () => {
  const throwToRelease = (): ItemController => {
    const c = idleFlash();
    click(c, 'primaryDown', 'primaryUp');
    for (let n = 0; n < 1000 && !c.update(STEP).some((e) => e.type === 'throw'); n++);
    const s = c.state;
    expect(s.kind === 'throwing' && s.released).toBe(true);
    return c;
  };

  it('draws a slot picked after the release when the throw is ready, with no holster', () => {
    const c = throwToRelease();
    c.handle({ type: 'select', item: 'knife' });
    expect(c.state.kind).toBe('throwing');
    const events = run(c, clipReady('throw'));
    expect(events).toContainEqual({ type: 'switched', item: 'knife' });
    expect(c.item).toBe('knife');
    expect(c.state.kind).toBe('drawing');
  });

  it('lets a later pick replace the queued one, and the held grenade cancel it', () => {
    const c = throwToRelease();
    c.handle({ type: 'select', item: 'knife' });
    c.handle({ type: 'select', item: 'decoy' });
    run(c, clipReady('throw'));
    expect(c.item).toBe('decoy');

    const d = throwToRelease();
    d.handle({ type: 'select', item: 'knife' });
    d.handle({ type: 'select', item: 'flashbang' }); // one left: redraw it
    const events = run(d, clipReady('throw'));
    expect(d.item).toBe('flashbang');
    expect(events.some((e) => e.type === 'switched')).toBe(false);
  });
});

