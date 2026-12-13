// Keyframe sampling for viewmodel clips.
//
// Every channel component is its own monotone cubic curve (clip-curve.ts),
// sampled by absolute clip time, so the result never depends on frame rate.
// Channels belong to tracks (Viewmodel.types TRACK_NAMES): a track's curve
// runs through the keys that set it only, and holds its first and last
// values before and after them, so the wrist, forearm and each finger can be
// keyed at their own times. A track no key sets is zero.
//
// Rotations (armRot, handRot) are interpolated as continuous Euler degrees,
// per component, and composed into a quaternion (qx * qy * qz) only when the
// bone is posed. Interpolating the angles rather than slerping keys keeps
// turns past 180 degrees: slerp takes the shortest path, which would turn the
// inspect's 185-degree roll into a 175-degree roll the other way and a
// 720-degree twirl into nothing. The authored rotations are dominated by one
// axis at a time (forearm roll, wrist pitch), far from the XYZ gimbal at
// Y = +-90 except while the roll passes through it with X and Z near zero,
// so the composed quaternion has no visible wobble. Crossfades between clips
// do slerp (ViewmodelClipPlayer.ts), since there the two poses are
// unrelated: the short way as the fade starts, kept on that side for the
// rest of it.
//
// `detach` and `release` are step flags: on from the first key that sets them.

import type { ClipEase, ClipFrame, ClipKey, Curls, Finger, FrameCurls, TrackName } from './Viewmodel.types';
import { FINGERS, LEFT_CURL_TRACKS } from './Viewmodel.types';
import { DEFAULT_EASE, hermite, segmentShape, type CubicShape, type CurveMode } from './clip-curve';

export const smoothstep = (x: number): number => x * x * (3 - 2 * x);

const emptyCurls = (): FrameCurls => ({ thumb: [0, 0, 0], index: [0, 0], middle: [0, 0], ring: [0, 0], pinky: [0, 0] });

export function emptyFrame(): ClipFrame {
  return {
    armPos: [0, 0, 0],
    armRot: [0, 0, 0],
    handRot: [0, 0, 0],
    leftPos: [0, 0, 0],
    spin: 0,
    left: 0,
    curl: emptyCurls(),
    leftHandRot: [0, 0, 0],
    leftCurl: emptyCurls(),
    detach: false,
    release: false,
  };
}

function resetCurls(c: FrameCurls): void {
  c.thumb.fill(0);
  for (const f of FINGERS) c[f].fill(0);
}

function copyCurls(src: FrameCurls, out: FrameCurls): void {
  for (let n = 0; n < 3; n++) out.thumb[n] = src.thumb[n];
  for (const f of FINGERS) {
    out[f][0] = src[f][0];
    out[f][1] = src[f][1];
  }
}

export function resetFrame(out: ClipFrame): ClipFrame {
  out.armPos.fill(0);
  out.armRot.fill(0);
  out.handRot.fill(0);
  out.leftPos.fill(0);
  out.leftHandRot.fill(0);
  out.spin = 0;
  out.left = 0;
  resetCurls(out.curl);
  resetCurls(out.leftCurl);
  out.detach = false;
  out.release = false;
  return out;
}

export function copyFrame(src: ClipFrame, out: ClipFrame): ClipFrame {
  for (let n = 0; n < 3; n++) {
    out.armPos[n] = src.armPos[n];
    out.armRot[n] = src.armRot[n];
    out.handRot[n] = src.handRot[n];
    out.leftPos[n] = src.leftPos[n];
    out.leftHandRot[n] = src.leftHandRot[n];
  }
  copyCurls(src.curl, out.curl);
  copyCurls(src.leftCurl, out.leftCurl);
  out.spin = src.spin;
  out.left = src.left;
  out.detach = src.detach;
  out.release = src.release;
  return out;
}

export type ChannelGroup = 'pos' | 'rot' | 'spin' | 'blend' | 'curl';
export type CurlJoint = { readonly finger: 'thumb' | Finger; readonly joint: number };

/** One scalar channel component: how to read it from a key and write it into a frame. */
export interface Channel {
  readonly name: string;
  readonly track: TrackName;
  readonly group: ChannelGroup;
  /** Set for curl channels, so follow-through can find the joint's spring. */
  readonly curl: CurlJoint | null;
  /** Whether the key sets this channel's track. */
  has(key: ClipKey): boolean;
  read(key: ClipKey): number;
  get(frame: ClipFrame): number;
  set(frame: ClipFrame, v: number): void;
}

type VecName = 'armPos' | 'armRot' | 'handRot' | 'leftPos' | 'leftHandRot';

function vecChannel(name: VecName, n: number, group: ChannelGroup): Channel {
  return {
    name: `${name}[${n}]`,
    track: name,
    group,
    curl: null,
    has: (k) => k[name] !== undefined,
    read: (k) => k[name]?.[n] ?? 0,
    get: (f) => f[name][n],
    set: (f, v) => {
      f[name][n] = v;
    },
  };
}

/** A curl joint of the right hand (`curl`) or the off hand (`leftCurl`). */
function curlChannel(hand: 'curl' | 'leftCurl', finger: keyof Curls, n: number): Channel {
  return {
    name: `${hand}.${finger}[${n}]`,
    track: hand === 'curl' ? finger : LEFT_CURL_TRACKS[finger],
    group: 'curl',
    curl: { finger, joint: n },
    has: (k) => k[hand]?.[finger] !== undefined,
    read: (k) => k[hand]?.[finger]?.[n] ?? 0,
    get: (f) => f[hand][finger][n],
    set: (f, v) => {
      f[hand][finger][n] = v;
    },
  };
}

/**
 * Every animated scalar, in a fixed order. scripts/models/clip_sampler.py
 * lists the same channels in the same order for the parity test. The off
 * hand's wrist and fingers come last, so rows recorded before they existed
 * keep their indices.
 */
export const CHANNELS: readonly Channel[] = [
  ...([0, 1, 2] as const).map((n) => vecChannel('armPos', n, 'pos')),
  ...([0, 1, 2] as const).map((n) => vecChannel('armRot', n, 'rot')),
  ...([0, 1, 2] as const).map((n) => vecChannel('handRot', n, 'rot')),
  ...([0, 1, 2] as const).map((n) => vecChannel('leftPos', n, 'pos')),
  {
    name: 'spin',
    track: 'spin',
    group: 'spin',
    curl: null,
    has: (k) => k.spin !== undefined,
    read: (k) => k.spin ?? 0,
    get: (f) => f.spin,
    set: (f, v) => {
      f.spin = v;
    },
  },
  {
    name: 'left',
    track: 'left',
    group: 'blend',
    curl: null,
    has: (k) => k.left !== undefined,
    read: (k) => k.left ?? 0,
    get: (f) => f.left,
    set: (f, v) => {
      f.left = v;
    },
  },
  ...([0, 1, 2] as const).map((n) => curlChannel('curl', 'thumb', n)),
  ...FINGERS.flatMap((f) => ([0, 1] as const).map((n) => curlChannel('curl', f, n))),
  ...([0, 1, 2] as const).map((n) => vecChannel('leftHandRot', n, 'rot')),
  ...([0, 1, 2] as const).map((n) => curlChannel('leftCurl', 'thumb', n)),
  ...FINGERS.flatMap((f) => ([0, 1] as const).map((n) => curlChannel('leftCurl', f, n))),
];

/** Index of the segment holding `time` (clamped to the clip): keys[i] .. keys[i + 1]. */
export function segmentAt(keys: readonly ClipKey[], time: number): number {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1].t < time) i++;
  return i;
}

/** The ease a key gives the segment leaving it on one track. */
export function easeOf(key: ClipKey, track: TrackName): ClipEase {
  const e = key.ease;
  if (e === undefined) return DEFAULT_EASE;
  if (typeof e === 'string') return e;
  return e[track] ?? DEFAULT_EASE;
}

const trackCache = new WeakMap<readonly ClipKey[], Map<TrackName, readonly ClipKey[]>>();

/** The keys that set a track, in time order (cached per clip). */
export function trackKeys(keys: readonly ClipKey[], ch: Channel): readonly ClipKey[] {
  let byTrack = trackCache.get(keys);
  if (!byTrack) {
    byTrack = new Map();
    trackCache.set(keys, byTrack);
  }
  let track = byTrack.get(ch.track);
  if (!track) {
    track = keys.filter((k) => ch.has(k));
    byTrack.set(ch.track, track);
  }
  return track;
}

/** One channel's track as flat arrays: its keys, their times and values. */
export interface ChannelCurve {
  readonly keys: readonly ClipKey[];
  readonly times: Float64Array;
  readonly vals: Float64Array;
}

const curveCache = new WeakMap<readonly ClipKey[], Map<string, ChannelCurve>>();

/** A channel's track keys, times and values (cached per clip, so sampling allocates nothing). */
export function channelCurve(keys: readonly ClipKey[], ch: Channel): ChannelCurve {
  let byChannel = curveCache.get(keys);
  if (!byChannel) {
    byChannel = new Map();
    curveCache.set(keys, byChannel);
  }
  let curve = byChannel.get(ch.name);
  if (!curve) {
    const track = trackKeys(keys, ch);
    curve = { keys: track, times: Float64Array.from(track, (k) => k.t), vals: Float64Array.from(track, (k) => ch.read(k)) };
    byChannel.set(ch.name, curve);
  }
  return curve;
}

const _shape: CubicShape = { kind: 'cubic', m0: 0, m1: 0 };

/**
 * Samples one channel at time t: its track's curve, held flat outside its
 * keys. `loop` gives the track periodic end tangents (an idle loop; t is
 * already wrapped into the clip by the caller).
 */
export function sampleChannel(keys: readonly ClipKey[], ch: Channel, t: number, mode: CurveMode = 'cubic', loop = false): number {
  const { keys: track, times, vals } = channelCurve(keys, ch);
  const count = vals.length;
  if (count === 0) return 0;
  if (count === 1 || t <= times[0]) return vals[0];
  if (t >= times[count - 1]) return vals[count - 1];
  const i = segmentAt(track, t);
  const h = times[i + 1] - times[i];
  const shape = segmentShape(vals, times, i, easeOf(track[i], ch.track), mode, _shape, loop);
  return hermite(vals[i], vals[i + 1], shape, h, (t - times[i]) / h);
}

/** Clip time of an idle loop at t: wrapped into [0, length), and 0 before it starts. */
export function loopTime(t: number, length: number): number {
  return t <= 0 ? 0 : t - length * Math.floor(t / length);
}

/** A step flag at time t: set by the last key at or before t that names it. */
export function flagAt(keys: readonly ClipKey[], flag: 'detach' | 'release', t: number): boolean {
  let on = false;
  for (const key of keys) {
    if (key.t > t) break;
    const v = key[flag];
    if (v !== undefined) on = v > 0;
  }
  return on;
}

/** Samples `keys` at time t (clamped to the clip, or wrapped for a loop) into `out`. */
export function sampleClip(keys: readonly ClipKey[], t: number, out: ClipFrame, mode: CurveMode = 'cubic', loop = false): ClipFrame {
  const length = keys[keys.length - 1].t;
  const time = loop ? loopTime(t, length) : Math.min(Math.max(t, 0), length);
  for (const ch of CHANNELS) ch.set(out, sampleChannel(keys, ch, time, mode, loop));
  out.detach = flagAt(keys, 'detach', time);
  out.release = flagAt(keys, 'release', time);
  return out;
}
