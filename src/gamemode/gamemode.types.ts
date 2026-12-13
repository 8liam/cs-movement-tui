import type { GRENADE_KINDS, KNIFE_ATTACKS, PHASES, TEAMS } from './gamemode.config';

export type Team = (typeof TEAMS)[number];
export type Phase = (typeof PHASES)[number];
export type GrenadeKind = (typeof GRENADE_KINDS)[number];
export type KnifeAttack = (typeof KNIFE_ATTACKS)[number];
export type PlayerId = string;

/** Plain Source-unit vector, y-up. */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

// World access. The only way this module sees geometry.

export interface TraceHit {
  /** 0..1 along the segment; 1 means nothing was hit. */
  readonly fraction: number;
  /** Surface normal at the hit, null when fraction is 1. */
  readonly normal: Vec3 | null;
}

export interface GamemodeWorld {
  /** Point trace (zero-size hull) against static geometry. */
  trace(from: Vec3, to: Vec3): TraceHit;
}

// State. Plain JSON data: safe to structuredClone and send over the wire.

export type Inventory = Record<GrenadeKind, number>;

export interface FlashEffect {
  /** Peak white-out, 0..1. */
  readonly intensity: number;
  /** Full intensity until this time. */
  readonly holdUntil: number;
  /** Linear fade to 0 ends at this time. */
  readonly fadeUntil: number;
}

export interface PlayerState {
  readonly id: PlayerId;
  readonly team: Team;
  /** Join order, used for deterministic rebalancing. */
  readonly joinSeq: number;
  readonly alive: boolean;
  readonly hp: number;
  readonly origin: Vec3;
  readonly eye: Vec3;
  /** Unit view direction. */
  readonly forward: Vec3;
  readonly velocity: Vec3;
  readonly inventory: Inventory;
  /** Decoy freeze end time; 0 when never frozen. Round-start freeze is phase driven. */
  readonly decoyFrozenUntil: number;
  readonly flash: FlashEffect | null;
  readonly nextKnifeAt: number;
  /** Knife immunity end time after surviving a stab; 0 when never hit. */
  readonly knifeImmuneUntil: number;
}

export interface GrenadeState {
  readonly id: number;
  readonly kind: GrenadeKind;
  readonly ownerId: PlayerId;
  readonly ownerTeam: Team;
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly thrownAt: number;
  /** Time it came to rest, null while moving. */
  readonly restingSince: number | null;
}

export type RoundResult =
  | { readonly winner: 'ct'; readonly reason: 'elimination' }
  | { readonly winner: 't'; readonly reason: 'timer' | 'ctsLeft' };

export type PhaseState =
  | { readonly kind: 'waiting' }
  | { readonly kind: 'freeze'; readonly endsAt: number; readonly startedAt: number }
  | { readonly kind: 'active'; readonly endsAt: number }
  | {
      readonly kind: 'roundEnd';
      readonly endsAt: number;
      readonly result: RoundResult;
      /** Applied when the next round starts. */
      readonly pendingSwap: SwapReason | null;
    };

export interface GamemodeState {
  readonly time: number;
  readonly round: number;
  readonly phase: PhaseState;
  /** Sorted by id. Never iterate object keys: order must match across client and server. */
  readonly players: readonly PlayerState[];
  readonly grenades: readonly GrenadeState[];
  readonly nextGrenadeId: number;
  readonly nextJoinSeq: number;
  /** Round wins per side. Swapped along with the players. */
  readonly scores: Record<Team, number>;
  readonly tWinStreak: number;
  readonly lastResult: RoundResult | null;
}

// Inputs. One per player per step; players without input keep their last pose.

export interface PlayerInput {
  readonly origin: Vec3;
  readonly eye: Vec3;
  readonly forward: Vec3;
  readonly velocity: Vec3;
  readonly throw?: GrenadeKind;
  /**
   * Hit detection belongs to the caller; the module validates team, range, cooldown, freeze.
   * `viewmodelPaced`: the swing was timed by the local viewmodel's clip gate, so the
   * cooldown check allows KNIFE_CONFIG.viewmodelSlack early. Bots never set it.
   */
  readonly knife?: { readonly attack: KnifeAttack; readonly targetId: PlayerId | null; readonly viewmodelPaced?: boolean };
}

export type StepInputs = Readonly<Record<PlayerId, PlayerInput>>;

// Events.

export type RejectReason =
  | 'dead'
  | 'phase'
  | 'frozen'
  | 'wrongTeam'
  | 'cooldown'
  | 'noAmmo'
  | 'outOfRange'
  | 'invalidTarget'
  | 'immune';

export type SwapReason = 'ctWin' | 'tStreak';

export type GamemodeEvent =
  | { readonly type: 'phaseChanged'; readonly from: Phase; readonly to: Phase }
  | { readonly type: 'roundStarted'; readonly round: number }
  | { readonly type: 'ctsReleased' }
  | { readonly type: 'roundEnded'; readonly result: RoundResult }
  | { readonly type: 'teamsSwapped'; readonly reason: SwapReason }
  | { readonly type: 'playerMoved'; readonly playerId: PlayerId; readonly team: Team }
  | { readonly type: 'grenadeThrown'; readonly grenadeId: number; readonly kind: GrenadeKind; readonly ownerId: PlayerId }
  | { readonly type: 'grenadeBounced'; readonly grenadeId: number; readonly pos: Vec3 }
  | { readonly type: 'grenadeRested'; readonly grenadeId: number; readonly pos: Vec3 }
  | { readonly type: 'grenadeDetonated'; readonly grenadeId: number; readonly kind: GrenadeKind; readonly pos: Vec3 }
  | { readonly type: 'playerFlashed'; readonly playerId: PlayerId; readonly grenadeId: number; readonly effect: FlashEffect }
  | { readonly type: 'playerFrozen'; readonly playerId: PlayerId; readonly grenadeId: number; readonly until: number }
  | { readonly type: 'knifeSwing'; readonly playerId: PlayerId; readonly attack: KnifeAttack }
  | { readonly type: 'playerDamaged'; readonly playerId: PlayerId; readonly attackerId: PlayerId | null; readonly damage: number; readonly hp: number }
  | { readonly type: 'playerKilled'; readonly playerId: PlayerId; readonly attackerId: PlayerId | null }
  | { readonly type: 'actionRejected'; readonly playerId: PlayerId; readonly action: 'knife' | 'throw'; readonly reason: RejectReason };

export interface StepResult {
  readonly state: GamemodeState;
  readonly events: readonly GamemodeEvent[];
}

// Read model for the UI.

export interface PlayerView {
  readonly phase: Phase;
  readonly round: number;
  /** Seconds left in the current phase; null while waiting. */
  readonly phaseTimeLeft: number | null;
  readonly team: Team | null;
  readonly alive: boolean;
  readonly hp: number;
  /** Round-start CT freeze: seconds left, and 0..1 progress (1 = just frozen, 0 = free). Null if not a frozen CT. */
  readonly ctFreeze: { readonly timeLeft: number; readonly progress: number } | null;
  /** Report section 3: CT screen blacked out during the round-start freeze. */
  readonly blackout: boolean;
  /** Decoy freeze end time, null when not decoy-frozen. */
  readonly frozenUntil: number | null;
  readonly canMove: boolean;
  /** Current white-out 0..1 and seconds until it is gone. */
  readonly flashIntensity: number;
  readonly flashTimeLeft: number;
  /** Seconds of knife immunity left after surviving a stab; 0 when vulnerable. */
  readonly knifeImmuneTimeLeft: number;
  readonly inventory: Inventory;
  readonly scores: Record<Team, number>;
  readonly tWinStreak: number;
  readonly lastResult: RoundResult | null;
}
