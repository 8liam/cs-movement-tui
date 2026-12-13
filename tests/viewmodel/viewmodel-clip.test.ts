import { describe, expect, it } from 'vitest';
import { copyFrame, emptyFrame, sampleClip } from '../../src/viewmodel/ViewmodelClip';
import { CLIP_NAMES, type ClipFrame, type ClipKey } from '../../src/viewmodel/Viewmodel.types';
import { CLIPS, POSES, clipLength, parseClips, parsePoses } from '../../src/viewmodel/ViewmodelData';

const INSPECT_MAX_SWING_DEG = 3;
// The inspect raises the hand toward screen centre by sliding the arm along
// itself, which keeps it no nearer the eye than the idle.
const INSPECT_MAX_LIFT_M = 0.07;
const SPIN_SAMPLE_STEP = 0.002;
// A spin catch may overshoot its whole turn and settle back; the fingers may
// close on the handle while it settles inside this band.
const CATCH_OVERSHOOT_MAX_DEG = 15;
// How far one finger joint may travel while a catch settles: the draw closes
// about 87 deg, the inspect about 95 deg.
const CATCH_REGRIP_MAX_DEG = 100;

const curls = (f: ClipFrame): number[] => [...f.curl.thumb, ...f.curl.middle, ...f.curl.ring, ...f.curl.pinky];

/** A clip file where every clip is a 1 s hold except a synthetic knife draw. */
const withKnifeDraw = (keys: readonly object[]): Record<string, readonly object[]> => ({
  ...Object.fromEntries(CLIP_NAMES.map((n) => [n, [{ t: 0 }, { t: 1 }]])),
  knifeDraw: keys,
});

/**
 * Times where the fingers move while the knife spins, other than the settle
 * back from a catch overshoot: the spin has passed a whole, non-zero turn and
 * is coming back to it. Each settle may move a finger joint at most
 * CATCH_REGRIP_MAX_DEG in total.
 */
function regripFaults(keys: readonly ClipKey[], length: number): string[] {
  const turn = Math.sign(sampleClip(keys, length, emptyFrame()).spin);
  const faults: string[] = [];
  const prev = sampleClip(keys, 0, emptyFrame());
  const now = emptyFrame();
  let travel: number[] | null = null;
  for (let t = SPIN_SAMPLE_STEP; t <= length; t += SPIN_SAMPLE_STEP) {
    sampleClip(keys, t, now);
    const [c, p] = [curls(now), curls(prev)];
    const regrip = c.some((v, n) => Math.abs(v - p[n]) > 1e-9);
    const spinning = Math.abs(now.spin - prev.spin) > 1e-9;
    const whole = Math.round(prev.spin / 360) * 360;
    const past = turn * (prev.spin - whole);
    const settling = whole !== 0 && Math.sign(now.spin - prev.spin) === -turn && past > 0 && past <= CATCH_OVERSHOOT_MAX_DEG;
    if (settling) {
      const moved: number[] = travel ?? c.map(() => 0);
      c.forEach((v, n) => (moved[n] += Math.abs(v - p[n])));
      travel = moved;
      if (moved.some((v) => v > CATCH_REGRIP_MAX_DEG)) faults.push(`t=${t.toFixed(3)} settle regrip over ${CATCH_REGRIP_MAX_DEG} deg`);
    } else {
      travel = null;
      if (regrip && spinning) faults.push(`t=${t.toFixed(3)} fingers move mid-spin`);
    }
    copyFrame(now, prev);
  }
  return faults;
}

describe('viewmodel clips', () => {
  it('accumulates the inspect twirl instead of taking the short way', () => {
    const frame = emptyFrame();
    const keys = CLIPS.knifeInspect;
    const end = keys.findIndex((k, n) => n > 0 && (k.spin ?? 0) !== (keys[n - 1].spin ?? 0));
    expect(end).toBeGreaterThan(0);
    const [a, b] = [keys[end - 1].t, keys[end].t];
    const spins = [0.2, 0.4, 0.6, 0.8].map((u) => sampleClip(keys, a + (b - a) * u, frame).spin);
    for (let i = 1; i < spins.length; i++) expect(spins[i]).toBeGreaterThan(spins[i - 1]);
  });

  it('every inspect and draw ends on whole turns with no offset left', () => {
    for (const name of ['knifeInspect', 'knifeDraw', 'flashInspect', 'decoyInspect', 'nadeDraw', 'knifeSlashPrimary', 'knifeSlashSecondary'] as const) {
      const f = sampleClip(CLIPS[name], clipLength(name), emptyFrame());
      expect(Math.abs(f.spin % 360)).toBeCloseTo(0, 6);
      expect([...f.armPos, ...f.armRot, ...f.handRot].every((v) => v === 0)).toBe(true);
    }
  });

  it('keeps the knife inspect at the original 4.6 s', () => {
    expect(clipLength('knifeInspect')).toBeCloseTo(4.6, 6);
  });

  it('never animates the index curl in knife clips, so the ring stays on the finger', () => {
    for (const name of ['knifeDraw', 'knifeInspect', 'knifeSlashPrimary', 'knifeSlashSecondary'] as const) {
      for (const key of CLIPS[name]) expect(key.curl?.index).toBeUndefined();
    }
  });

  it('presents the knife without pulling the hand toward the camera', () => {
    // Forearm pitch and yaw swing the hand from the elbow; roll (Y) turns it in place.
    for (const key of CLIPS.knifeInspect) {
      const [pitch, , yaw] = key.armRot ?? [0, 0, 0];
      expect(Math.abs(pitch)).toBeLessThanOrEqual(INSPECT_MAX_SWING_DEG);
      expect(Math.abs(yaw)).toBeLessThanOrEqual(INSPECT_MAX_SWING_DEG);
      expect(Math.hypot(...(key.armPos ?? [0, 0, 0]))).toBeLessThanOrEqual(INSPECT_MAX_LIFT_M);
    }
  });

  it('only moves the fingers while the knife holds still or settles from a catch', () => {
    // Fingers open or close only between spins, so they never sweep through the turning blade.
    // The one exception is the settle back from a catch overshoot, where the handle is already in the palm.
    for (const name of ['knifeDraw', 'knifeInspect'] as const) expect(regripFaults(CLIPS[name], clipLength(name)), name).toEqual([]);
  });

  it('rejects a finger wind-up before a spin and an oversized catch regrip', () => {
    const still = { middle: [0, 0] };
    const curled = { middle: [-20, -10] };
    // Spin backs off its start while the fingers curl, then turns: not a settle.
    const windUp = parseClips(withKnifeDraw([
      { t: 0, spin: 0, curl: still },
      { t: 0.1, spin: -10, curl: curled },
      { t: 0.4, spin: 360, curl: curled },
      { t: 0.5, spin: 360, curl: curled },
    ])).knifeDraw;
    expect(regripFaults(windUp, 0.5)[0]).toMatch(/mid-spin/);
    // A real settle from 370 back to 360, but the fingers swing too far.
    const bigRegrip = parseClips(withKnifeDraw([
      { t: 0, spin: 0, curl: still },
      { t: 0.3, spin: 370, curl: still },
      { t: 0.4, spin: 360, curl: { middle: [-120, -10] } },
      { t: 0.5, spin: 360, curl: { middle: [-120, -10] } },
    ])).knifeDraw;
    expect(regripFaults(bigRegrip, 0.5)[0]).toMatch(/settle regrip/);
  });

  it('steps flags on from their first key', () => {
    const before = sampleClip(CLIPS.throw, 0.05, emptyFrame());
    const after = sampleClip(CLIPS.throw, 0.15, emptyFrame());
    expect(before.release).toBe(false);
    expect(after.release).toBe(true);
  });

  it('keeps the pin out from the pin pull through the whole throw', () => {
    expect(sampleClip(CLIPS.pinPull, clipLength('pinPull'), emptyFrame()).detach).toBe(true);
    expect(sampleClip(CLIPS.throw, 0, emptyFrame()).detach).toBe(true);
    expect(sampleClip(CLIPS.throw, clipLength('throw'), emptyFrame()).detach).toBe(true);
  });

  it('the cocked pose is where the throw starts', () => {
    const cocked = sampleClip(CLIPS.pinPull, clipLength('pinPull'), emptyFrame());
    const start = sampleClip(CLIPS.throw, 0, emptyFrame());
    expect(start.armRot).toEqual(cocked.armRot);
    expect(start.armPos).toEqual(cocked.armPos);
    expect(start.handRot).toEqual(cocked.handRot);
  });

  it('loads every item pose', () => {
    expect(Object.keys(POSES.items).sort()).toEqual(['decoy', 'flashbang', 'knife']);
  });

  it('rejects malformed data loudly', () => {
    expect(() => parsePoses({ items: {}, left: {} })).toThrow(/poses\.items\.knife/);
    expect(() => parseClips({ knifeDraw: [{ t: 0 }, { t: 0 }] })).toThrow(/must increase/);
  });
});
