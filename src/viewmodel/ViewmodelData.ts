// Parses the pose, clip and follow-through JSON shared with the Blender
// build. Bundled data, but a hand-edited typo should fail loudly at startup
// rather than as NaN rotations, so every field is checked once here and
// typed from then on.
//
// Clips live one file per item under clips/ so authors can work on them in
// parallel. A clip is either a bare list of keys (dense tracks) or an object
// with its keys and timing (see parseClipFiles and clips/AUTHORING.md).
// Dense clips are rewritten here as explicit sparse keys (densify), so the
// sampler has a single rule and old clips play exactly as before.

import posesJson from './Viewmodel.poses.json';
import followJson from './Viewmodel.follow.json';
import knifeClipsJson from './clips/knife.json';
import grenadeClipsJson from './clips/grenade.json';
import { DEFAULT_BLEND_IN, IDLE_BLEND_IN, LOOP_SEAM_EPSILON } from './ViewmodelClip.config';
import { CHANNELS, easeOf } from './ViewmodelClip';
import {
  CLIP_EASES,
  CLIP_NAMES,
  CLIP_TRACK_MODES,
  TRACK_NAMES,
  FINGERS,
  GRENADE_KINDS,
  ITEM_KINDS,
  LEFT_CURL_TRACKS,
  VARIANT_PICKS,
  type ArmPose,
  type ClipId,
  type IdleLoop,
  type ItemKind,
  type VariantPick,
  type VariantSet,
  type ClipEase,
  type ClipKey,
  type ClipMeta,
  type ClipName,
  type ClipMetaTable,
  type ClipTrackMode,
  type ClipTable,
  type Curl2,
  type Curl3,
  type Curls,
  type FollowConfig,
  type ItemPose,
  type KeyEase,
  type PoseTable,
  type TrackName,
  type Vec3,
} from './Viewmodel.types';

function fail(path: string, what: string): never {
  throw new Error(`viewmodel data: ${path} ${what}`);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function rec(v: unknown, path: string): Record<string, unknown> {
  return isRecord(v) ? v : fail(path, 'must be an object');
}

function num(v: unknown, path: string): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fail(path, 'must be a number');
}

function nums(v: unknown, n: number, path: string): number[] {
  if (!Array.isArray(v) || v.length !== n) fail(path, `must be ${n} numbers`);
  return v.map((x, i) => num(x, `${path}[${i}]`));
}

function vec3(v: unknown, path: string): Vec3 {
  const [x, y, z] = nums(v, 3, path);
  return [x, y, z];
}

function curl2(v: unknown, path: string): Curl2 {
  const [a, b] = nums(v, 2, path);
  return [a, b];
}

function curl3(v: unknown, path: string): Curl3 {
  const [a, b, c] = nums(v, 3, path);
  return [a, b, c];
}

function curls(v: unknown, path: string): Curls {
  const r = rec(v, path);
  return {
    thumb: curl3(r.thumb, `${path}.thumb`),
    index: curl2(r.index, `${path}.index`),
    middle: curl2(r.middle, `${path}.middle`),
    ring: curl2(r.ring, `${path}.ring`),
    pinky: curl2(r.pinky, `${path}.pinky`),
  };
}

function armPose(v: unknown, path: string): ArmPose {
  const r = rec(v, path);
  const arm = rec(r.arm, `${path}.arm`);
  return {
    arm: { pos: vec3(arm.pos, `${path}.arm.pos`), rot: vec3(arm.rot, `${path}.arm.rot`) },
    curl: curls(r.curl, `${path}.curl`),
  };
}

function itemPose(v: unknown, path: string): ItemPose {
  const r = rec(v, path);
  const prop = rec(r.prop, `${path}.prop`);
  const spin = rec(r.spin, `${path}.spin`);
  const hand = rec(r.hand, `${path}.hand`);
  return {
    ...armPose(v, path),
    hand: { rot: vec3(hand.rot, `${path}.hand.rot`) },
    prop: { pos: vec3(prop.pos, `${path}.prop.pos`) },
    spin: {
      pivot: vec3(spin.pivot, `${path}.spin.pivot`),
      axis: vec3(spin.axis, `${path}.spin.axis`),
      rest: num(spin.rest, `${path}.spin.rest`),
    },
  };
}

export function parsePoses(raw: unknown): PoseTable {
  const r = rec(raw, 'poses');
  const items = rec(r.items, 'poses.items');
  const table = {} as Record<(typeof ITEM_KINDS)[number], ItemPose>;
  for (const kind of ITEM_KINDS) table[kind] = itemPose(items[kind], `poses.items.${kind}`);
  const left = rec(r.left, 'poses.left');
  const pin = rec(left.pin, 'poses.left.pin');
  const pins = {} as Record<(typeof GRENADE_KINDS)[number], ArmPose>;
  for (const kind of GRENADE_KINDS) pins[kind] = armPose(pin[kind], `poses.left.pin.${kind}`);
  return {
    items: table,
    left: { hidden: armPose(left.hidden, 'poses.left.hidden'), pin: pins },
  };
}

const CURL_KEYS = ['thumb', ...FINGERS] as const satisfies readonly (keyof Curls)[];

function partialCurls(v: unknown, path: string): Partial<Curls> {
  const r = rec(v, path);
  const out: { -readonly [K in keyof Curls]?: Curls[K] } = {};
  if (r.thumb !== undefined) out.thumb = curl3(r.thumb, `${path}.thumb`);
  for (const f of FINGERS) if (r[f] !== undefined) out[f] = curl2(r[f], `${path}.${f}`);
  return out;
}

function isEase(v: unknown): v is ClipEase {
  return CLIP_EASES.some((e) => e === v);
}

function isTrack(v: string): v is TrackName {
  return TRACK_NAMES.some((n) => n === v);
}

function keyEase(v: unknown, path: string): KeyEase | undefined {
  if (v === undefined) return undefined;
  if (isEase(v)) return v;
  if (!isRecord(v)) fail(path, `must be one of ${CLIP_EASES.join(', ')} or a map of track to ease`);
  const out: Partial<Record<TrackName, ClipEase>> = {};
  for (const [track, ease] of Object.entries(v)) {
    if (!isTrack(track)) fail(`${path}.${track}`, `is not a track (${TRACK_NAMES.join(', ')})`);
    if (!isEase(ease)) fail(`${path}.${track}`, `must be one of ${CLIP_EASES.join(', ')}`);
    out[track] = ease;
  }
  return out;
}

const VEC_TRACKS = ['armPos', 'armRot', 'handRot', 'leftPos', 'leftHandRot'] as const;
const FLAGS = ['detach', 'release'] as const;

function clipKey(v: unknown, path: string): ClipKey {
  const r = rec(v, path);
  const key: ClipKey = { t: num(r.t, `${path}.t`) };
  const optVec = (name: (typeof VEC_TRACKS)[number]): Vec3 | undefined =>
    r[name] === undefined ? undefined : vec3(r[name], `${path}.${name}`);
  const optNum = (name: 'spin' | 'left' | 'detach' | 'release'): number | undefined =>
    r[name] === undefined ? undefined : num(r[name], `${path}.${name}`);
  return {
    ...key,
    ease: keyEase(r.ease, `${path}.ease`),
    armPos: optVec('armPos'),
    armRot: optVec('armRot'),
    handRot: optVec('handRot'),
    leftPos: optVec('leftPos'),
    spin: optNum('spin'),
    left: optNum('left'),
    detach: optNum('detach'),
    release: optNum('release'),
    curl: r.curl === undefined ? undefined : partialCurls(r.curl, `${path}.curl`),
    leftHandRot: optVec('leftHandRot'),
    leftCurl: r.leftCurl === undefined ? undefined : partialCurls(r.leftCurl, `${path}.leftCurl`),
  };
}

export interface ParsedClips {
  clips: ClipTable;
  meta: ClipMetaTable;
  /** Every required clip's action: the clip itself first, then its variants. */
  variants: Readonly<Record<ClipName, VariantSet>>;
  /** Idle loops per item; none means the item idles on its still pose. */
  idles: Readonly<Record<ItemKind, readonly IdleLoop[]>>;
}

/**
 * Rewrites a dense clip as explicit keys: every track the clip animates
 * anywhere gets a value on every key (zero where the key left it out), and
 * a step flag, once on, stays on, as the dense format always meant.
 * Tracks the clip never touches stay absent (zero throughout).
 * scripts/models/clip_sampler.py densify() does the same.
 */
export function densify(keys: readonly ClipKey[]): ClipKey[] {
  const used = new Set<TrackName>();
  for (const k of keys) {
    for (const v of VEC_TRACKS) if (k[v] !== undefined) used.add(v);
    if (k.spin !== undefined) used.add('spin');
    if (k.left !== undefined) used.add('left');
    if (k.curl?.thumb !== undefined) used.add('thumb');
    for (const f of FINGERS) if (k.curl?.[f] !== undefined) used.add(f);
    for (const f of CURL_KEYS) if (k.leftCurl?.[f] !== undefined) used.add(LEFT_CURL_TRACKS[f]);
  }
  const on = { detach: false, release: false };
  return keys.map((k) => {
    const out: ClipKey = { ...k };
    for (const v of VEC_TRACKS) if (used.has(v) && out[v] === undefined) out[v] = [0, 0, 0];
    if (used.has('spin') && out.spin === undefined) out.spin = 0;
    if (used.has('left') && out.left === undefined) out.left = 0;
    const curl: { -readonly [K in keyof Curls]?: Curls[K] } = {};
    if (used.has('thumb')) curl.thumb = k.curl?.thumb ?? [0, 0, 0];
    for (const f of FINGERS) if (used.has(f)) curl[f] = k.curl?.[f] ?? [0, 0];
    out.curl = Object.keys(curl).length ? curl : undefined;
    const leftCurl: { -readonly [K in keyof Curls]?: Curls[K] } = {};
    if (used.has('leftThumb')) leftCurl.thumb = k.leftCurl?.thumb ?? [0, 0, 0];
    for (const f of FINGERS) if (used.has(LEFT_CURL_TRACKS[f])) leftCurl[f] = k.leftCurl?.[f] ?? [0, 0];
    out.leftCurl = Object.keys(leftCurl).length ? leftCurl : undefined;
    for (const flag of FLAGS) {
      if ((k[flag] ?? 0) > 0) on[flag] = true;
      out[flag] = on[flag] ? 1 : k[flag];
    }
    return out;
  });
}

/** Per-outgoing-clip crossfades: clip id to seconds (the ids are checked once every clip is known). */
function blendFrom(v: unknown, path: string): Record<ClipId, number> {
  const out: Record<ClipId, number> = {};
  for (const [from, secs] of Object.entries(rec(v, path))) {
    const n = num(secs, `${path}.${from}`);
    if (n < 0) fail(`${path}.${from}`, 'must not be negative');
    out[from] = n;
  }
  return out;
}

function isTrackMode(v: unknown): v is ClipTrackMode {
  return CLIP_TRACK_MODES.some((m) => m === v);
}

function isCoreName(v: string): v is ClipName {
  return CLIP_NAMES.some((c) => c === v);
}

function isItem(v: unknown): v is ItemKind {
  return ITEM_KINDS.some((k) => k === v);
}

function isPick(v: unknown): v is VariantPick {
  return VARIANT_PICKS.some((p) => p === v);
}

function stringList(v: unknown, path: string): string[] {
  if (!Array.isArray(v) || v.length === 0) fail(path, 'must be a non-empty list of names');
  return v.map((x, i) => (typeof x === 'string' ? x : fail(`${path}[${i}]`, 'must be a name')));
}

function weightOf(entry: unknown, path: string): number {
  if (!isRecord(entry) || entry.weight === undefined) return 1;
  const w = num(entry.weight, `${path}.weight`);
  return w > 0 ? w : fail(`${path}.weight`, 'must be positive');
}

/**
 * An idle loop must close on itself: keys from 0, every keyed track keyed
 * at 0 and at the clip end on the same value (so the wrap is C0, and the
 * periodic tangents make it C1), no item spin and no step flags.
 */
function checkLoop(keys: readonly ClipKey[], path: string): void {
  const length = keys[keys.length - 1].t;
  if (keys[0].t !== 0) fail(`${path}[0].t`, 'must be 0 in an idle loop');
  if (keys.some((k) => k.spin !== undefined)) fail(path, 'must not key spin (an idle loop holds the item still)');
  for (const flag of FLAGS) if (keys.some((k) => k[flag] !== undefined)) fail(path, `must not set ${flag} (an idle loop has no step flags)`);
  for (const ch of CHANNELS) {
    const track = keys.filter((k) => ch.has(k));
    if (track.length === 0) continue;
    const first = track[0];
    const last = track[track.length - 1];
    if (first.t !== 0 || last.t !== length) fail(`${path} ${ch.name}`, `must be keyed at 0 and at the loop end (${length} s)`);
    if (Math.abs(ch.read(first) - ch.read(last)) > LOOP_SEAM_EPSILON) fail(`${path} ${ch.name}`, 'must end on the value it starts on (the loop seam)');
    // Periodic tangents only make the wrap C1 when both seam segments use them.
    if (easeOf(first, ch.track) !== 'auto' || easeOf(track[track.length - 2], ch.track) !== 'auto') {
      fail(`${path} ${ch.name}`, "must use the 'auto' ease on the segments either side of the loop seam");
    }
  }
}

/**
 * Merges clip files (each a map of clip id to clip) and validates every
 * clip. A clip is a bare list of keys (dense tracks) or
 * { keys, tracks?, blendIn?, blendFrom?, ready?, variants?, pick?, weight?, idle? }:
 *   variants  (required clips only) extra clips that play the same action
 *   pick      how the action picks among itself and its variants (VariantPick)
 *   weight    relative odds for 'random' variants and for idle loops
 *   idle      (extra clips only) the items it is an idle loop of
 * An extra clip must be a variant or an idle loop; anything else is a typo.
 */
export function parseClipFiles(files: readonly unknown[]): ParsedClips {
  const merged: Record<string, unknown> = {};
  files.forEach((file, n) => {
    for (const [name, clip] of Object.entries(rec(file, `clip file ${n}`))) {
      if (name in merged) fail(`clips.${name}`, 'is defined in more than one clip file');
      merged[name] = clip;
    }
  });
  const field = (name: string, key: string): unknown => {
    const entry = merged[name];
    return isRecord(entry) ? entry[key] : undefined;
  };

  // Which extra clips exist, and what each is.
  const variantOf: Record<ClipId, ClipName> = {};
  const variants = {} as Record<ClipName, VariantSet>;
  for (const name of CLIP_NAMES) {
    const list = field(name, 'variants') === undefined ? [] : stringList(field(name, 'variants'), `clips.${name}.variants`);
    for (const v of list) {
      if (isCoreName(v)) fail(`clips.${name}.variants`, `cannot list ${v}: a required clip plays its own action`);
      if (!(v in merged)) fail(`clips.${name}.variants`, `lists ${v}, which no clip file defines`);
      if (v in variantOf) fail(`clips.${name}.variants`, `lists ${v}, already a variant of ${variantOf[v]}`);
      variantOf[v] = name;
    }
    const pick = field(name, 'pick') ?? VARIANT_PICKS[0];
    if (!isPick(pick)) fail(`clips.${name}.pick`, `must be one of ${VARIANT_PICKS.join(', ')}`);
    const clips = [name, ...list];
    variants[name] = { clips, weights: clips.map((c) => weightOf(merged[c], `clips.${c}`)), pick };
  }
  const idles = Object.fromEntries(ITEM_KINDS.map((k) => [k, [] as IdleLoop[]])) as Record<ItemKind, IdleLoop[]>;
  const loops = new Set<ClipId>();
  for (const name of Object.keys(merged)) {
    if (isCoreName(name)) {
      if (field(name, 'idle') !== undefined) fail(`clips.${name}.idle`, 'is only for extra clips (a required clip is not an idle loop)');
      continue;
    }
    const idle = field(name, 'idle');
    if (idle === undefined) {
      if (!(name in variantOf)) fail(`clips.${name}`, 'is not a known clip name, a variant or an idle loop');
      if (field(name, 'variants') !== undefined) fail(`clips.${name}.variants`, 'a variant cannot have variants');
      continue;
    }
    if (name in variantOf) fail(`clips.${name}.idle`, `is set on a variant of ${variantOf[name]}`);
    const items = stringList(idle, `clips.${name}.idle`);
    const weight = weightOf(merged[name], `clips.${name}`);
    items.forEach((item, i) => {
      if (!isItem(item)) fail(`clips.${name}.idle[${i}]`, `must be one of ${ITEM_KINDS.join(', ')}`);
      idles[item].push({ clip: name, weight });
    });
    loops.add(name);
  }

  const clips: Record<ClipId, readonly ClipKey[]> = {};
  const meta: Record<ClipId, ClipMeta> = {};
  const extras = Object.keys(merged).filter((n) => !isCoreName(n));
  for (const name of [...CLIP_NAMES, ...extras]) {
    const entry = merged[name];
    const wrapped = isRecord(entry);
    const keys = wrapped ? entry.keys : entry;
    if (!Array.isArray(keys) || keys.length < 2) fail(`clips.${name}`, 'needs at least two keys');
    const parsed = keys.map((k, i) => clipKey(k, `clips.${name}[${i}]`));
    for (let i = 1; i < parsed.length; i++) {
      if (parsed[i].t <= parsed[i - 1].t) fail(`clips.${name}[${i}].t`, 'must increase');
    }
    const tracks = wrapped && entry.tracks !== undefined ? entry.tracks : 'dense';
    if (!isTrackMode(tracks)) fail(`clips.${name}.tracks`, `must be one of ${CLIP_TRACK_MODES.join(', ')}`);
    clips[name] = tracks === 'dense' ? densify(parsed) : parsed;
    const loop = loops.has(name);
    if (loop) checkLoop(clips[name], `clips.${name}`);
    const length = parsed[parsed.length - 1].t;
    const blendIn = wrapped && entry.blendIn !== undefined ? num(entry.blendIn, `clips.${name}.blendIn`) : loop ? IDLE_BLEND_IN : DEFAULT_BLEND_IN;
    if (blendIn < 0) fail(`clips.${name}.blendIn`, 'must not be negative');
    const ready = wrapped && entry.ready !== undefined ? num(entry.ready, `clips.${name}.ready`) : length;
    if (ready < 0 || ready > length) fail(`clips.${name}.ready`, `must be within the clip (0 to ${length} s)`);
    meta[name] = { blendIn, ready, loop };
    if (wrapped && entry.blendFrom !== undefined) meta[name].blendFrom = blendFrom(entry.blendFrom, `clips.${name}.blendFrom`);
  }
  for (const [name, m] of Object.entries(meta)) {
    for (const from of Object.keys(m.blendFrom ?? {})) if (!(from in clips)) fail(`clips.${name}.blendFrom.${from}`, 'is not a known clip name');
  }
  for (const name of CLIP_NAMES) {
    const own = clips[name];
    for (const v of variants[name].clips.slice(1)) {
      // An action reads its step flags (a throw's release) from whichever clip plays.
      for (const flag of FLAGS) {
        if (own.some((k) => k[flag] !== undefined) && !clips[v].some((k) => k[flag] !== undefined)) {
          fail(`clips.${v}`, `must set ${flag}: it is a variant of ${name}, which does`);
        }
      }
      // A variant fades like its action unless it says otherwise.
      if (meta[v].blendFrom === undefined && meta[name].blendFrom !== undefined) meta[v].blendFrom = { ...meta[name].blendFrom };
    }
  }
  // A fade set for cutting a required clip also applies when one of its variants is playing.
  for (const m of Object.values(meta)) {
    if (m.blendFrom === undefined) continue;
    const table: Record<ClipId, number> = { ...m.blendFrom };
    for (const [from, seconds] of Object.entries(m.blendFrom)) {
      if (!isCoreName(from)) continue;
      for (const v of variants[from].clips.slice(1)) table[v] ??= seconds;
    }
    m.blendFrom = table;
  }
  // Every required name was checked above, so the tables hold them all.
  return { clips: clips as ClipTable, meta: meta as ClipMetaTable, variants, idles };
}

/** Single-table form, kept for callers and tests that pass one object of clips. */
export function parseClips(raw: unknown): ClipTable {
  return parseClipFiles([raw]).clips;
}

export function parseFollow(raw: unknown): FollowConfig {
  const r = rec(raw, 'follow');
  if (typeof r.enabled !== 'boolean') fail('follow.enabled', 'must be true or false');
  const damping = num(r.damping, 'follow.damping');
  if (damping <= 0 || damping > 1) fail('follow.damping', 'must be in (0, 1]');
  const simStep = num(r.simStep, 'follow.simStep');
  if (simStep <= 0) fail('follow.simStep', 'must be positive');
  const spinLookahead = num(r.spinLookahead, 'follow.spinLookahead');
  if (spinLookahead <= 0) fail('follow.spinLookahead', 'must be positive');
  const om = rec(r.omega, 'follow.omega');
  const omega = (name: 'thumb' | (typeof FINGERS)[number]): number => {
    const w = num(om[name], `follow.omega.${name}`);
    return w > 0 ? w : fail(`follow.omega.${name}`, 'must be positive');
  };
  return {
    enabled: r.enabled,
    damping,
    simStep,
    spinLookahead,
    omega: { thumb: omega('thumb'), index: omega('index'), middle: omega('middle'), ring: omega('ring'), pinky: omega('pinky') },
  };
}

/**
 * Parsed clips with the lookups gameplay needs. The item state machine and
 * the player take one, so tests can hand them synthetic clips.
 */
export class ClipLibrary {
  readonly clips: ClipTable;
  readonly meta: ClipMetaTable;
  readonly variants: Readonly<Record<ClipName, VariantSet>>;
  readonly idles: Readonly<Record<ItemKind, readonly IdleLoop[]>>;

  constructor(parsed: ParsedClips) {
    this.clips = parsed.clips;
    this.meta = parsed.meta;
    this.variants = parsed.variants;
    this.idles = parsed.idles;
  }

  keys(name: ClipId): readonly ClipKey[] {
    const keys: readonly ClipKey[] | undefined = this.clips[name];
    return keys ?? fail(`clips.${name}`, 'is not a known clip');
  }

  /** Clip length is the time of its last key: the visual end. */
  length(name: ClipId): number {
    const keys = this.keys(name);
    return keys[keys.length - 1].t;
  }

  /** When gameplay treats the clip as done; the clip length unless the clip sets `ready`. */
  ready(name: ClipId): number {
    this.keys(name);
    return this.meta[name].ready;
  }

  /** First key time where a step flag turns on (e.g. the throw's release frame). */
  flagTime(name: ClipId, flag: 'detach' | 'release'): number {
    const key = this.keys(name).find((k) => (k[flag] ?? 0) > 0);
    return key ? key.t : fail(`clips.${name}`, `has no ${flag} key`);
  }
}

export const POSES: PoseTable = parsePoses(posesJson);
export const LIBRARY = new ClipLibrary(parseClipFiles([knifeClipsJson, grenadeClipsJson]));
export const CLIPS: ClipTable = LIBRARY.clips;
export const CLIP_META: ClipMetaTable = LIBRARY.meta;
export const FOLLOW: FollowConfig = parseFollow(followJson);

/** Clip length is the time of its last key: the visual end. */
export function clipLength(name: ClipId): number {
  return LIBRARY.length(name);
}

/** When gameplay treats the clip as done; the clip length unless the clip sets `ready`. */
export function clipReady(name: ClipId): number {
  return LIBRARY.ready(name);
}

/** First key time where a step flag turns on (e.g. the throw's release frame). */
export function flagTime(name: ClipId, flag: 'detach' | 'release'): number {
  return LIBRARY.flagTime(name, flag);
}
