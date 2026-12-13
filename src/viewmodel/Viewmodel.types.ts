// Types for the first-person viewmodel: items, loadout, the pose/clip data
// shared with the Blender build (Viewmodel.poses.json, clips/*.json,
// Viewmodel.follow.json) and the item state machine.

export const ITEM_KINDS = ['knife', 'flashbang', 'decoy'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export type GrenadeKind = Exclude<ItemKind, 'knife'>;
export const GRENADE_KINDS = ['flashbang', 'decoy'] as const satisfies readonly GrenadeKind[];

export const TEAMS = ['t', 'ct'] as const;
export type Team = (typeof TEAMS)[number];

export type Vec3 = readonly [number, number, number];
export type Curl2 = readonly [number, number];
export type Curl3 = readonly [number, number, number];

export const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const;
export type Finger = (typeof FINGERS)[number];

/** Finger curl deltas in degrees about each bone's local X, positive toward the palm. */
export interface Curls {
  thumb: Curl3;
  index: Curl2;
  middle: Curl2;
  ring: Curl2;
  pinky: Curl2;
}

/** Forearm offset in the forearm bone's rest frame; rot composes as qx * qy * qz (degrees). */
export interface ArmPose {
  arm: { pos: Vec3; rot: Vec3 };
  curl: Curls;
}

export interface ItemPose extends ArmPose {
  /** Wrist bend: hand bone rotation under the clip's handRot, composed qx * qy * qz (degrees). */
  hand: { rot: Vec3 };
  /** Item offset in the socket frame. */
  prop: { pos: Vec3 };
  /**
   * What the clip's `spin` channel turns the item around (socket frame).
   * `rest` is the held turn in degrees, added to the clip's spin.
   */
  spin: { pivot: Vec3; axis: Vec3; rest: number };
}

export interface PoseTable {
  items: Record<ItemKind, ItemPose>;
  /** Off arm: parked out of view, and hooked on each grenade's pull ring. */
  left: { hidden: ArmPose; pin: Record<GrenadeKind, ArmPose> };
}

export const CLIP_NAMES = [
  'knifeDraw',
  'knifeInspect',
  'knifeSlashPrimary',
  'knifeSlashSecondary',
  'nadeDraw',
  'flashInspect',
  'decoyInspect',
  'pinPull',
  'throw',
] as const;
export type ClipName = (typeof CLIP_NAMES)[number];

/**
 * Any clip in the clip files: a required ClipName, or an extra clip that is
 * a variant of one (listed in its `variants`) or an idle loop (`idle`).
 * Extra names are checked when the files load, so a typo fails there.
 */
export type ClipId = string;

/**
 * How an action with variants picks its next clip: 'alternate' walks the
 * list in order (A, B, A, B), 'random' draws by weight and never repeats
 * the clip it played last.
 */
export const VARIANT_PICKS = ['alternate', 'random'] as const;
export type VariantPick = (typeof VARIANT_PICKS)[number];

/** The clips one action can play: the action's own clip first, then its variants. */
export interface VariantSet {
  readonly clips: readonly ClipId[];
  /** Relative weights for 'random', one per clip. */
  readonly weights: readonly number[];
  readonly pick: VariantPick;
}

/** One looping idle clip of an item, drawn by weight (never twice in a row). */
export interface IdleLoop {
  readonly clip: ClipId;
  readonly weight: number;
}

/**
 * How the segment from a key to the next one moves. 'auto' (the default)
 * flows through with monotone cubic tangents; the rest are authored
 * overrides and may break velocity continuity on purpose (snaps):
 *   in      start the segment from rest (anticipation into a move)
 *   out     arrive at the next key at rest
 *   inOut   both: the old smoothstep segment
 *   linear  constant velocity across the segment
 *   hold    keep this key's value, then step to the next at its time
 */
export const CLIP_EASES = ['auto', 'in', 'out', 'inOut', 'linear', 'hold'] as const;
export type ClipEase = (typeof CLIP_EASES)[number];

/**
 * Independent tracks of a clip. A key sets a track by naming it (a curl
 * track is one finger's joint array); each track interpolates only between
 * the keys that set it and holds its first and last values outside them.
 */
export const TRACK_NAMES = [
  'armPos',
  'armRot',
  'handRot',
  'leftPos',
  'spin',
  'left',
  'thumb',
  'index',
  'middle',
  'ring',
  'pinky',
  'leftHandRot',
  'leftThumb',
  'leftIndex',
  'leftMiddle',
  'leftRing',
  'leftPinky',
] as const;
export type TrackName = (typeof TRACK_NAMES)[number];

/** The off hand's curl track for each finger (a key's `leftCurl.<finger>`). */
export const LEFT_CURL_TRACKS = {
  thumb: 'leftThumb',
  index: 'leftIndex',
  middle: 'leftMiddle',
  ring: 'leftRing',
  pinky: 'leftPinky',
} as const satisfies Record<keyof Curls, TrackName>;

/** A key's ease: one for every track it sets, or per track ('auto' for the rest). */
export type KeyEase = ClipEase | Partial<Record<TrackName, ClipEase>>;

/**
 * How a clip file's keys are read. 'dense' (the default, the original
 * format): a key that leaves out a channel the clip animates elsewhere means
 * zero there. 'sparse': it means "no key on that track here". Dense clips are
 * rewritten as explicit sparse keys at load, so the engine has one rule.
 */
export const CLIP_TRACK_MODES = ['dense', 'sparse'] as const;
export type ClipTrackMode = (typeof CLIP_TRACK_MODES)[number];

/**
 * One keyframe. A channel it leaves out has no key here (see ClipTrackMode).
 * `detach` and `release` are step flags: the last key at or before t that
 * sets one decides it.
 */
export interface ClipKey {
  t: number;
  /** Shape of the segment leaving this key, on each track it sets; 'auto' when absent. */
  ease?: KeyEase;
  armPos?: Vec3;
  armRot?: Vec3;
  handRot?: Vec3;
  leftPos?: Vec3;
  spin?: number;
  left?: number;
  curl?: Partial<Curls>;
  /** Off-hand wrist: hand_L rotation over its rest, composed qx * qy * qz (degrees). */
  leftHandRot?: Vec3;
  /** Off-hand finger curls, added to the hidden/pin blend of the left pose (degrees). */
  leftCurl?: Partial<Curls>;
  detach?: number;
  release?: number;
}

/** Keys of every clip: the required ClipNames are always there, extra ClipIds once validated. */
export type ClipTable = Readonly<Record<ClipName, readonly ClipKey[]>> & Readonly<Record<ClipId, readonly ClipKey[]>>;

/** Per-clip timing beside the keys. */
export interface ClipMeta {
  /** Crossfade into the clip, seconds. */
  blendIn: number;
  /** Crossfade into the clip when it cuts one of these clips, seconds, in place of `blendIn`. */
  blendFrom?: Readonly<Record<ClipId, number>>;
  /**
   * When gameplay treats the clip as done (next attack allowed, draw over,
   * throw ready), seconds. Defaults to the clip length; an earlier ready lets
   * the visual tail settle while the player is already free.
   */
  ready: number;
  /**
   * An idle loop: sampled modulo its length, with periodic end tangents so
   * velocity carries across the wrap (C1). Every track it keys starts at 0
   * and ends at the clip length on the same value; no spin, no flags.
   */
  loop: boolean;
}

export type ClipMetaTable = Readonly<Record<ClipName, ClipMeta>> & Readonly<Record<ClipId, ClipMeta>>;


/**
 * Finger follow-through: a critically damped spring per curl joint chasing
 * the sampled curl. `omega` is the natural frequency (rad/s); the mean lag
 * of a critically damped follower is 2 / omega, so a lower omega trails more.
 */
export interface FollowConfig {
  enabled: boolean;
  /** 1 = critically damped. Below 1 rings past the keyed curl; above 1 is rejected. */
  damping: number;
  /** Fixed step the offline (Blender check) simulation uses, seconds. */
  simStep: number;
  /**
   * Follow-through fades out over this long before the item starts to spin
   * and stays off while it spins, seconds: a lagging finger must not still be
   * in the blade's path when the twirl starts.
   */
  spinLookahead: number;
  omega: Record<'thumb' | Finger, number>;
}

export interface FrameCurls {
  thumb: [number, number, number];
  index: [number, number];
  middle: [number, number];
  ring: [number, number];
  pinky: [number, number];
}

/** A sampled clip frame. Mutable so one instance can be reused every frame. */
export interface ClipFrame {
  armPos: [number, number, number];
  armRot: [number, number, number];
  handRot: [number, number, number];
  leftPos: [number, number, number];
  spin: number;
  left: number;
  curl: FrameCurls;
  leftHandRot: [number, number, number];
  leftCurl: FrameCurls;
  detach: boolean;
  release: boolean;
}

/**
 * What to play this frame: a clip at a time, or null for the still idle
 * pose. `since` is how long ago the clip was switched to. When it is
 * missing the clip is taken to have started `t` ago (a slash carrying its
 * gate overshoot), so a new layer's crossfade starts `since ?? t` in and the
 * blend is the same at any frame rate. Pass `since: 0` for a clip that
 * starts this frame at a time past 0.
 */
export type ClipRequest = {
  readonly name: ClipId;
  readonly t: number;
  readonly since?: number;
  /** An idle loop added on top of the clip (offsets from the idle pose), scaled by `weight`. */
  readonly overlay?: ClipOverlay;
} | null;

/** A looping clip played additively over a held pose; `t` is its time, wrapped by the loop. */
export interface ClipOverlay {
  readonly name: ClipId;
  readonly t: number;
  readonly weight: number;
}

export interface Loadout {
  /** False hides knife attacks (the knife can still be held and inspected). */
  knifeAttacks: boolean;
  grenades: Record<GrenadeKind, number>;
}

export interface LoadoutPatch {
  knifeAttacks?: boolean;
  grenades?: Partial<Record<GrenadeKind, number>>;
}

export type SlashClip = 'knifeSlashPrimary' | 'knifeSlashSecondary';

/**
 * The idle loop playing and its time within the cycle. A newly drawn loop
 * starts from its time 0, so on the frame it is drawn t is also how long
 * ago it started, which is what the crossfade into it needs.
 */
export interface IdleLoopState {
  clip: ClipId;
  t: number;
}

/** Every timed state carries the clip it picked on entry (an action may have variants). */
export type ItemState =
  | { kind: 'drawing'; t: number; clip: ClipId }
  | { kind: 'idle'; loop: IdleLoopState | null }
  | { kind: 'inspecting'; t: number; clip: ClipId }
  /** `action` is the gameplay attack (what onSlash reports); `clip` the variant playing it. */
  | { kind: 'slashing'; t: number; clip: ClipId; action: SlashClip }
  /** `from` is the deploy the holster started at (a switch mid-draw starts part-lowered). */
  | { kind: 'holstering'; t: number; next: ItemKind; from: number }
  | { kind: 'pinPull'; t: number; releaseQueued: boolean; clip: ClipId }
  /** Holding the end of the pin pull clip it played; `t` is how long it has been held. */
  | { kind: 'cocked'; clip: ClipId; t: number }
  | { kind: 'throwing'; t: number; released: boolean; clip: ClipId };

export type ItemInput =
  | { type: 'select'; item: ItemKind }
  | { type: 'cycle'; dir: 1 | -1 }
  | { type: 'primaryDown' }
  | { type: 'primaryUp' }
  | { type: 'secondaryDown' }
  | { type: 'secondaryUp' }
  /** Focus or pointer lock lost: forget held buttons and buffered presses (a cocked grenade stays cocked). */
  | { type: 'releaseButtons' }
  | { type: 'inspect' };

export type ItemEvent = { type: 'throw'; kind: GrenadeKind } | { type: 'switched'; item: ItemKind } | { type: 'slash'; action: SlashClip };

export type ThrowListener = (kind: GrenadeKind) => void;

export type SlashListener = (clip: SlashClip) => void;
