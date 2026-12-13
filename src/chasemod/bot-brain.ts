import { GRAVITY } from '@unsurf/cs-movement';
import type { Inventory, PlayerId, Team, Vec3 } from '../gamemode';
import { ladderStep, startLadder, type LadderTask } from './bot-ladder';
import { airStrafe, angleDiff, yawToward, type StrafeParams } from './bot-strafe';
import { BOT, BOT_DEFAULT_DIFFICULTY, BOT_SKILL, NAV, STRAFE } from './chasemod.config';
import type { BotIntent, BotPerception, BotSkill, NavEdgeKind, NavGraph, PointTrace } from './chasemod.types';
import { DEG, flatDist } from './geom';
import { findPath, nearestNode, type PathAvoid } from './nav-grid';

export { angleDiff, yawToward } from './bot-strafe';

/** Unit view vector for a PlayerController yaw/pitch pair (pitch positive looks up). */
export function viewForward(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch * DEG);
  return { x: -Math.sin(yaw * DEG) * cp, y: Math.sin(pitch * DEG), z: -Math.cos(yaw * DEG) * cp };
}

/**
 * Where to run to meet a moving target: its position advanced by its velocity
 * for the time a chaser at `chaseSpeed` needs to cover the gap, capped at
 * `maxLead` seconds so a far target does not drag the aim across the map.
 */
export function leadPoint(from: Vec3, target: Vec3, targetVel: Vec3, chaseSpeed: number, maxLead: number): Vec3 {
  const dist = Math.hypot(target.x - from.x, target.z - from.z);
  const t = Math.min(maxLead, dist / Math.max(chaseSpeed, 1));
  return { x: target.x + targetVel.x * t, y: target.y, z: target.z + targetVel.z * t };
}

/** Turn from `current` toward `target` by at most `maxStep` degrees. */
export function turnToward(current: number, target: number, maxStep: number): number {
  const d = angleDiff(target, current);
  return Math.abs(d) <= maxStep ? target : current + Math.sign(d) * maxStep;
}

/** Closing speed of `chaser` on `self` along the line between them, u/s; positive when the gap shrinks. */
export function closingSpeed(self: { readonly origin: Vec3; readonly velocity: Vec3 }, chaser: { readonly origin: Vec3; readonly velocity: Vec3 }): number {
  const dx = self.origin.x - chaser.origin.x;
  const dz = self.origin.z - chaser.origin.z;
  const len = Math.hypot(dx, dz) || 1;
  return ((chaser.velocity.x - self.velocity.x) * dx + (chaser.velocity.z - self.velocity.z) * dz) / len;
}

const IDLE: BotIntent = { yaw: 0, pitch: 0, forward: false, back: false, left: false, right: false, jump: false, throw: null, knife: null };

export interface BotSelf {
  readonly team: Team;
  readonly origin: Vec3;
  readonly velocity: Vec3;
  readonly yaw: number;
  readonly onGround: boolean;
  readonly onLadder: boolean;
  /** Current flash white-out, 0..1. */
  readonly blind: number;
  readonly inventory: Inventory;
  /** Current HP: caps the fall damage a planned drop may cost. */
  readonly hp: number;
  /** The rules accept a throw in the current phase. */
  readonly canThrow: boolean;
}

/** World queries a brain may make. */
export interface BotWorld {
  /** Point trace for sight lines: fraction 1 = clear. */
  readonly trace: PointTrace;
  /** Can a standing hull move in a straight line from `from` to `to` (feet), stepping small lips? */
  readonly hullClear: (from: Vec3, to: Vec3) => boolean;
  readonly nav: NavGraph | null;
  readonly strafe: StrafeParams;
}

type Mode = 'idle' | 'run' | 'hop' | 'jump' | 'face' | 'wander';

/**
 * Practice-bot brain in two halves. `think` runs a few times a second: it
 * picks the target, plans a path over the nav grid, string-pulls it to the
 * furthest point a hull can run to in a line, and watches for getting stuck.
 * `steer` runs every movement tick: it turns that plan into the same keys and
 * view a player would use, ground running and bunny hops with CS air strafes,
 * ladder climbs, knife swings and grenade throws.
 */
export class BotBrain {
  private mode: Mode = 'idle';
  private waypoint: Vec3 | null = null;
  private targetId: PlayerId | null = null;
  private targetVisible = false;
  private lastSeen: Vec3 | null = null;
  private memory = 0;
  /** Seconds of sight on the nearest visible enemy, filled while seen and drained while not. */
  private sightTimer = 0;
  /** Reacted to that enemy: set once the sight timer passes the reaction time, cleared once it drains to zero. */
  private noticed = false;
  /** Noisy guess at where the nearest T is, when no sighting is fresh. */
  private hint: Vec3 | null = null;
  private hintTimer = 0;
  /** CT aim offset from the target, degrees; re-rolled after each swing and every wobble period. */
  private aimOffset = 0;
  private aimTimer = 0;
  /** Juke in progress: the point it runs at and how long is left, s. */
  private jukePoint: Vec3 | null = null;
  private jukeTimer = 0;
  private jukeCooldown = 0;
  private throwFaceTimer = 0;
  private path: number[] | null = null;
  private pathIndex = 0;
  private pathGoal = -1;
  /** HP when the path was planned: its fall damage was budgeted against this. */
  private planHp = Number.POSITIVE_INFINITY;
  private repathTimer = 0;
  private ladder: LadderTask | null = null;
  private ladderTo = -1;
  /** Ladder index of the climb in progress, for banning it if the climb fails. */
  private ladderIndex = -1;
  /** Seconds left on nodes and ladders the planner routes round after failing at them. */
  private readonly avoidNodes = new Map<number, number>();
  private readonly avoidLadders = new Map<number, number>();
  private readonly avoid: { -readonly [K in keyof PathAvoid]: PathAvoid[K] } = {
    nodes: this.avoidNodes,
    ladders: this.avoidLadders,
    maxFallDamage: Number.POSITIVE_INFINITY,
  };
  /** True while the plan is a straight run or face-off at a visible T, not a nav path. */
  private direct = false;
  /** Straight runs and face-offs are off while this counts down, after one got stuck, s. */
  private directBan = 0;
  /** Whether the last face-off tick held forward, so stuck tracking can watch it. */
  private pressing = false;
  private wanderYaw: number;
  private wanderTimer = 0;
  private swingTimer = 0;
  private throwTimer: number;
  private throwAim: PlayerId | null = null;
  private throwHold = 0;
  private pendingThrow: BotIntent['throw'] = null;
  private fleeGoal = -1;
  private fleeTimer = 0;
  private wobble: 1 | -1 = 1;
  private wobbleTimer = 0;
  private stuckWindow = 0;
  private stuckFrom: Vec3 | null = null;
  private stuckCount = 0;
  private recoverTimer = 0;
  private recoverSide: 1 | -1 = 1;
  /** Where the current run of stuck windows began; the count clears only once the bot gets clear of it. */
  private stuckAt: Vec3 | null = null;
  private readonly crowdSide: 1 | -1;

  constructor(
    private readonly random: () => number = Math.random,
    private skill: BotSkill = BOT_SKILL[BOT_DEFAULT_DIFFICULTY],
  ) {
    this.crowdSide = random() < 0.5 ? 1 : -1;
    this.wanderYaw = random() * 360;
    this.throwTimer = BOT.throwInterval * random();
  }

  /** Swap the skill preset mid-match; plans already running finish on the old numbers. */
  setSkill(skill: BotSkill): void {
    this.skill = skill;
  }

  /** Forget per-round memory. */
  reset(): void {
    this.mode = 'idle';
    this.waypoint = null;
    this.targetId = null;
    this.targetVisible = false;
    this.lastSeen = null;
    this.memory = 0;
    this.sightTimer = 0;
    this.noticed = false;
    this.hint = null;
    this.hintTimer = 0;
    this.aimOffset = 0;
    this.aimTimer = 0;
    this.jukePoint = null;
    this.jukeTimer = 0;
    this.jukeCooldown = 0;
    this.throwFaceTimer = 0;
    this.path = null;
    this.planHp = Number.POSITIVE_INFINITY;
    this.ladder = null;
    this.avoidNodes.clear();
    this.avoidLadders.clear();
    this.direct = false;
    this.directBan = 0;
    this.pressing = false;
    this.fleeGoal = -1;
    this.swingTimer = 0;
    this.throwAim = null;
    this.throwHold = 0;
    this.pendingThrow = null;
    this.stuckFrom = null;
    this.stuckCount = 0;
    this.recoverTimer = 0;
    this.stuckAt = null;
    this.throwTimer = BOT.throwInterval * this.random();
  }

  /** Current ladder phase, for debugging. */
  get ladderPhase(): LadderTask['phase'] | null {
    return this.ladder?.phase ?? null;
  }

  /** True while a T juke is running, for debugging and tests. */
  get juking(): boolean {
    return this.jukeTimer > 0;
  }

  // -- planner -----------------------------------------------------------------

  think(dt: number, self: BotSelf, others: readonly BotPerception[], world: BotWorld): void {
    this.throwTimer = Math.max(0, this.throwTimer - dt);
    this.wanderTimer -= dt;
    this.repathTimer -= dt;
    this.fleeTimer -= dt;
    this.hintTimer -= dt;
    this.jukeCooldown = Math.max(0, this.jukeCooldown - dt);
    this.directBan = Math.max(0, this.directBan - dt);
    decay(this.avoidNodes, dt);
    decay(this.avoidLadders, dt);
    this.direct = false;
    // A hurting drop must leave the bot alive with margin; lost HP re-plans against the new limit.
    this.avoid.maxFallDamage = self.hp - NAV.fallHpMargin;
    if (self.hp < this.planHp) this.path = null;
    this.planHp = self.hp;

    if (self.blind >= BOT.blindThreshold) {
      this.mode = 'wander';
      this.targetVisible = false;
      this.trackStuck(dt, self);
      return;
    }
    const enemies = others.filter((o) => o.alive && o.team !== self.team);
    enemies.sort((a, b) => flatDist(self.origin, a.origin) - flatDist(self.origin, b.origin));
    if (self.team === 'ct') this.planChase(dt, self, enemies, world);
    else this.planFlee(dt, self, enemies, world);
    this.spread(self, others, world);
    this.trackStuck(dt, self);
  }

  private sees(self: BotSelf, o: BotPerception, world: BotWorld): boolean {
    if (flatDist(self.origin, o.origin) > BOT.sightRange) return false;
    return world.trace(eyeOf(self.origin), eyeOf(o.origin)).fraction >= 1;
  }

  /** New aim error for the next swing, uniform in +-aimErrorDeg. */
  private rollAim(): void {
    this.aimOffset = (this.random() * 2 - 1) * this.skill.aimErrorDeg;
    this.aimTimer = this.skill.aimWobblePeriod;
  }

  /**
   * The nearest enemy in sight, once the bot has reacted to it. Sight fills a
   * timer and losing it drains the timer more slowly, so a reaction takes
   * `reactionTime` of sight but a sight line flickering round a corner does not
   * reset it.
   */
  private react(dt: number, self: BotSelf, enemies: readonly BotPerception[], world: BotWorld): BotPerception | undefined {
    const visible = enemies.find((o) => this.sees(self, o, world));
    const cap = Math.max(this.skill.reactionTime, BOT.thinkInterval);
    this.sightTimer = visible !== undefined ? Math.min(cap, this.sightTimer + dt) : Math.max(0, this.sightTimer - dt * BOT.sightDecay);
    if (this.sightTimer >= this.skill.reactionTime && visible !== undefined) this.noticed = true;
    else if (this.sightTimer <= 0) this.noticed = false;
    return this.noticed ? visible : undefined;
  }

  private planChase(dt: number, self: BotSelf, enemies: readonly BotPerception[], world: BotWorld): void {
    const seen = this.react(dt, self, enemies, world);
    let goal: Vec3 | null = null;
    let target: BotPerception | undefined = seen;
    if (seen !== undefined) {
      this.lastSeen = seen.origin;
      this.memory = 0;
      this.hint = null;
      goal = seen.origin;
    } else {
      this.memory += dt;
      if (this.lastSeen !== null && this.memory < this.skill.memoryTime && flatDist(self.origin, this.lastSeen) > BOT.swingRange) {
        goal = this.lastSeen;
        target = enemies.find((o) => o.id === this.targetId);
      } else if (this.skill.huntUnseen && enemies[0] !== undefined) {
        // Out of sight for a while: chasemod Ts make noise, go to the nearest one.
        target = enemies[0];
        goal = target.origin;
      } else if (enemies[0] !== undefined) {
        // No perfect knowledge: head for a rough, stale guess at the nearest T.
        target = enemies[0];
        goal = this.noiseHint(self, target, world);
      }
    }
    this.targetId = target?.id ?? null;
    this.targetVisible = seen !== undefined;
    if (goal === null || target === undefined) {
      this.mode = 'wander';
      return;
    }
    const dist = flatDist(self.origin, goal);
    // Mid-climb the ladder plan owns the keys: finish it before engaging.
    const level = Math.abs(goal.y - self.origin.y) < BOT.directMaxRise && this.ladder === null && !self.onLadder;
    if (seen !== undefined && level && this.directBan <= 0) {
      const clear = runnable(world, self.origin, seen.origin);
      if (clear && dist < BOT.closeRange) {
        this.direct = true;
        this.mode = 'face';
        this.waypoint = seen.origin;
        return;
      }
      const lead = leadPoint(self.origin, seen.origin, seen.velocity, BOT.chaseSpeed, BOT.leadMax * this.skill.leadScale);
      const aim = runnable(world, self.origin, lead) ? lead : clear ? seen.origin : null;
      if (aim !== null) {
        this.direct = true;
        this.path = null;
        this.setRun(self, aim);
        return;
      }
    }
    this.follow(self, goal, world);
  }

  /**
   * Where the nearest T roughly is: refreshed every `hintInterval`, and on
   * reaching the last guess with nothing in sight, up to `hintError` off and
   * snapped to the walk grid so the bot never wanders off it.
   */
  private noiseHint(self: BotSelf, target: BotPerception, world: BotWorld): Vec3 | null {
    const reached = this.hint !== null && flatDist(self.origin, this.hint) < BOT.hintArrive;
    if (this.hint === null || this.hintTimer <= 0 || reached) {
      this.hintTimer = this.skill.hintInterval;
      this.hint = this.guessNear(target.origin, world) ?? this.hint;
    }
    return this.hint;
  }

  /** A walk-grid node within `hintError` of `p`. Off the grid, each retry guesses closer; null if none land. */
  private guessNear(p: Vec3, world: BotWorld): Vec3 | null {
    const nav = world.nav;
    if (nav === null) return { ...p };
    for (let i = 0; i < BOT.hintTries; i++) {
      const angle = this.random() * Math.PI * 2;
      const r = this.random() * this.skill.hintError * (1 - i / BOT.hintTries);
      const node = nearestNode(nav, { x: p.x + Math.cos(angle) * r, y: p.y, z: p.z + Math.sin(angle) * r });
      if (node !== null) return { x: node.x, y: node.y, z: node.z };
    }
    return null;
  }

  private planFlee(dt: number, self: BotSelf, enemies: readonly BotPerception[], world: BotWorld): void {
    const chaser = enemies[0];
    this.targetId = chaser?.id ?? null;
    const spotted = this.react(dt, self, enemies, world);
    const nav = world.nav;
    if (chaser === undefined || nav === null) {
      if (chaser === undefined) {
        this.mode = 'wander';
        return;
      }
      const away = { x: self.origin.x - chaser.origin.x, z: self.origin.z - chaser.origin.z };
      const len = Math.hypot(away.x, away.z) || 1;
      this.setRun(self, { x: self.origin.x + (away.x / len) * BOT.fleeStep, y: self.origin.y, z: self.origin.z + (away.z / len) * BOT.fleeStep });
    } else {
      const goal = nav.nodes[this.fleeGoal];
      const threatened = goal !== undefined && flatDist(chaser.origin, goal) < flatDist(self.origin, goal);
      const arrived = goal !== undefined && flatDist(self.origin, goal) < BOT.fleeArrive;
      if (goal === undefined || arrived || threatened || this.fleeTimer <= 0) {
        this.fleeGoal = this.pickFleeGoal(self, enemies, nav, world);
        this.fleeTimer = BOT.fleeRepick;
      }
      const next = nav.nodes[this.fleeGoal];
      if (next !== undefined) this.follow(self, next, world);
      else this.mode = 'wander';
    }

    const dist = flatDist(self.origin, chaser.origin);
    const kind = self.inventory.decoy > 0 && dist < BOT.decoyRange ? 'decoy' : self.inventory.flash > 0 ? 'flash' : self.inventory.decoy > 0 ? 'decoy' : null;
    const canThrow =
      kind !== null &&
      self.canThrow &&
      this.ladder === null &&
      this.throwAim === null &&
      this.throwTimer === 0 &&
      dist <= BOT.throwRange &&
      dist >= BOT.throwMinRange &&
      spotted !== undefined;
    // A CT closing in is the moment to act: juke, or turn and throw.
    const closing = spotted !== undefined && dist < BOT.jukeRange && closingSpeed(self, chaser) > BOT.jukeClosingSpeed;
    if (closing && this.jukeTimer <= 0 && this.jukeCooldown <= 0 && this.ladder === null && !self.onLadder) {
      if (canThrow && this.random() < this.skill.jukeThrowChance) this.startThrow(chaser.id, kind);
      else if (this.random() < this.skill.jukeChance) this.startJuke(self, chaser, world);
      else this.jukeCooldown = BOT.jukeRetry;
    } else if (canThrow && this.random() < BOT.throwChancePerSecond * BOT.thinkInterval) {
      this.startThrow(chaser.id, kind);
    }
  }

  private startThrow(at: PlayerId, kind: NonNullable<BotIntent['throw']>): void {
    // Turn round for the throw; steer releases it once facing and holds the aim until the rules take it.
    this.throwAim = at;
    this.throwHold = 0;
    this.throwFaceTimer = BOT.throwFaceTimeout;
    this.pendingThrow = kind;
    this.throwTimer = BOT.throwInterval;
  }

  /**
   * Break off the flee line to one side for a moment: a sharp cut a chaser's
   * lead overshoots. The side with a hull-clear line wins (random when both
   * are), so the cut uses open floor and does not run into a wall.
   */
  private startJuke(self: BotSelf, chaser: BotPerception, world: BotWorld): void {
    const spread = (): number => 1 + (this.random() * 2 - 1) * BOT.jukeSpread;
    const w = this.waypoint;
    const away = yawToward({ x: self.origin.x - chaser.origin.x, z: self.origin.z - chaser.origin.z });
    const heading = w === null ? away : yawToward({ x: w.x - self.origin.x, z: w.z - self.origin.z });
    const first: 1 | -1 = this.random() < 0.5 ? 1 : -1;
    const angle = this.skill.jukeAngleDeg * spread();
    const time = this.skill.jukeTime * spread();
    // The whole cut, at the current speed, plus a margin must stay on floor.
    const reach = BOT.jukeProbe + flatSpeed(self) * time;
    for (const side of [first, -first]) {
      const yaw = heading + angle * side;
      const f = viewForward(yaw, 0);
      const point = { x: self.origin.x + f.x * reach, y: self.origin.y, z: self.origin.z + f.z * reach };
      // A cut back toward the chaser is a gift, not a juke.
      if (Math.abs(angleDiff(yaw, away)) > BOT.jukeMaxOffAwayDeg) continue;
      if (!runnable(world, self.origin, point)) continue;
      this.jukePoint = point;
      this.jukeTimer = time;
      this.jukeCooldown = this.skill.jukeCooldown * spread();
      return;
    }
    this.jukeCooldown = BOT.jukeRetry;
  }

  /** Far from every CT, not much further from here than needed, and not past a CT. */
  private pickFleeGoal(self: BotSelf, cts: readonly BotPerception[], nav: NavGraph, world: BotWorld): number {
    let best = -1;
    let bestScore = -Infinity;
    for (let i = 0; i < BOT.fleeSamples; i++) {
      const n = nav.nodes[Math.floor(this.random() * nav.nodes.length)];
      if (n === undefined) continue;
      let nearest = Infinity;
      let crosses = false;
      for (const ct of cts) {
        nearest = Math.min(nearest, flatDist(n, ct.origin));
        const toGoal = { x: n.x - self.origin.x, z: n.z - self.origin.z };
        const toCt = { x: ct.origin.x - self.origin.x, z: ct.origin.z - self.origin.z };
        const cos = (toGoal.x * toCt.x + toGoal.z * toCt.z) / ((Math.hypot(toGoal.x, toGoal.z) || 1) * (Math.hypot(toCt.x, toCt.z) || 1));
        if (cos > BOT.fleeCrossCos && Math.hypot(toCt.x, toCt.z) < Math.hypot(toGoal.x, toGoal.z)) crosses = true;
      }
      // Out of every CT's sight: a corner or cover breaks the chase.
      const hidden = cts.every((ct) => world.trace(eyeOf(ct.origin), eyeOf(n)).fraction < 1);
      const score =
        Math.min(nearest, BOT.fleeFarEnough) -
        flatDist(self.origin, n) * BOT.fleeSelfWeight -
        (crosses ? BOT.fleeCrossPenalty : 0) +
        (hidden ? BOT.fleeHiddenBonus : 0);
      if (score > bestScore) {
        bestScore = score;
        best = n.id;
      }
    }
    return best;
  }

  private setRun(self: BotSelf, point: Vec3, jump = false): void {
    this.waypoint = point;
    const far = flatDist(self.origin, point) > BOT.hopMinDist;
    this.mode = jump ? 'jump' : far ? 'hop' : 'run';
  }

  /** Off the grid with no path: run straight only where that line has floor, else stand and wait for a plan. */
  private runOrHold(self: BotSelf, world: BotWorld, goal: Vec3): void {
    if (runnable(world, self.origin, goal)) this.setRun(self, goal);
    else {
      this.mode = 'idle';
      this.waypoint = null;
    }
  }

  /** Path over the nav grid toward `goal`, string-pulled, with ladder and jump edges handed to steer. */
  private follow(self: BotSelf, goal: Vec3, world: BotWorld): void {
    const nav = world.nav;
    if (nav === null) {
      this.setRun(self, goal);
      return;
    }
    if (this.ladder !== null) return;
    const goalNode = nearestNode(nav, goal);
    const startNode = nearestNode(nav, self.origin);
    if (goalNode === null || startNode === null) {
      this.runOrHold(self, world, goal);
      return;
    }
    const current = this.path === null ? undefined : nav.nodes[this.path[this.pathIndex] ?? -1];
    const offPath = current === undefined || flatDist(self.origin, current) > BOT.offPathDist;
    if (this.path === null || goalNode.id !== this.pathGoal || this.repathTimer <= 0 || offPath) {
      this.path = findPath(nav, startNode.id, goalNode.id, this.avoid);
      this.pathIndex = 0;
      this.pathGoal = goalNode.id;
      this.repathTimer = BOT.repathInterval;
    }
    const path = this.path;
    if (path === null || path.length === 0) {
      this.runOrHold(self, world, goal);
      return;
    }
    // Progress: snap to the closest upcoming node, never past a ladder.
    let bestI = this.pathIndex;
    let bestD = Infinity;
    for (let i = this.pathIndex; i < Math.min(path.length, this.pathIndex + BOT.lookahead); i++) {
      const n = nav.nodes[path[i] ?? -1];
      if (n === undefined) break;
      const d = flatDist(self.origin, n) + Math.abs(n.y - self.origin.y) * BOT.progressRiseWeight;
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
      if (i > this.pathIndex && edgeKind(nav, path[i - 1], path[i]) === 'ladder') break;
    }
    this.pathIndex = bestI;
    const here = nav.nodes[path[bestI] ?? -1];
    if (here === undefined) return;
    if (bestI >= path.length - 1) {
      // Last node: on to the goal itself only if the line there has floor, else hold the node.
      this.setRun(self, runnable(world, self.origin, goal) ? goal : here);
      return;
    }
    const first = edgeKind(nav, path[bestI], path[bestI + 1]);
    if (first === 'ladder') {
      const next = nav.nodes[path[bestI + 1] ?? -1];
      const edge = here.edges.find((e) => e.to === next?.id);
      const ends = edge?.ladder === null || edge === undefined ? null : nav.ladderEnds[edge.ladder];
      const volume = edge?.ladder === null || edge === undefined ? undefined : nav.ladders[edge.ladder];
      if (next !== undefined && ends !== null && ends !== undefined && volume !== undefined && flatDist(self.origin, here) < BOT.ladderStartDist) {
        this.ladder = startLadder(volume, ends.foot, ends.top, next.y > here.y ? 'up' : 'down');
        this.ladderTo = bestI + 1;
        this.ladderIndex = edge?.ladder ?? -1;
        return;
      }
      this.setRun(self, here);
      this.mode = 'run';
      return;
    }
    if (first === 'jump') {
      const next = nav.nodes[path[bestI + 1] ?? -1];
      if (next !== undefined) this.setRun(self, next, true);
      return;
    }
    let pick = bestI + 1;
    let drops = first === 'drop';
    for (let j = bestI + 1; j < Math.min(path.length, bestI + BOT.lookahead); j++) {
      const kind = edgeKind(nav, path[j - 1], path[j]);
      if (kind !== 'walk' && kind !== 'drop') break;
      const n = nav.nodes[path[j] ?? -1];
      if (n === undefined || !runnable(world, self.origin, n)) break;
      pick = j;
      // One drop per straight run: past a ledge the floor check cannot tell a terrace from the next drop.
      if (kind === 'drop' || drops) {
        drops = true;
        break;
      }
    }
    const target = nav.nodes[path[pick] ?? -1];
    if (target !== undefined) this.setRun(self, target);
    // Hopping off a ledge adds the jump to the fall: walk drops so they stay under the damage threshold.
    if (drops && this.mode === 'hop') this.mode = 'run';
  }

  /** Two bots on one line read as one: shift this bot's waypoint to its own side of a nearby teammate's. */
  private spread(self: BotSelf, others: readonly BotPerception[], world: BotWorld): void {
    const w = this.waypoint;
    if (w === null || (this.mode !== 'run' && this.mode !== 'hop')) return;
    if (!others.some((o) => o.alive && o.team === self.team && flatDist(o.origin, self.origin) < BOT.crowdDist)) return;
    const dx = w.x - self.origin.x;
    const dz = w.z - self.origin.z;
    const len = Math.hypot(dx, dz);
    if (len < BOT.crowdOffset) return;
    const side = BOT.crowdOffset * this.crowdSide;
    const shifted = { x: w.x - (dz / len) * side, y: w.y, z: w.z + (dx / len) * side };
    if (runnable(world, self.origin, shifted)) this.waypoint = shifted;
  }

  private trackStuck(dt: number, self: BotSelf): void {
    // A face-off counts while it holds forward: a low rail between bot and T pins it just the same.
    // Idle means no path from here, so it counts too: recovery moves the bot until a plan turns up.
    // Standing to turn for a throw is not stuck.
    const moving = (this.mode !== 'face' || this.pressing) && this.ladder === null && !self.onLadder && this.throwAim === null;
    if (!moving || this.stuckFrom === null) {
      this.stuckFrom = { ...self.origin };
      this.stuckWindow = 0;
      if (!moving) return;
    }
    this.stuckWindow += dt;
    if (this.stuckWindow < BOT.stuckTime || this.stuckFrom === null) return;
    const moved = Math.hypot(self.origin.x - this.stuckFrom.x, self.origin.y - this.stuckFrom.y, self.origin.z - this.stuckFrom.z);
    this.stuckFrom = { ...self.origin };
    this.stuckWindow = 0;
    if (moved >= BOT.stuckDist) {
      // A recovery strafe moves the bot back and forth on the spot: only getting clear of it is progress.
      const at = this.stuckAt;
      if (at === null || Math.hypot(self.origin.x - at.x, self.origin.y - at.y, self.origin.z - at.z) >= BOT.stuckClearDist) {
        this.stuckCount = 0;
        this.stuckAt = null;
      }
      return;
    }
    this.stuckAt ??= { ...self.origin };
    this.stuckCount++;
    this.recoverTimer = BOT.recoverTime;
    this.recoverSide = this.random() < 0.5 ? 1 : -1;
    this.wanderYaw += BOT.recoverYawDeg * this.recoverSide;
    if (this.direct) {
      // The straight line to the T is not runnable after all: path round for a while.
      this.directBan = BOT.directBanTime;
      this.repathTimer = 0;
    }
    if (this.stuckCount >= BOT.stuckRepathAfter) {
      // Same spot twice: route round the node it was heading for, then re-plan.
      const next = this.path?.[this.pathIndex + 1];
      if (next !== undefined) this.avoidNodes.set(next, BOT.avoidTime);
      this.repathTimer = 0;
    }
  }

  // -- per tick ----------------------------------------------------------------

  /** Keys and view for one movement tick. `live` resolves another player's current position and velocity. */
  steer(dt: number, self: BotSelf, live: (id: PlayerId) => BotPerception | null, world: BotWorld): BotIntent {
    this.swingTimer = Math.max(0, this.swingTimer - dt);
    this.throwHold = Math.max(0, this.throwHold - dt);
    this.throwFaceTimer = Math.max(0, this.throwFaceTimer - dt);
    this.jukeTimer = Math.max(0, this.jukeTimer - dt);
    this.aimTimer -= dt;
    if (this.aimTimer <= 0) this.rollAim();
    const maxTurn = this.skill.turnRate * dt;
    const turn = (yaw: number): number => turnToward(self.yaw, yaw, maxTurn);
    this.wobbleTimer -= dt;
    if (this.wobbleTimer <= 0) {
      this.wobbleTimer = STRAFE.wobblePeriod;
      this.wobble = this.wobble === 1 ? -1 : 1;
    }

    if (this.ladder !== null) {
      const { task, control } = ladderStep(this.ladder, { origin: self.origin, onGround: self.onGround, onLadder: self.onLadder }, dt);
      this.ladder = task;
      if (task.phase === 'done' || task.phase === 'abort') {
        this.ladder = null;
        if (task.phase === 'done') this.pathIndex = Math.max(this.pathIndex, this.ladderTo);
        else {
          // Failed climb: keep it out of the plans for a while, or A* sends the bot straight back.
          if (this.ladderIndex >= 0) this.avoidLadders.set(this.ladderIndex, BOT.avoidTime);
          this.path = null;
        }
        this.ladderIndex = -1;
      }
      return { ...IDLE, ...control };
    }
    // Gripped a ladder the plan did not ask for (a hop clipped one): push off.
    if (self.onLadder) return { ...IDLE, yaw: self.yaw, jump: true };

    if (this.throwAim !== null) {
      const t = live(this.throwAim);
      if (t !== null) {
        const want = yawToward({ x: t.origin.x - self.origin.x, z: t.origin.z - self.origin.z });
        const yaw = turn(want);
        const pitch = pitchToward(self.origin, t.origin, BOT.throwAimHeight);
        let thrown: BotIntent['throw'] = null;
        if (this.pendingThrow !== null && Math.abs(angleDiff(want, yaw)) <= BOT.throwFaceDeg) {
          // Facing the CT: release, then hold the aim until the rules step reads it.
          thrown = this.pendingThrow;
          this.pendingThrow = null;
          this.throwHold = BOT.throwHoldTime;
        } else if (this.pendingThrow !== null && this.throwFaceTimer <= 0) {
          // Took too long to turn round: keep the grenade.
          this.pendingThrow = null;
        }
        if (this.pendingThrow === null && this.throwHold <= 0) this.throwAim = null;
        return { ...IDLE, yaw, pitch, throw: thrown };
      }
      this.throwAim = null;
      this.pendingThrow = null;
    }

    if (this.jukeTimer > 0 && this.jukePoint !== null) {
      const p = this.jukePoint;
      const want = yawToward({ x: p.x - self.origin.x, z: p.z - self.origin.z });
      if (self.onGround) return { ...IDLE, yaw: turn(want), forward: true };
      return { ...IDLE, ...airStrafe(velYaw(self), flatSpeed(self), want, world.strafe, this.wobble) };
    }

    this.pressing = false;
    if (this.mode === 'face' && this.targetId !== null) {
      const t = live(this.targetId);
      if (t !== null) {
        const dist = flatDist(self.origin, t.origin);
        // Lead to close the gap; in knife reach aim at the hull itself, the rules hit-test the view.
        const aim = dist < BOT.swingAimRange ? t.origin : leadPoint(self.origin, t.origin, t.velocity, BOT.chaseSpeed, BOT.closeLead * this.skill.leadScale);
        const want = yawToward({ x: aim.x - self.origin.x, z: aim.z - self.origin.z }) + this.aimOffset;
        const yaw = turn(want);
        const pitch = pitchToward(self.origin, t.origin, BOT.swingAimHeight);
        let knife: BotIntent['knife'] = null;
        // Blindness is read here too: think only runs every few ticks, a flash lands on any one.
        const sighted = this.targetVisible && self.blind < BOT.blindThreshold;
        const onAim = Math.abs(angleDiff(want, yaw)) <= this.skill.swingConeDeg;
        if (sighted && onAim && dist <= BOT.swingRange && this.swingTimer === 0) {
          if (this.random() < this.skill.swingChance) {
            knife = 'primary';
            this.swingTimer = this.skill.swingInterval;
            this.rollAim();
          } else {
            this.swingTimer = this.skill.swingInterval * BOT.swingSkipShare;
          }
        }
        if (!self.onGround) {
          if (this.overChaseCap(self)) return { ...IDLE, yaw, pitch, knife };
          const keys = airStrafe(velYaw(self), flatSpeed(self), yaw, world.strafe, this.wobble);
          return { ...IDLE, ...keys, yaw: dist < BOT.airAimRange ? yaw : keys.yaw, pitch, knife };
        }
        this.pressing = dist > BOT.holdRange;
        return { ...IDLE, yaw, pitch, forward: this.pressing, knife };
      }
    }

    let desired: number;
    let hop = false;
    let jumpNow = false;
    if (this.mode === 'wander' || this.waypoint === null) {
      if (this.wanderTimer <= 0) {
        this.wanderTimer = BOT.wanderTurnInterval * (0.5 + this.random());
        this.wanderYaw += (this.random() - 0.5) * 180;
      }
      desired = this.wanderYaw;
    } else {
      const w = this.waypoint;
      desired = yawToward({ x: w.x - self.origin.x, z: w.z - self.origin.z });
      // A hop off a standstill skips the ground acceleration: build run speed first.
      // A chasing CT stops hopping past its skill's cap, so its pursuit stays catchable.
      hop = this.mode === 'hop' && flatSpeed(self) >= BOT.hopMinSpeed && !this.overChaseCap(self);
      jumpNow = this.mode === 'jump' && flatDist(self.origin, w) < BOT.jumpTrigger;
    }
    if (this.mode === 'idle' && this.recoverTimer <= 0) return { ...IDLE, yaw: self.yaw };

    if (this.recoverTimer > 0) {
      this.recoverTimer -= dt;
      const backOff = this.stuckCount >= BOT.stuckBackAfter;
      const yaw = turn(desired + BOT.recoverYawDeg * this.recoverSide * (this.recoverTimer / BOT.recoverTime));
      return {
        ...IDLE,
        yaw,
        forward: !backOff,
        back: backOff,
        left: this.recoverSide === 1,
        right: this.recoverSide === -1,
        jump: self.onGround,
      };
    }

    // Heading down to a lower waypoint: momentum the wrong way slides the bot off the ledge
    // somewhere else, so kill it first with the back key, as a player would.
    const below = this.waypoint !== null && this.mode !== 'wander' && self.origin.y - this.waypoint.y > BOT.dropBrakeRise;
    if (below && self.onGround && flatSpeed(self) > BOT.dropApproachSpeed && Math.abs(angleDiff(desired, velYaw(self))) > BOT.dropAlignDeg) {
      return { ...IDLE, yaw: velYaw(self), back: true };
    }

    if (self.onGround) {
      // Jump only on the ground, so the key is released in the air and every
      // landing re-presses it: hops work with autobhop off too.
      // Still turning hard toward the line: ease off forward so a slow turn does not arc the bot off a ledge.
      const yaw = turn(desired);
      const lined = Math.abs(angleDiff(desired, yaw)) <= BOT.turnRunDeg;
      return { ...IDLE, yaw, forward: lined, jump: lined && (hop || jumpNow) };
    }
    // Dropping to a lower waypoint: air-steer toward the velocity that lands on it,
    // which brakes a fall that would sail past and pulls back one drifting wide.
    const w = this.waypoint;
    if (below && w !== null) {
      const vy = self.velocity.y;
      const fallTime = Math.max((vy + Math.sqrt(vy * vy + 2 * GRAVITY * (self.origin.y - w.y))) / GRAVITY, BOT.thinkInterval);
      const err = { x: (w.x - self.origin.x) / fallTime - self.velocity.x, z: (w.z - self.origin.z) / fallTime - self.velocity.z };
      if (Math.hypot(err.x, err.z) > BOT.dropSteerMin) return { ...IDLE, yaw: yawToward(err), forward: true };
    }
    // Past the chase cap a CT glides: no strafe keys, so the air gives it no more speed.
    if (this.overChaseCap(self)) return { ...IDLE, yaw: turn(desired) };
    const keys = airStrafe(velYaw(self), flatSpeed(self), desired, world.strafe, this.wobble);
    return { ...IDLE, ...keys };
  }

  private overChaseCap(self: BotSelf): boolean {
    return self.team === 'ct' && flatSpeed(self) >= this.skill.chaseHopMaxSpeed;
  }
}

const eyeOf = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + BOT.eyeHeight, z: p.z });

/**
 * A straight run from `from` to `to` (feet) that a hull can make without
 * falling: clear of walls, and with floor under the whole line no lower than
 * `floorSlack` below its lower end. Fall damage makes a pit the line crosses
 * as bad as a wall in it.
 */
function runnable(world: BotWorld, from: Vec3, to: Vec3): boolean {
  return world.hullClear(from, to) && floorAlong(world, from, to);
}

/** Floor under the whole line from `from` to `to`, no lower than `floorSlack` below its lower end. */
function floorAlong(world: BotWorld, from: Vec3, to: Vec3): boolean {
  const steps = Math.ceil(flatDist(from, to) / BOT.floorProbeStep);
  const top = Math.max(from.y, to.y) + BOT.eyeHeight;
  const bottom = Math.min(from.y, to.y) - BOT.floorSlack;
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    const x = from.x + (to.x - from.x) * f;
    const z = from.z + (to.z - from.z) * f;
    if (world.trace({ x, y: top, z }, { x, y: bottom, z }).fraction >= 1) return false;
  }
  return true;
}

/** Count every entry down by `dt` and drop the expired ones. */
function decay(timers: Map<number, number>, dt: number): void {
  for (const [id, left] of timers) {
    if (left <= dt) timers.delete(id);
    else timers.set(id, left - dt);
  }
}

function edgeKind(nav: NavGraph, from: number | undefined, to: number | undefined): NavEdgeKind | null {
  if (from === undefined || to === undefined) return null;
  return nav.nodes[from]?.edges.find((e) => e.to === to)?.kind ?? null;
}

function pitchToward(from: Vec3, to: Vec3, height: number): number {
  const dist = Math.max(flatDist(from, to), 1);
  return Math.atan2(to.y + height - (from.y + BOT.eyeHeight), dist) / DEG;
}

const velYaw = (s: BotSelf): number => yawToward(s.velocity);
const flatSpeed = (s: BotSelf): number => Math.hypot(s.velocity.x, s.velocity.z);
