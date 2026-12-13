// Ported from the web game's tests/viewmodel-clip-features.test.ts. Blocks that drive ViewmodelClipPlayer
// or clip-smoothness (three.js quaternion blending) are not ported; the
// terminal viewmodel blends in 2D instead.
// Idle loops, clip variants and the off-hand channels, on synthetic clip
// files (the shipped clips are authored elsewhere and must not change here).

import { describe, expect, it } from 'vitest';
import { CHANNELS, emptyFrame, sampleChannel, sampleClip } from '../../src/viewmodel/ViewmodelClip';
import { ItemController } from '../../src/viewmodel/ItemController';
import { IdleLooper, VariantPicker, drawWeighted, mulberry32 } from '../../src/viewmodel/clip-select';
import { CLIP_META, LIBRARY, ClipLibrary, parseClipFiles } from '../../src/viewmodel/ViewmodelData';
import { IDLE_BLEND_IN } from '../../src/viewmodel/ViewmodelClip.config';
import { HOLSTER_TIME } from '../../src/viewmodel/Viewmodel.config';
import {
  CLIP_NAMES,
  ITEM_KINDS,
  type ClipId,
  type IdleLoopState,
} from '../../src/viewmodel/Viewmodel.types';

const BASE = Object.fromEntries(CLIP_NAMES.map((n) => [n, [{ t: 0 }, { t: 1 }]]));

const LOOP_A = {
  idle: ['knife'],
  tracks: 'sparse',
  keys: [
    { t: 0, handRot: [0, 0, 0], armPos: [0, 0, 0], curl: { middle: [0, 0] } },
    { t: 0.5, handRot: [3, -2, 1], curl: { middle: [8, 4] } },
    { t: 1.1, armPos: [0.003, -0.002, 0.001], handRot: [-2, 1, 0] },
    { t: 1.6, handRot: [0, 0, 0], armPos: [0, 0, 0], curl: { middle: [0, 0] } },
  ],
};
const LOOP_B = {
  idle: ['knife'],
  weight: 3,
  tracks: 'sparse',
  keys: [
    { t: 0, armRot: [0, 0, 0], curl: { thumb: [0, 0, 0] } },
    { t: 0.6, armRot: [0, 2, -1], curl: { thumb: [4, 2, 0] } },
    { t: 1.2, armRot: [0, 0, 0], curl: { thumb: [0, 0, 0] } },
  ],
};
const LOOP_C = { idle: ['knife'], keys: [{ t: 0 }, { t: 0.45, handRot: [0, 0, 2] }, { t: 0.9 }] };

/** Synthetic files: slash and stab variants, a draw variant, a throw variant and three knife idle loops. */
const FILES = [
  {
    ...BASE,
    knifeDraw: { ready: 0.5, variants: ['knifeDrawB'], keys: [{ t: 0 }, { t: 0.8 }] },
    knifeDrawB: { ready: 0.3, keys: [{ t: 0 }, { t: 0.6 }] },
    knifeSlashPrimary: { ready: 0.4, variants: ['slashB'], keys: [{ t: 0 }, { t: 0.2, armRot: [0, 0, 30] }, { t: 0.7 }] },
    slashB: { ready: 0.25, keys: [{ t: 0 }, { t: 0.15, armRot: [0, 0, -30] }, { t: 0.5 }] },
    knifeSlashSecondary: { ready: 0.9, pick: 'random', variants: ['stabB', 'stabC'], keys: [{ t: 0 }, { t: 1 }] },
    stabB: { ready: 0.8, keys: [{ t: 0 }, { t: 1 }] },
    stabC: { ready: 0.7, weight: 2, keys: [{ t: 0 }, { t: 1 }] },
    nadeDraw: { ready: 0.8, keys: [{ t: 0 }, { t: 0.8 }] },
    pinPull: { ready: 0.45, keys: [{ t: 0 }, { t: 0.6 }] },
    throw: { ready: 0.5, pick: 'alternate', variants: ['throwB'], keys: [{ t: 0 }, { t: 0.1, release: 1 }, { t: 0.7 }] },
    throwB: { ready: 0.6, keys: [{ t: 0 }, { t: 0.2, release: 1 }, { t: 0.8 }] },
    idleA: LOOP_A,
    idleB: LOOP_B,
    idleC: LOOP_C,
  },
];
const PARSED = parseClipFiles(FILES);
const LIB = new ClipLibrary(PARSED);

const STEP = 1 / 120;
function run(c: ItemController, seconds: number): void {
  for (let t = 0; t < seconds - 1e-9; t += STEP) c.update(STEP);
}

const controller = (seed = 1): ItemController => new ItemController({ library: LIB, rng: mulberry32(seed) });

describe('clip files with variants and idle loops', () => {
  it('reads variant sets, picks and weights, and idle loops per item', () => {
    expect(PARSED.variants.knifeSlashPrimary).toEqual({ clips: ['knifeSlashPrimary', 'slashB'], weights: [1, 1], pick: 'alternate' });
    expect(PARSED.variants.knifeSlashSecondary).toEqual({ clips: ['knifeSlashSecondary', 'stabB', 'stabC'], weights: [1, 1, 2], pick: 'random' });
    expect(PARSED.variants.knifeInspect.clips).toEqual(['knifeInspect']);
    expect(PARSED.idles.knife).toEqual([
      { clip: 'idleA', weight: 1 },
      { clip: 'idleB', weight: 3 },
      { clip: 'idleC', weight: 1 },
    ]);
    expect(PARSED.idles.flashbang).toEqual([]);
    expect(PARSED.meta.idleA).toEqual({ blendIn: IDLE_BLEND_IN, ready: 1.6, loop: true });
    expect(PARSED.meta.slashB.loop).toBe(false);
  });

  it('ships the knife slash pair as the only variant, and loops only as idles', () => {
    expect(LIBRARY.variants.knifeSlashPrimary).toEqual({ clips: ['knifeSlashPrimary', 'knifeSlashBackhand'], weights: [1, 1], pick: 'alternate' });
    expect(CLIP_META.knifeSlashBackhand.ready).toBe(CLIP_META.knifeSlashPrimary.ready);
    for (const name of CLIP_NAMES) if (name !== 'knifeSlashPrimary') expect(LIBRARY.variants[name].clips).toEqual([name]);
    expect(LIBRARY.idles.knife.map((l) => l.clip)).toEqual(['knifeIdleRegrip', 'knifeIdleThumb', 'knifeIdleDrift']);
    for (const name of CLIP_NAMES) expect(CLIP_META[name].loop).toBe(false);
    for (const item of ITEM_KINDS) for (const { clip } of LIBRARY.idles[item]) expect(CLIP_META[clip].loop).toBe(true);
  });

  it('holds the idle pose on an item without idle loops', () => {
    const c = new ItemController({ library: new ClipLibrary(parseClipFiles([BASE])), rng: mulberry32(1) });
    run(c, 1.5);
    expect(c.state).toEqual({ kind: 'idle', loop: null });
    expect(c.request()).toBeNull();
  });

  it('rejects bad variants and idle loops loudly', () => {
    const bad = (extra: Record<string, unknown>): (() => unknown) => () => parseClipFiles([{ ...BASE, ...extra }]);
    expect(bad({ slashB: [{ t: 0 }, { t: 1 }] })).toThrow(/not a known clip name, a variant or an idle loop/);
    expect(bad({ knifeDraw: { variants: ['missing'], keys: [{ t: 0 }, { t: 1 }] } })).toThrow(/no clip file defines/);
    expect(bad({ knifeDraw: { variants: ['knifeInspect'], keys: [{ t: 0 }, { t: 1 }] } })).toThrow(/required clip/);
    expect(bad({ knifeDraw: { pick: 'shuffle', keys: [{ t: 0 }, { t: 1 }] } })).toThrow(/pick/);
    expect(
      bad({ knifeDraw: { variants: ['b'], keys: [{ t: 0 }, { t: 1 }] }, knifeInspect: { variants: ['b'], keys: [{ t: 0 }, { t: 1 }] }, b: [{ t: 0 }, { t: 1 }] }),
    ).toThrow(/already a variant/);
    expect(bad({ knifeDraw: { variants: ['b'], keys: [{ t: 0 }, { t: 1 }] }, b: { variants: ['c'], keys: [{ t: 0 }, { t: 1 }] } })).toThrow(/cannot have variants/);
    expect(bad({ knifeDraw: { variants: ['b'], keys: [{ t: 0 }, { t: 1 }] }, b: { weight: 0, keys: [{ t: 0 }, { t: 1 }] } })).toThrow(/weight/);
    expect(bad({ idleX: { idle: ['spoon'], keys: [{ t: 0 }, { t: 1 }] } })).toThrow(/idle\[0\]/);
    expect(bad({ knifeDraw: { idle: ['knife'], keys: [{ t: 0 }, { t: 1 }] } })).toThrow(/only for extra clips/);
    expect(bad({ idleX: { idle: ['knife'], keys: [{ t: 0.1 }, { t: 1 }] } })).toThrow(/must be 0/);
    expect(bad({ idleX: { idle: ['knife'], keys: [{ t: 0, spin: 0 }, { t: 1, spin: 0 }] } })).toThrow(/spin/);
    expect(bad({ idleX: { idle: ['knife'], keys: [{ t: 0 }, { t: 1, release: 1 }] } })).toThrow(/release/);
    expect(bad({ idleX: { idle: ['knife'], keys: [{ t: 0, handRot: [0, 0, 0] }, { t: 1, handRot: [1, 0, 0] }] } })).toThrow(/seam/);
    expect(bad({ idleX: { idle: ['knife'], tracks: 'sparse', keys: [{ t: 0, handRot: [0, 0, 0] }, { t: 0.5, handRot: [0, 0, 0] }, { t: 1 }] } })).toThrow(
      /keyed at 0 and at the loop end/,
    );
    expect(bad({ idleX: { idle: ['knife'], keys: [{ t: 0, handRot: [0, 0, 0], ease: 'inOut' }, { t: 0.5, handRot: [2, 0, 0] }, { t: 1, handRot: [0, 0, 0] }] } })).toThrow(
      /auto/,
    );
    expect(bad({ throw: { variants: ['throwB'], keys: [{ t: 0 }, { t: 0.1, release: 1 }, { t: 0.7 }] }, throwB: [{ t: 0 }, { t: 0.8 }] })).toThrow(/must set release/);
  });

  it('carries blendFrom to variants on both sides', () => {
    const lib = parseClipFiles([
      {
        ...BASE,
        knifeInspect: { variants: ['inspectB'], keys: [{ t: 0 }, { t: 1 }] },
        inspectB: [{ t: 0 }, { t: 1 }],
        knifeSlashPrimary: { variants: ['slashB'], blendFrom: { knifeInspect: 0.09 }, keys: [{ t: 0 }, { t: 1 }] },
        slashB: [{ t: 0 }, { t: 1 }],
      },
    ]);
    expect(lib.meta.knifeSlashPrimary.blendFrom).toEqual({ knifeInspect: 0.09, inspectB: 0.09 });
    expect(lib.meta.slashB.blendFrom).toEqual({ knifeInspect: 0.09, inspectB: 0.09 });
  });
});

describe('variant picks', () => {
  it('alternates in list order', () => {
    const p = new VariantPicker(PARSED.variants, mulberry32(7));
    expect([0, 1, 2, 3, 4].map(() => p.pick('knifeSlashPrimary'))).toEqual(['knifeSlashPrimary', 'slashB', 'knifeSlashPrimary', 'slashB', 'knifeSlashPrimary']);
    expect(p.pick('knifeInspect')).toBe('knifeInspect');
  });

  it('draws random variants by weight, never the same twice in a row, the same for the same seed', () => {
    const seq = (seed: number): ClipId[] => {
      const p = new VariantPicker(PARSED.variants, mulberry32(seed));
      return Array.from({ length: 3000 }, () => p.pick('knifeSlashSecondary'));
    };
    const a = seq(42);
    expect(seq(42)).toEqual(a);
    expect(seq(43)).not.toEqual(a);
    for (let i = 1; i < a.length; i++) expect(a[i]).not.toBe(a[i - 1]);
    // Without repeats, each pick is drawn from the other two by weight: stabC (2) comes up most.
    const count = (c: ClipId): number => a.filter((x) => x === c).length;
    expect(count('stabC')).toBeGreaterThan(count('stabB'));
    expect(count('stabC')).toBeGreaterThan(count('knifeSlashSecondary'));
  });

  it('draws by weight when no repeat is excluded', () => {
    const rng = mulberry32(5);
    const n = 20000;
    let b = 0;
    for (let i = 0; i < n; i++) if (drawWeighted(['a', 'b'], [1, 3], null, rng) === 'b') b++;
    expect(b / n).toBeCloseTo(0.75, 1);
    expect(drawWeighted(['only'], [1], 'only', rng)).toBe('only');
  });
});

describe('item controller with variants', () => {
  it('alternates slash variants and gates the next attack on the chosen clip', () => {
    const c = controller();
    run(c, 1);
    expect(c.state.kind).toBe('idle');
    const slashes: { clip: ClipId; action: string; gate: number }[] = [];
    c.handle({ type: 'primaryDown' });
    for (let n = 0; n < 4; n++) {
      const s = c.state;
      if (s.kind !== 'slashing') throw new Error('expected a slash');
      // Hold the button: the press that is taken starts the next slash, at this clip's ready time.
      let waited = 0;
      while (c.state === s) {
        c.update(STEP);
        waited += STEP;
        c.handle({ type: 'primaryDown' });
      }
      slashes.push({ clip: s.clip, action: s.action, gate: waited });
    }
    expect(slashes.map((s) => s.clip)).toEqual(['knifeSlashPrimary', 'slashB', 'knifeSlashPrimary', 'slashB']);
    expect(slashes.every((s) => s.action === 'knifeSlashPrimary')).toBe(true);
    expect(Math.abs(slashes[0].gate - 0.4)).toBeLessThanOrEqual(STEP + 1e-9);
    expect(Math.abs(slashes[1].gate - 0.25)).toBeLessThanOrEqual(STEP + 1e-9);
  });

  it('ends a slash at its variant clip length and plays its own clip in the request', () => {
    const c = controller();
    run(c, 1);
    c.handle({ type: 'primaryDown' });
    c.handle({ type: 'primaryUp' });
    run(c, 1);
    c.handle({ type: 'primaryDown' }); // slashB, 0.5 s long
    c.handle({ type: 'primaryUp' });
    expect(c.request()).toEqual({ name: 'slashB', t: 0 });
    run(c, 0.45);
    expect(c.state.kind).toBe('slashing');
    run(c, 0.1);
    expect(c.state.kind).toBe('idle');
  });

  it('times release, redraw and the draw gate from the chosen throw and draw variants', () => {
    const c = controller();
    run(c, 1);
    c.handle({ type: 'select', item: 'flashbang' });
    run(c, HOLSTER_TIME + 1);
    const throwAt = (): { release: number; redraw: number; clip: ClipId } => {
      c.handle({ type: 'primaryDown' });
      c.handle({ type: 'primaryUp' });
      run(c, 0.45);
      const s = c.state;
      if (s.kind !== 'throwing') throw new Error(`expected a throw, got ${s.kind}`);
      let now = s.t;
      let release = -1;
      while (c.state.kind === 'throwing') {
        if (c.update(STEP).some((e) => e.type === 'throw')) release = now + STEP;
        now += STEP;
      }
      return { release, redraw: now, clip: s.clip };
    };
    const a = throwAt();
    run(c, 1);
    const b = throwAt();
    expect([a.clip, b.clip]).toEqual(['throw', 'throwB']);
    expect(Math.abs(a.release - 0.1)).toBeLessThanOrEqual(STEP + 1e-9);
    expect(Math.abs(b.release - 0.2)).toBeLessThanOrEqual(STEP + 1e-9);
    expect(Math.abs(a.redraw - 0.5)).toBeLessThanOrEqual(STEP + 1e-9);
    expect(Math.abs(b.redraw - 0.6)).toBeLessThanOrEqual(STEP + 1e-9);
  });

  it('runs the draw gate and the deploy rise on the chosen draw variant', () => {
    const c = controller();
    // First draw: knifeDraw (ready 0.5). Switch away and back: knifeDrawB (ready 0.3, 0.6 long).
    run(c, 1);
    c.handle({ type: 'select', item: 'flashbang' });
    run(c, HOLSTER_TIME + 1);
    c.handle({ type: 'select', item: 'knife' });
    run(c, HOLSTER_TIME);
    const s = c.state;
    if (s.kind !== 'drawing') throw new Error('expected a draw');
    expect(s.clip).toBe('knifeDrawB');
    run(c, 0.3 - s.t - STEP);
    // A step before the gate: buffered, and taken when the gate opens.
    c.handle({ type: 'primaryDown' });
    c.handle({ type: 'primaryUp' });
    expect(c.state.kind).toBe('drawing');
    run(c, 2 * STEP);
    expect(c.state.kind).toBe('slashing');
  });
});

/** Velocity (units/s) of one channel just before and just after time t. */
function sideVelocities(keys: Parameters<typeof sampleChannel>[0], name: string, t: number, length: number): [number, number] {
  const ch = CHANNELS.find((c) => c.name === name);
  if (!ch) throw new Error(name);
  const h = 1e-7;
  const at = (x: number): number => sampleChannel(keys, ch, ((x % length) + length) % length, 'cubic', true);
  return [(at(t) - at(t - h)) / h, (at(t + h) - at(t)) / h];
}

describe('idle loops', () => {
  it('wraps seamlessly: same value and the same velocity either side of the seam (C1)', () => {
    // idleA's wrist passes through its seam; idleB turns round there (zero velocity both sides).
    for (const name of ['idleA', 'idleB'] as const) {
      const keys = PARSED.clips[name];
      const length = keys[keys.length - 1].t;
      const before = sampleClip(keys, length - 1e-9, emptyFrame(), 'cubic', true);
      const after = sampleClip(keys, length + 1e-9, emptyFrame(), 'cubic', true);
      CHANNELS.forEach((ch) => expect(Math.abs(ch.get(before) - ch.get(after)), `${name} ${ch.name}`).toBeLessThan(1e-6));
      let moving = 0;
      for (const ch of CHANNELS) {
        const [vl, vr] = sideVelocities(keys, ch.name, length, length);
        expect(Math.abs(vl - vr), `${name} ${ch.name}: ${vl} vs ${vr}`).toBeLessThan(1e-3 * Math.max(1, Math.abs(vl)));
        if (Math.abs(vl) > 1e-3) moving++;
      }
      // Periodic tangents: the seam is passed through, not stopped on.
      if (name === 'idleA') expect(moving, name).toBeGreaterThan(0);
    }
  });

  it('draws the next loop by weight at each cycle end, never the same twice, carrying the overshoot', () => {
    const looper = new IdleLooper(PARSED.idles, (c) => LIB.length(c), mulberry32(3));
    const s = looper.start('knife', 0);
    if (!s) throw new Error('expected a loop');
    const seq: ClipId[] = [s.clip];
    let last: IdleLoopState = { ...s };
    for (let n = 0; n < 4000; n++) {
      looper.advance('knife', s, 0.05);
      if (s.clip !== last.clip) {
        seq.push(s.clip);
        // Carried: the new loop is exactly the overshoot past the old one's end.
        expect(s.t).toBeCloseTo(last.t + 0.05 - LIB.length(last.clip), 9);
      }
      last = { ...s };
    }
    for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
    const count = (c: ClipId): number => seq.filter((x) => x === c).length;
    expect(count('idleB')).toBeGreaterThan(count('idleA'));
    expect(count('idleB')).toBeGreaterThan(count('idleC'));
    expect(looper.start('flashbang', 0)).toBeNull();
  });

  it('picks the same loops at the same times at any frame rate, a long step drawing once per cycle', () => {
    // Sample on sixths of a second that are not halves: every fps here lands
    // on them, and no cycle boundary does (the loop lengths are tenths), so
    // a float hair at a boundary can't pick the side.
    const sampleAt = (t: number): boolean => {
      const k = Math.round(t * 6);
      return Math.abs(t * 6 - k) < 1e-6 && k % 3 !== 0;
    };
    const timeline = (dts: readonly number[]): Map<number, string> => {
      const looper = new IdleLooper(PARSED.idles, (c) => LIB.length(c), mulberry32(11));
      const s = looper.start('knife', 0);
      if (!s) throw new Error('expected a loop');
      const out = new Map<number, string>();
      let now = 0;
      for (const dt of dts) {
        looper.advance('knife', s, dt);
        now += dt;
        if (sampleAt(now)) out.set(Math.round(now * 6), `${s.clip}@${s.t.toFixed(6)}`);
      }
      return out;
    };
    const steady = (fps: number): number[] => Array.from({ length: Math.round(40 * fps) }, () => 1 / fps);
    const ref = timeline(steady(240));
    expect(ref.size).toBeGreaterThan(100);
    const same = (got: Map<number, string>, label: string): void => {
      expect(got.size, label).toBeGreaterThan(0);
      for (const [k, v] of got) expect(v, `${label} at ${k}/6 s`).toBe(ref.get(k));
    };
    for (const fps of [30, 60, 144]) same(timeline(steady(fps)), `${fps} fps`);
    // 13/6 s hitches cross two or more cycles in one step.
    same(timeline(Array.from({ length: 18 }, () => 13 / 6)), 'hitches');
  });

  it('plays only while idle: draws, inspects and attacks suppress it, and a clip end hands its overshoot to the loop', () => {
    const c = controller(9);
    expect(c.state.kind).toBe('drawing');
    const draw = c.request();
    expect(draw?.name).toBe('knifeDraw');
    run(c, 1);
    const idle = c.state;
    if (idle.kind !== 'idle' || !idle.loop) throw new Error('expected an idle loop');
    expect(c.request()).toEqual({ name: idle.loop.clip, t: idle.loop.t, since: idle.loop.t });
    c.handle({ type: 'inspect' });
    expect(c.request()?.name).toBe('knifeInspect');
    c.handle({ type: 'primaryDown' });
    c.handle({ type: 'primaryUp' });
    expect(c.request()?.name).toBe('knifeSlashPrimary');
    // The slash is 0.7 s: step over its end and check the loop starts on the overshoot.
    c.update(0.6);
    expect(c.state.kind).toBe('slashing');
    c.update(0.125);
    const after = c.state;
    if (after.kind !== 'idle' || !after.loop) throw new Error('expected an idle loop after the slash');
    expect(after.loop.t).toBeCloseTo(0.025, 9);
    c.handle({ type: 'select', item: 'flashbang' });
    run(c, HOLSTER_TIME + 1);
    expect(c.state).toEqual({ kind: 'idle', loop: null }); // grenades have no loops in these files
  });



});

describe('off-hand channels', () => {
  const files = [
    {
      ...BASE,
      pinPull: {
        tracks: 'sparse',
        keys: [
          { t: 0, leftHandRot: [0, 0, 0], leftCurl: { index: [0, 0] } },
          { t: 0.2, leftHandRot: [-20, 0, 35], leftCurl: { index: [60, 40] } },
          { t: 0.4, leftCurl: { index: [10, 0] } },
        ],
      },
    },
  ];
  const lib = new ClipLibrary(parseClipFiles(files));

  it('samples the off-hand wrist and curls on their own tracks', () => {
    const f = sampleClip(lib.clips.pinPull, 0.2, emptyFrame());
    expect(f.leftHandRot).toEqual([-20, 0, 35]);
    expect(f.leftCurl.index).toEqual([60, 40]);
    expect(f.curl.index).toEqual([0, 0]);
    expect(sampleClip(lib.clips.pinPull, 0.4, emptyFrame()).leftHandRot).toEqual([-20, 0, 35]); // held past its last key
  });

});

