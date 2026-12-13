// Offline chasemod glue: match setup, bots, knife hit test, spawns and FX tuning.
// Rules live in src/gamemode; this file only holds client-side numbers.

import { GRAVITY, RUN_SPEED } from '@unsurf/cs-movement';
import type { GrenadeKind as GmGrenade, Phase, Team as GmTeam } from '../gamemode';
import { DAMAGE_PER_UNIT, SAFE_FALL_SPEED } from '../gameplay/fallDamage.config';
import type { Team as AvatarTeam } from '../player-model/player-model.types';
import type { GrenadeKind as VmGrenade, Team as VmTeam } from '../viewmodel/Viewmodel.types';
import type { BotSkill } from './chasemod.types';

export const MATCH_MODES = ['sandbox', 'match'] as const;

export const MATCH_SETUP = {
  /** `?mode=sandbox` forces free roam regardless of the saved menu choice. */
  query: { key: 'mode', sandbox: 'sandbox' },
  storageKey: 'hns.match.setup',
  defaultTeam: 't' as GmTeam,
  defaultBots: 3,
  /** At least one bot, or the match waits for a second player forever. */
  minBots: 1,
  maxBots: 9,
  localId: 'you',
  botIdPrefix: 'bot',
} as const;

/** Gamemode step. Exact in binary so a server can reproduce it (src/gamemode/README.md). */
export const GAMEMODE_DT = 1 / 64;

export const TEAM_TO_AVATAR = { t: 'T', ct: 'CT' } as const satisfies Record<GmTeam, AvatarTeam>;
export const TEAM_TO_VIEWMODEL = { t: 't', ct: 'ct' } as const satisfies Record<GmTeam, VmTeam>;
export const GRENADE_FROM_VIEWMODEL = { flashbang: 'flash', decoy: 'decoy' } as const satisfies Record<VmGrenade, GmGrenade>;
export const GRENADE_TO_VIEWMODEL = { flash: 'flashbang', decoy: 'decoy' } as const satisfies Record<GmGrenade, VmGrenade>;
export const SLASH_TO_ATTACK = { knifeSlashPrimary: 'primary', knifeSlashSecondary: 'secondary' } as const;

export const KNIFE_HIT = {
  /** Eye to hull surface. Stays well inside the rules' 144u origin-to-origin limit. */
  reach: 96,
  /** Forgiveness cone around the crosshair to the hull centre, degrees. */
  coneDeg: 20,
  hullHalfWidth: 16,
  standHeight: 72,
  duckHeight: 54,
} as const;

export const SPAWN = {
  /** Ring of candidate slots around the map spawn. */
  ringStep: 48,
  rings: 6,
  perRing: 8,
  /** Trace down this far to settle a slot on the floor. */
  dropDistance: 256,
  /** Lift a slot this much before the drop so a slope does not start it solid. */
  lift: 8,
  /** A slot whose floor is further below the centre than this is on another level. */
  maxSlotDrop: 48,
  /** T spawn: walk path and straight-line minimums from the CT spawn, u. */
  tMinPath: 1400,
  tMinStraight: 900,
  /** Preferred walk path length; candidates nearer to it win. */
  tTargetPath: 2000,
  /** Stay on roughly the CT spawn's floor, not on a roof. */
  tMaxRise: 160,
  tRiseWeight: 4,
  /** Open floor: all eight grid neighbours walkable. */
  tMinWalkEdges: 8,
  /** Best-scored candidates tried for room to seat every T. */
  tTries: 40,
} as const;

/** Extra fall height assumed on a drop, u: a bot lands a little faster than a dead drop. */
const DROP_LAND_MARGIN = 16;
/** Fall damage a single hurting drop edge may cost, HP. */
const HURT_DROP_MAX_DAMAGE = 50;
/** Fall height whose landing speed is `speed`, u/s, less the landing margin. */
const dropFor = (speed: number): number => Math.floor((speed * speed) / (2 * GRAVITY)) - DROP_LAND_MARGIN;

/** Bot walk grid, built once per world from hull sweeps (nav-grid.ts). */
export const NAV = {
  /** Grid spacing, u. Half a doorway, so a 64u gap always has a node in it. */
  cell: 32,
  /** Brush bucket size for the build's indexed traces, u. */
  brushBucket: 256,
  /** Safety cap on the flood fill. */
  maxNodes: 60000,
  /**
   * Longest free drop an edge may take, u: the highest fall that lands under the
   * fall-damage threshold (v^2 / 2g, about 214u), less `dropLandMargin`.
   * Bots run, not hop, along drop edges.
   */
  maxDrop: dropFor(SAFE_FALL_SPEED),
  dropLandMargin: DROP_LAND_MARGIN,
  dropCostScale: 0.25,
  /**
   * Hurting drops: deeper than `maxDrop`, up to the fall that costs
   * `hurtDropMaxDamage` HP (landing margin included). Each one adds
   * `hurtDropPenalty` to the path cost, so A* only takes one where no free
   * route exists, and a bot only plans drops whose summed damage leaves it
   * `fallHpMargin` HP.
   */
  hurtDropMaxDamage: HURT_DROP_MAX_DAMAGE,
  hurtDropMax: dropFor(SAFE_FALL_SPEED + HURT_DROP_MAX_DAMAGE / DAMAGE_PER_UNIT),
  hurtDropPenalty: 20000,
  fallHpMargin: 25,
  /** A jump edge probes this far above the floor and lands at most `jumpRise` higher. */
  jumpClear: 48,
  /** Jump apex is 57u; keep a margin for the hull clearing the lip. */
  jumpRise: 44,
  jumpCost: 48,
  /** Nodes in one grid column closer than this vertically merge. */
  mergeHeight: 24,
  /** Foot point gap between the hull and the ladder's front face, u. */
  ladderStandoff: 6,
  /** Foot search: floors are scanned in steps of this height up the ladder, u. */
  ladderFootLift: 32,
  /** The climb check sweeps the hull this far in front of the ladder face, u. */
  ladderHug: 1,
  /** How far below the ladder's bottom the floor may be. */
  ladderHangDrop: 200,
  /** Top point: tried this far behind the ladder wall, lifted this far above the ladder top, u. */
  ladderTopInsets: [20, 40, 64],
  ladderTopLifts: [18, 48, 80],
  ladderTopDrop: 96,
  ladderTopMaxAbove: 40,
  /** Shorter than this is a step or a jump, not a ladder. */
  ladderMinRise: 40,
  ladderCostScale: 1.4,
  ladderCost: 64,
  /** Nearest-node search: grid cells either side, and vertical weights. */
  findRadius: 3,
  findBelowWeight: 0.5,
  findAboveWeight: 4,
  /** A* gives up after this many expansions. */
  searchLimit: 40000,
  /** A* scratch buffers are rebuilt before their search stamp counter overflows. */
  stampWrap: 0xfffffff0,
  /** Lift a point this far off a floor so a trace or teleport from it does not start solid, u. */
  startLift: 1,
  /** Ladder ends settle onto grid cells at most this many step heights below them. */
  anchorDropSteps: 2,
} as const;

/** Bot air strafing (bot-strafe.ts). */
export const STRAFE = {
  /** Below this airborne speed a strafe has no heading to work from: just hold forward. */
  minSpeed: 60,
  /** Heading error, in optimal ticks of turn, treated as on course. */
  deadbandTicks: 1.5,
  /** On course, swap strafe side this often to zigzag and keep gaining speed, s. */
  wobblePeriod: 0.18,
} as const;

/** Bot ladder use (bot-ladder.ts). */
export const LADDER_BOT = {
  /** Look this far up while climbing: 45 degrees gives the fastest climb (200 * (cos + sin)). */
  climbPitch: 45,
  /** Jump for a ladder whose bottom is above the hull top, from this close to its face, u. */
  hangJumpDist: 40,
  /** Climb done once the hull is within this of the ladder top and off it, u. */
  topSlack: 8,
  /** Going down: jump off once the feet are this close to the foot point, u. */
  dismountHeight: 20,
  /** Exit reached when standing within this of the top point, u. */
  exitReach: 24,
  /** Fell further than this below the top point while exiting: give up, u. */
  exitFall: 48,
  /** Phase timeouts, s. */
  approachTimeout: 3,
  climbTimeout: 8,
  exitTimeout: 1.5,
  /** Fall-offs back to the approach before the ladder is abandoned. */
  maxRetries: 2,
} as const;

export const BOT = {
  /** Brains re-plan at this interval; each plan costs a few world traces. Steering runs every tick. */
  thinkInterval: 0.1,
  /** CTs only see Ts this close with a clear line. */
  sightRange: 3000,
  /** Eye height used for bot sight lines. */
  eyeHeight: 64,
  /** Sight timer drains at this share of its fill rate (0.5 = half as fast), so a flickering corner line keeps a target noticed. */
  sightDecay: 0.5,
  /** Chase straight (no path) at a visible T within this height difference, u. */
  directMaxRise: 40,
  /** Inside this range a visible T gets faced and knifed instead of run past, u. */
  closeRange: 160,
  /** Stop pressing forward this close to the T so the bot does not run through it, u. */
  holdRange: 40,
  /** Lead: assumed CT speed and the most seconds of target motion to aim ahead (scaled by the skill's `leadScale`). */
  chaseSpeed: 260,
  leadMax: 0.6,
  closeLead: 0.15,
  /** A noise hint this close is reached: guess again, u. */
  hintArrive: 96,
  /** Guesses tried per hint before keeping the last one; each lands closer to the T. */
  hintTries: 4,
  /** CT swings when the T is this close, origin to origin, u. */
  swingRange: 80,
  /** Inside this range aim at the T's hull with no lead, u. Wider than `swingRange`, so a swing always aims at the hull. */
  swingAimRange: 120,
  /** Airborne inside this range, look at the T instead of along the strafe, u. */
  airAimRange: 160,
  /** Aim this far above the target's feet: the hull centre. */
  swingAimHeight: 36,
  /** A skipped swing (failed `swingChance`) waits this share of the swing interval, s. */
  swingSkipShare: 0.5,
  /** On the ground, hold forward only once the view is within this of the run line, degrees. */
  turnRunDeg: 60,
  /** Straight runs: floor is probed every this many units along the line, and may sit at most `floorSlack` below its lower end, u. */
  floorProbeStep: 32,
  floorSlack: 24,
  /**
   * Waypoint more than `dropBrakeRise` below: on the ground, faster than `dropApproachSpeed` (u/s) and
   * moving more than `dropAlignDeg` off the line to it, brake first; in the air, steer toward the
   * velocity that lands on it while that is more than `dropSteerMin` u/s off.
   */
  dropBrakeRise: 24,
  dropApproachSpeed: 100,
  dropAlignDeg: 30,
  dropSteerMin: 20,
  /** Bunny hop toward a waypoint at least this far away, u. */
  hopMinDist: 220,
  /** ...and only once running at least this fast, u/s. */
  hopMinSpeed: 200,
  /** Jump edges: take off this close to the landing node, u. */
  jumpTrigger: 64,
  /** Path following: nodes looked ahead for progress and string pulling. */
  lookahead: 12,
  progressRiseWeight: 2,
  /** Re-plan at least this often, s, and whenever the bot is this far off its path, u. */
  repathInterval: 0.6,
  offPathDist: 160,
  /** Start a ladder once this close to its foot (or top) point, u. */
  ladderStartDist: 40,
  /** A node the bot got stuck heading for, or a ladder it failed to climb, is routed round this long, s. */
  avoidTime: 6,
  /** After a straight run or face-off at a T gets stuck, path over the grid for this long, s. */
  directBanTime: 2,
  /** T bots throw at a CT inside this range, at most this often. */
  throwRange: 700,
  throwMinRange: 150,
  /** Closer than this a T bot holding a decoy throws it before a flash, u. */
  decoyRange: 350,
  throwInterval: 6,
  throwChancePerSecond: 0.35,
  /** Face the CT for this long so the rules step reads the aim, s. */
  throwHoldTime: 0.05,
  /** Throw once the view is this close to the CT, degrees; give up turning after `throwFaceTimeout`, s. */
  throwFaceDeg: 12,
  throwFaceTimeout: 1,
  throwAimHeight: 48,
  /** T flee goals: random nodes sampled per pick, re-picked this often, s. */
  fleeSamples: 32,
  fleeRepick: 3,
  fleeArrive: 96,
  /** Distance from CTs past which a goal is "far enough", u. */
  fleeFarEnough: 1600,
  fleeSelfWeight: 0.35,
  /** A goal no CT can see from its eye scores this much more, u. */
  fleeHiddenBonus: 600,
  /** A goal behind a CT (cosine of the angle between them) is penalised. */
  fleeCrossCos: 0.5,
  fleeCrossPenalty: 2000,
  /** Without a nav grid, flee this far straight away from the CT, u. */
  fleeStep: 400,
  /** Stuck: moved less than `stuckDist` over `stuckTime` while trying to move. */
  stuckDist: 24,
  stuckTime: 0.6,
  /** A run of stuck windows ends once the bot is this far from where it began, u. */
  stuckClearDist: 64,
  /** Repath after this many stuck windows in a row; back off after this many. */
  stuckRepathAfter: 2,
  stuckBackAfter: 3,
  /** How long a recovery strafe and the re-pick offset last. */
  recoverTime: 0.5,
  recoverYawDeg: 60,
  /** A teammate this close pushes the waypoint sideways by `crowdOffset`, u. */
  crowdDist: 64,
  crowdOffset: 72,
  /** Random wander when no target is known, or while flashed. */
  wanderTurnInterval: 2.5,
  /** A flashed bot steers blindly. */
  blindThreshold: 0.4,
  /** T jukes: a CT closer than `jukeRange` and closing faster than `jukeClosingSpeed` (u/s) can set one off. */
  jukeRange: 420,
  jukeClosingSpeed: 60,
  /** A juke line turned further than this from straight away from the CT is refused, degrees. */
  jukeMaxOffAwayDeg: 135,
  /** The juke line must be runnable for this far past where the cut ends at the current speed, u. */
  jukeProbe: 160,
  /** Juke angle, length and cooldown are scaled by a random factor in [1 - spread, 1 + spread]. */
  jukeSpread: 0.25,
  /** A juke whose roll fails waits this long before the next roll, s. */
  jukeRetry: 0.4,
} as const;

export const BOT_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];
export const BOT_DEFAULT_DIFFICULTY: BotDifficulty = 'normal';

/**
 * Per-difficulty bot skill. `hard` keeps the pre-tuning CT numbers (no
 * reaction delay, instant turns, perfect aim and knowledge); `normal` is the
 * default and aims to be beatable by an average player.
 */
export const BOT_SKILL = {
  easy: {
    reactionTime: 0.6,
    turnRate: 240,
    aimErrorDeg: 34,
    aimWobblePeriod: 0.6,
    swingConeDeg: 16,
    swingInterval: 1.1,
    swingChance: 0.5,
    // Just over run speed: air control for jump edges, almost no speed gained by strafing.
    chaseHopMaxSpeed: RUN_SPEED + 10,
    leadScale: 0.2,
    memoryTime: 2,
    huntUnseen: false,
    hintInterval: 4,
    hintError: 640,
    jukeChance: 0.45,
    jukeAngleDeg: 55,
    jukeTime: 0.35,
    jukeCooldown: 2.6,
    jukeThrowChance: 0.3,
  },
  normal: {
    reactionTime: 0.35,
    turnRate: 400,
    aimErrorDeg: 26,
    aimWobblePeriod: 0.45,
    swingConeDeg: 12,
    swingInterval: 0.8,
    swingChance: 0.7,
    chaseHopMaxSpeed: 270,
    leadScale: 0.5,
    memoryTime: 3,
    huntUnseen: false,
    hintInterval: 2.5,
    hintError: 384,
    jukeChance: 0.75,
    jukeAngleDeg: 70,
    jukeTime: 0.45,
    jukeCooldown: 1.6,
    jukeThrowChance: 0.45,
  },
  hard: {
    reactionTime: 0,
    turnRate: Number.POSITIVE_INFINITY,
    aimErrorDeg: 0,
    aimWobblePeriod: 0.45,
    swingConeDeg: 180,
    swingInterval: 0.45,
    swingChance: 1,
    chaseHopMaxSpeed: Number.POSITIVE_INFINITY,
    leadScale: 1,
    memoryTime: 4,
    huntUnseen: true,
    hintInterval: 1,
    hintError: 0,
    jukeChance: 0.9,
    jukeAngleDeg: 80,
    jukeTime: 0.5,
    jukeCooldown: 1.2,
    jukeThrowChance: 0.6,
  },
} as const satisfies Record<BotDifficulty, BotSkill>;

/** Fall damage applies in these phases only: not while waiting for players or after the round is decided. */
export const FALL_DAMAGE_PHASES = ['freeze', 'active'] as const satisfies readonly Phase[];

/** Spectator camera after death, u/s. */
export const FREE_CAM = { speed: 700, walkScale: 0.35 } as const;

/** Third-person look for bots and the ice / immunity cues on avatars. */
export const AVATAR_FX = {
  iceColor: 0x8fd8ff,
  /** How far the body colour moves toward ice, 0..1. */
  iceColorMix: 0.6,
  iceEmissive: 0x2a6f9a,
  iceEmissiveIntensity: 0.9,
  /** Immune Ts blink at this rate (Hz) with this share of the cycle hidden. */
  immunityBlinkHz: 8,
  immunityHiddenShare: 0.35,
} as const;

export const GRENADE_FX = {
  /** Longest side of the in-flight grenade mesh, u. */
  meshLength: 6,
  spinRate: 12,
  urls: { flash: '/models/flashbang.glb', decoy: '/models/decoy.glb' } satisfies Record<GmGrenade, string>,
  placeholder: {
    color: { flash: 0xd8d8d8, decoy: 0x6fc4ff } satisfies Record<GmGrenade, number>,
    segments: 10,
    roughness: 0.5,
    metalness: 0.4,
  },
  /** In-flight tumble: second axis turns at this share of the first. */
  spinRatio: 0.7,
  /** Pop sphere grows from `startScale` to `startScale + 1` over its life. */
  flashPop: { color: 0xffffff, radius: 90, segments: 16, duration: 0.35, startScale: 0.4, lightIntensity: 6, lightRange: 900 },
  /** Normal blending: additive white washed out bright floors. */
  decoyRing: { color: 0x7fd4ff, duration: 1.1, linger: 2.2, thickness: 12, opacity: 0.8, segments: 64, startScale: 0.01, lift: 1 },
} as const;
