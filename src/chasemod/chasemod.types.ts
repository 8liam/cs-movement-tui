import type { LadderVolume } from '@unsurf/cs-movement';
import type { GrenadeKind as GmGrenade, KnifeAttack, PlayerId, Team as GmTeam, Vec3 } from '../gamemode';
import type { MATCH_MODES } from './chasemod.config';

export type MatchMode = (typeof MATCH_MODES)[number];

/** What the menu picks: free roam, or a match on one side with N practice bots. */
export type MatchSetup =
  | { readonly mode: 'sandbox' }
  | { readonly mode: 'match'; readonly team: GmTeam; readonly bots: number };

/** One target the knife test can hit: a standing or ducked hull at `origin` (feet). */
export interface KnifeTarget {
  readonly id: PlayerId;
  readonly origin: Vec3;
  readonly height: number;
}

export interface KnifeHit {
  readonly id: PlayerId;
  /** Eye to the hit point on the hull, u. */
  readonly distance: number;
}

/** Point trace used by the knife and bot line-of-sight checks: fraction 1 = clear. */
export type PointTrace = (from: Vec3, to: Vec3) => { readonly fraction: number };

/** Movement intent a bot hands its PlayerController for one tick. */
export interface BotIntent {
  /** Degrees, PlayerController convention: 0 looks down -Z, grows to the left. */
  readonly yaw: number;
  readonly pitch: number;
  readonly forward: boolean;
  readonly back: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly jump: boolean;
  readonly throw: GmGrenade | null;
  readonly knife: KnifeAttack | null;
}

/** What a bot brain sees of another player. */
export interface BotPerception {
  readonly id: PlayerId;
  readonly team: GmTeam;
  readonly alive: boolean;
  readonly origin: Vec3;
  readonly velocity: Vec3;
}

export type NavEdgeKind = 'walk' | 'drop' | 'jump' | 'ladder';

export interface NavEdge {
  readonly to: number;
  readonly kind: NavEdgeKind;
  readonly cost: number;
  /** Index into `NavGraph.ladders` for ladder edges. */
  readonly ladder: number | null;
  /** Fall damage a bot takes on this edge, HP; 0 for every edge but a hurting drop. */
  readonly damage: number;
}

export interface NavNode {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly ix: number;
  readonly iz: number;
  readonly edges: NavEdge[];
}

/** Walk grid the bots path over. Built once per world; see nav-grid.ts. */
export interface NavGraph {
  readonly cell: number;
  readonly nodes: readonly NavNode[];
  /** "ix,iz" grid column to the node ids stacked in it. */
  readonly columns: ReadonlyMap<string, readonly number[]>;
  readonly ladders: readonly LadderVolume[];
  /** Foot and top stand points per ladder; null where the ladder has no usable top ledge. */
  readonly ladderEnds: ReadonlyArray<{ readonly foot: Vec3; readonly top: Vec3 } | null>;
}

/** How sharp a bot plays; presets live in BOT_SKILL (chasemod.config.ts). */
export interface BotSkill {
  /** Seconds a target must stay in sight before the bot reacts to it. */
  readonly reactionTime: number;
  /** Fastest view turn on the ground and while aiming, degrees per second. Air strafes are not limited. */
  readonly turnRate: number;
  /** CT aim error: a random yaw offset up to this size, re-rolled after each swing and every `aimWobblePeriod`, degrees. */
  readonly aimErrorDeg: number;
  readonly aimWobblePeriod: number;
  /** Swing only once the view is this close to the (offset) aim point, degrees. */
  readonly swingConeDeg: number;
  /** Seconds between swing attempts; the rules enforce the real cooldown. */
  readonly swingInterval: number;
  /** Chance an in-reach, on-aim swing is taken; a skipped one waits part of the interval. */
  readonly swingChance: number;
  /** A chasing CT does not jump again above this ground speed, u/s, so its bunny hops stay slow. */
  readonly chaseHopMaxSpeed: number;
  /** Share of the full lead a CT aims ahead of a moving T, 0..1. */
  readonly leadScale: number;
  /** After losing sight, run to the last sighting for this long, s. */
  readonly memoryTime: number;
  /** Past that, head straight for the nearest T (perfect knowledge). Off: follow a noisy hint instead. */
  readonly huntUnseen: boolean;
  /** Noisy hint: refreshed this often, s, landing up to `hintError` u from the nearest T. */
  readonly hintInterval: number;
  readonly hintError: number;
  /** T juke: chance a trigger turns into one, the turn off the flee line, its length and the gap to the next, s. */
  readonly jukeChance: number;
  readonly jukeAngleDeg: number;
  readonly jukeTime: number;
  readonly jukeCooldown: number;
  /** Chance a juke trigger becomes a grenade throw instead, when one is ready. */
  readonly jukeThrowChance: number;
}
