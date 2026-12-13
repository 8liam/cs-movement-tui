// One offline chasemod match, headless: rules, bots, spectator free-cam. The
// renderer gets bots and grenades as boxes from frame(); the HUD reads hud().

import { PlayerController, vec3, type Vec3 as LibVec3, type World } from '@unsurf/cs-movement';
import {
  addPlayer,
  createGamemodeState,
  isFrozen,
  playerView,
  step,
  throwPhaseOpen,
  type GamemodeEvent,
  type GamemodeState,
  type GamemodeWorld,
  type GrenadeKind,
  type KnifeAttack,
  type PlayerId,
  type PlayerInput,
  type PlayerState,
  type PlayerView,
  type StepInputs,
  type Team,
  type Vec3,
} from '../gamemode';
import { FallTracker } from '../gameplay/fallTracker';
import type { DynamicBox, Rgb } from '../render/render.types';
import { HUD_TEXT } from '../ui/ChasemodHud.config';
import { ChasemodHudFeed } from '../ui/chasemod-hud/chasemod-hud.model';
import type { ChasemodHudData } from '../ui/chasemod-hud/chasemod-hud.types';
import { BotBrain, viewForward, type BotWorld } from './bot-brain';
import { indexedTrace, type HullTrace } from './brush-index';
import {
  AVATAR_FX,
  BOT,
  BOT_SKILL,
  FREE_CAM,
  GAMEMODE_DT,
  GRENADE_FROM_VIEWMODEL,
  KNIFE_HIT,
  MATCH_SETUP,
  NAV,
  SLASH_TO_ATTACK,
  TEAM_TO_VIEWMODEL,
  type BotDifficulty,
} from './chasemod.config';
import type { BotIntent, BotPerception, KnifeTarget, NavGraph, PointTrace } from './chasemod.types';
import { applyFallDamage } from './fall-damage';
import { localDamageOf, type LocalDamage } from './local-damage';
import { findKnifeTarget } from './knife-hit';
import { MatchFx } from './match-fx';
import { BOT_BOX, TEAM_COLOR } from './match.config';
import type { BotDebug, FreeCamInput, MatchDeps, MatchFrame, NavDebug } from './match.types';
import { buildNavGraph, hullClearWith } from './nav-grid';
import { DEG } from './geom';
import { pickTSpawn, spawnSlots } from './spawns';
import { createGamemodeWorld } from './trace-adapter';

export type { BotDebug, FreeCamInput, MatchDeps, MatchFrame, NavDebug } from './match.types';

interface Bot {
  readonly id: PlayerId;
  readonly name: string;
  readonly controller: PlayerController;
  readonly brain: BotBrain;
  readonly fall: FallTracker;
  intent: BotIntent;
  thinkTimer: number;
  /** Dev hooks pin `intent` for this long, s. */
  holdTimer: number;
  pendingThrow: GrenadeKind | null;
  pendingKnife: KnifeAttack | null;
}

const IDLE_INTENT: BotIntent = { yaw: 0, pitch: 0, forward: false, back: false, left: false, right: false, jump: false, throw: null, knife: null };

interface WorldNav {
  readonly nav: NavGraph;
  readonly hull: HullTrace;
}

/** The walk grid depends only on the world's brushes and ladders: build it once per world. */
const navCache = new WeakMap<World, WorldNav>();

function worldNav(world: World, spawn: LibVec3): WorldNav {
  const cached = navCache.get(world);
  if (cached !== undefined) return cached;
  const hull = indexedTrace(world.solids);
  const made = { nav: buildNavGraph(hull, [spawn], world.ladders), hull };
  navCache.set(world, made);
  return made;
}

const LOCAL = MATCH_SETUP.localId;


const copy = (v: Vec3): Vec3 => ({ x: v.x, y: v.y, z: v.z });

function teleport(c: PlayerController, p: LibVec3): void {
  c.origin.x = c.prevPos.x = c.currPos.x = p.x;
  c.origin.y = c.prevPos.y = c.currPos.y = p.y;
  c.origin.z = c.prevPos.z = c.currPos.z = p.z;
  c.velocity.x = c.velocity.y = c.velocity.z = 0;
  c.onGround = false;
}

/** `a` moved `k` (0..1) of the way to `b`, per channel. */
function mixRgb(a: Rgb, b: Rgb, k: number): Rgb {
  const ch = (shift: number): number => {
    const x = (a >> shift) & 0xff;
    const y = (b >> shift) & 0xff;
    return Math.round(x + (y - x) * k) << shift;
  };
  return ch(16) | ch(8) | ch(0);
}

/** Hold a controller still for a tick: no movement, no interpolation drift. */
function hold(c: PlayerController): void {
  c.prevPos.x = c.currPos.x;
  c.prevPos.y = c.currPos.y;
  c.prevPos.z = c.currPos.z;
  c.prevEye = c.currEye;
  c.velocity.x = c.velocity.y = c.velocity.z = 0;
}

/**
 * One offline chasemod match: the local player plus practice bots on the
 * pure gamemode rules. Movement runs on the caller's tick; the rules run on
 * their own fixed 1/64 s clock fed from it.
 */
export class ChasemodMatch {
  private state: GamemodeState;
  private readonly gm: GamemodeWorld;
  private readonly trace: PointTrace;
  private readonly bots: Bot[] = [];
  private readonly slots: Record<Team, LibVec3[]>;
  private readonly navData: WorldNav;
  /** Mutable so the per-tick strafe numbers update without a new world object. */
  private readonly botStrafe: { airAccelerate: number; wishSpeed: number; dt: number };
  private readonly botWorld: BotWorld;
  private readonly hudFeed = new ChasemodHudFeed();
  private readonly fx = new MatchFx();
  private readonly unsubscribe: Array<() => void> = [];
  private readonly damageListeners = new Set<(hit: LocalDamage) => void>();
  private readonly freeCam = { x: 0, y: 0, z: 0 };
  private readonly localFall = new FallTracker();
  private gmAcc = 0;
  private localThrow: GrenadeKind | null = null;
  private localKnife: KnifeAttack | null = null;
  private spectatingNow = false;
  private appliedTeam: Team | null = null;

  constructor(private readonly deps: MatchDeps, team: Team, botCount: number) {
    this.gm = createGamemodeWorld(deps.world);
    this.trace = (a, b) => this.gm.trace(a, b);
    const bots = Math.min(MATCH_SETUP.maxBots, Math.max(MATCH_SETUP.minBots, Math.floor(botCount)));
    this.navData = worldNav(deps.world, deps.spawn);
    this.botStrafe = { airAccelerate: deps.settings.airAccelerate, wishSpeed: deps.settings.runSpeed, dt: GAMEMODE_DT };
    this.botWorld = { trace: this.trace, nav: this.navData.nav, strafe: this.botStrafe, hullClear: hullClearWith(this.navData.hull) };
    // Sides swap between halves, so each spawn seats everyone.
    const tSpawn = pickTSpawn(deps.world, this.navData.nav, deps.spawn, bots + 1);
    this.slots = { ct: spawnSlots(deps.world, deps.spawn, bots + 1), t: spawnSlots(deps.world, tSpawn, bots + 1) };

    // Joins alternate CT, T, CT, T (ties go to CT), so the local player's
    // join index picks the side: even for CT, odd for T.
    const localIndex = team === 'ct' ? 0 : 1;
    let s = createGamemodeState();
    for (let i = 0, made = 0; i <= bots; i++) {
      if (i === localIndex) {
        s = addPlayer(s, LOCAL);
        continue;
      }
      made++;
      const id = `${MATCH_SETUP.botIdPrefix}${String(made).padStart(2, '0')}`;
      const controller = new PlayerController(deps.world, deps.settings, deps.spawn);
      this.bots.push({
        id,
        name: `${HUD_TEXT.botName} ${made}`,
        controller,
        brain: new BotBrain(Math.random, BOT_SKILL[deps.botDifficulty]),
        fall: new FallTracker(),
        intent: IDLE_INTENT,
        thinkTimer: 0,
        holdTimer: 0,
        pendingThrow: null,
        pendingKnife: null,
      });
      s = addPlayer(s, id);
    }
    this.state = s;
    this.placeAll();

    this.unsubscribe.push(
      deps.viewmodel.onThrow((kind) => {
        if (this.localPlayer()?.team === 't') this.localThrow = GRENADE_FROM_VIEWMODEL[kind];
      }),
      deps.viewmodel.onSlash((clip) => {
        if (this.localPlayer()?.team === 'ct') this.localKnife = SLASH_TO_ATTACK[clip];
      }),
    );
  }

  /** Apply a new bot skill preset to every bot, mid-match. */
  setBotDifficulty(difficulty: BotDifficulty): void {
    for (const bot of this.bots) bot.brain.setSkill(BOT_SKILL[difficulty]);
  }

  /** Subscribe to hits on the local player. Returns an unsubscribe function. */
  onLocalDamage(listener: (hit: LocalDamage) => void): () => void {
    this.damageListeners.add(listener);
    return () => this.damageListeners.delete(listener);
  }

  get spectating(): boolean {
    return this.spectatingNow;
  }

  /** Read-only snapshot for debugging and screenshots. */
  get snapshot(): GamemodeState {
    return this.state;
  }

  view(): PlayerView {
    return playerView(this.state, LOCAL);
  }

  /** One movement tick for the local player and every bot, then any due rule steps. */
  tick(dt: number): void {
    const player = this.deps.player;
    const me = this.localPlayer();
    player.input.reset = false;
    // Frozen or dead: skip the tick outright. Zeroing input is not enough, the
    // controller re-reads held jump keys inside tick().
    if (me !== undefined && me.alive && !isFrozen(this.state, me)) this.moveWithFalls(LOCAL, player, this.localFall, dt);
    else {
      hold(player);
      this.localFall.reset();
    }

    for (const bot of this.bots) this.tickBot(bot, dt);

    this.gmAcc += dt;
    while (this.gmAcc >= GAMEMODE_DT) {
      this.gmAcc -= GAMEMODE_DT;
      this.stepRules();
    }
  }

  /**
   * Per rendered frame: bot and grenade boxes, the spectator camera and the
   * local flash. `alpha` interpolates bots between movement ticks. While
   * spectating, the free-cam flies from `look`, or from the local player's
   * controller input and yaw/pitch when it is omitted.
   */
  frame(dt: number, alpha: number, look?: FreeCamInput): MatchFrame {
    const time = this.state.time;
    const boxes: DynamicBox[] = [];
    for (const bot of this.bots) {
      const p = this.player(bot.id);
      if (p === undefined || !p.alive || !this.blinkVisible(p, time)) continue;
      this.pushBotBoxes(bot.controller, p.team, isFrozen(this.state, p), alpha, boxes);
    }

    this.hudFeed.update(dt);
    this.fx.update(dt);
    this.fx.grenadeBoxes(this.state.grenades, this.gmAcc, boxes);
    this.fx.burstBoxes(boxes);

    let camera: MatchFrame['camera'] = null;
    if (this.spectatingNow) {
      const input = look ?? this.playerLook();
      this.flyFreeCam(dt, input);
      camera = { position: { ...this.freeCam }, yaw: input.yaw, pitch: input.pitch, fov: this.deps.settings.fov };
    }
    return { boxes, camera, flash: this.view().flashIntensity };
  }

  /** The chasemod HUD's model for drawChasemodHud. Kill feed lines age in frame(). */
  hud(): ChasemodHudData {
    const alive = { t: 0, ct: 0 };
    for (const p of this.state.players) if (p.alive) alive[p.team]++;
    return this.hudFeed.data({ view: this.view(), time: this.state.time, alive, spectating: this.spectatingNow });
  }

  dispose(): void {
    for (const off of this.unsubscribe) off();
    this.unsubscribe.length = 0;
    this.damageListeners.clear();
    this.fx.clear();
    this.hudFeed.clear();
  }

  /** Dev only: run the rules forward with current poses (real steps, no state edits). */
  fastForward(seconds: number): void {
    const steps = Math.round(seconds / GAMEMODE_DT);
    for (let i = 0; i < steps; i++) this.stepRules();
  }

  /**
   * Dev only: a live T bot with that grenade faces `targetId` and throws on the
   * next rule step. With `standOff`, the bot is first moved that far in front of
   * the target's view (if the spot is free) so the throw has a clear line.
   * `pitch` aims the throw (degrees, negative is down).
   */
  forceBotThrow(kind: GrenadeKind, targetId: PlayerId = LOCAL, standOff: number | null = null, pitch = 0): boolean {
    const target = this.player(targetId);
    const bot = this.bots.find((b) => {
      const p = this.player(b.id);
      return p !== undefined && p.team === 't' && p.alive && p.inventory[kind] > 0;
    });
    const tc = this.controllerOf(targetId);
    if (bot === undefined || target === undefined || tc === null) return false;
    const c = bot.controller;
    if (standOff !== null) {
      const f = viewForward(tc.yaw, 0);
      const spot = { x: tc.origin.x + f.x * standOff, y: tc.origin.y, z: tc.origin.z + f.z * standOff };
      if (this.deps.world.isPositionFree(spot, c.mins, c.maxs)) teleport(c, spot);
      this.resetFalls();
    }
    const dx = tc.origin.x - c.origin.x;
    const dz = tc.origin.z - c.origin.z;
    c.yaw = Math.atan2(-dx, -dz) / DEG;
    c.pitch = pitch;
    bot.intent = { ...IDLE_INTENT, yaw: c.yaw, pitch };
    bot.holdTimer = BOT.thinkInterval * 4;
    bot.pendingThrow = kind;
    return true;
  }

  /**
   * Dev only: put a T (the local player when on T, else a T bot) on the ledge
   * at the top of ladder `index` and every CT bot at its foot, so a climb can
   * be watched. Returns false when that ladder has no usable ends.
   */
  stageLadder(index: number): boolean {
    const ends = this.navData.nav.ladderEnds[index];
    if (ends === null || ends === undefined) return false;
    const ts = this.state.players.filter((p) => p.team === 't' && p.alive);
    const t = ts.find((p) => p.id === LOCAL) ?? ts[0];
    const tc = t === undefined ? null : this.controllerOf(t.id);
    if (tc !== null) teleport(tc, vec3(ends.top.x, ends.top.y + NAV.startLift, ends.top.z));
    for (const bot of this.bots) {
      if (this.player(bot.id)?.team !== 'ct') continue;
      teleport(bot.controller, vec3(ends.foot.x, ends.foot.y + NAV.startLift, ends.foot.z));
      bot.brain.reset();
    }
    this.resetFalls();
    return true;
  }

  /** Dev only: what each bot is doing, for screenshots and debugging. */
  botDebug(): BotDebug[] {
    return this.bots.flatMap((bot) => {
      const p = this.player(bot.id);
      const c = bot.controller;
      if (p === undefined) return [];
      return [{
        id: bot.id,
        team: p.team,
        origin: copy(c.origin),
        speed: Math.hypot(c.velocity.x, c.velocity.z),
        onGround: c.onGround,
        onLadder: c.onLadder !== null,
        ladderPhase: bot.brain.ladderPhase,
      }];
    });
  }

  /** Dev only: the T spawn and ladder ends the bots use. */
  navDebug(): NavDebug {
    return { tSpawn: this.slots.t[0] ?? null, nodes: this.navData.nav.nodes.length, ladders: this.navData.nav.ladderEnds.filter((e) => e !== null).length };
  }

  // -- internals ---------------------------------------------------------------

  private player(id: PlayerId): PlayerState | undefined {
    return this.state.players.find((p) => p.id === id);
  }

  private localPlayer(): PlayerState | undefined {
    return this.player(LOCAL);
  }

  private blinkVisible(p: PlayerState, time: number): boolean {
    if (p.knifeImmuneUntil <= time) return true;
    const phase = (time * AVATAR_FX.immunityBlinkHz) % 1;
    return phase >= AVATAR_FX.immunityHiddenShare;
  }

  private tickBot(bot: Bot, dt: number): void {
    const c = bot.controller;
    const p = this.player(bot.id);
    if (p === undefined || !p.alive || isFrozen(this.state, p)) {
      hold(c);
      bot.fall.reset();
      return;
    }
    if (bot.holdTimer > 0) {
      bot.holdTimer -= dt;
    } else {
      const self = {
        team: p.team,
        origin: c.origin,
        velocity: c.velocity,
        yaw: c.yaw,
        onGround: c.onGround,
        onLadder: c.onLadder !== null,
        blind: this.flashOf(bot.id),
        inventory: p.inventory,
        hp: p.hp,
        canThrow: throwPhaseOpen(this.state.phase),
      };
      const world = this.botWorldFor(dt);
      bot.thinkTimer -= dt;
      if (bot.thinkTimer <= 0) {
        bot.thinkTimer = BOT.thinkInterval;
        bot.brain.think(BOT.thinkInterval, self, this.perception(bot.id), world);
      }
      bot.intent = bot.brain.steer(dt, self, (id) => this.perceive(id), world);
      if (bot.intent.throw !== null) bot.pendingThrow = bot.intent.throw;
      if (bot.intent.knife !== null) bot.pendingKnife = bot.intent.knife;
    }
    const i = bot.intent;
    c.yaw = i.yaw;
    c.pitch = i.pitch;
    c.input.forward = i.forward;
    c.input.back = i.back;
    c.input.left = i.left;
    c.input.right = i.right;
    c.input.jump = i.jump;
    c.input.duck = false;
    c.input.walk = false;
    this.moveWithFalls(bot.id, c, bot.fall, dt);
  }

  /** Tick one controller and hand any landing's fall damage to the rules state, same formula as free roam. */
  private moveWithFalls(id: PlayerId, c: PlayerController, fall: FallTracker, dt: number): void {
    fall.before(c);
    c.tick(dt);
    const damage = fall.after(c, this.deps.fallDamage.inWater(c.origin));
    if (damage <= 0 || !this.deps.fallDamage.enabled()) return;
    const hurt = applyFallDamage(this.state, id, damage);
    this.state = hurt.state;
    for (const e of hurt.events) this.onEvent(e);
  }

  /** The shared bot world with this tick's strafe numbers; built once, so a tick allocates nothing. */
  private botWorldFor(dt: number): BotWorld {
    const settings = this.deps.settings;
    const strafe = this.botStrafe;
    strafe.airAccelerate = settings.airAccelerate;
    strafe.wishSpeed = settings.runSpeed;
    strafe.dt = dt;
    return this.botWorld;
  }

  private flashOf(id: PlayerId): number {
    return playerView(this.state, id).flashIntensity;
  }

  private perception(selfId: PlayerId): BotPerception[] {
    const out: BotPerception[] = [];
    for (const p of this.state.players) {
      if (p.id === selfId) continue;
      const seen = this.perceive(p.id);
      if (seen !== null) out.push(seen);
    }
    return out;
  }

  private perceive(id: PlayerId): BotPerception | null {
    const p = this.player(id);
    if (p === undefined) return null;
    const c = this.controllerOf(id);
    return {
      id,
      team: p.team,
      alive: p.alive,
      origin: c === null ? p.origin : copy(c.origin),
      velocity: c === null ? { x: 0, y: 0, z: 0 } : copy(c.velocity),
    };
  }

  private controllerOf(id: PlayerId): PlayerController | null {
    if (id === LOCAL) return this.deps.player;
    return this.bots.find((b) => b.id === id)?.controller ?? null;
  }

  private pose(c: PlayerController): PlayerInput {
    const origin = copy(c.origin);
    return {
      origin,
      eye: { x: origin.x, y: origin.y + c.eyeHeight, z: origin.z },
      forward: viewForward(c.yaw, c.pitch),
      velocity: copy(c.velocity),
    };
  }

  private knifeTargets(attackerId: PlayerId): KnifeTarget[] {
    const out: KnifeTarget[] = [];
    for (const p of this.state.players) {
      if (p.id === attackerId || !p.alive || p.team !== 't') continue;
      const c = this.controllerOf(p.id);
      if (c === null) continue;
      out.push({ id: p.id, origin: copy(c.origin), height: c.ducked ? KNIFE_HIT.duckHeight : KNIFE_HIT.standHeight });
    }
    return out;
  }

  /** `viewmodelPaced`: only the local player, whose swings come from the viewmodel's clip gate. */
  private withActions(id: PlayerId, c: PlayerController, knife: KnifeAttack | null, thrown: GrenadeKind | null, viewmodelPaced = false): PlayerInput {
    const pose = this.pose(c);
    const hit = knife === null ? null : findKnifeTarget(pose.eye, pose.forward, this.knifeTargets(id), this.trace);
    return {
      ...pose,
      ...(thrown !== null ? { throw: thrown } : {}),
      ...(knife !== null ? { knife: { attack: knife, targetId: hit?.id ?? null, ...(viewmodelPaced ? { viewmodelPaced } : {}) } } : {}),
    };
  }

  private stepRules(): void {
    const inputs: Record<PlayerId, PlayerInput> = {};
    const me = this.localPlayer();
    if (me !== undefined && me.alive) {
      inputs[LOCAL] = this.withActions(LOCAL, this.deps.player, this.localKnife, this.localThrow, true);
    }
    this.localKnife = null;
    this.localThrow = null;
    for (const bot of this.bots) {
      const p = this.player(bot.id);
      if (p !== undefined && p.alive) inputs[bot.id] = this.withActions(bot.id, bot.controller, bot.pendingKnife, bot.pendingThrow);
      bot.pendingKnife = null;
      bot.pendingThrow = null;
    }
    const result = step(this.state, GAMEMODE_DT, inputs as StepInputs, this.gm);
    this.state = result.state;
    for (const e of result.events) this.onEvent(e);
    this.syncLocalLoadout();
  }

  private onEvent(e: GamemodeEvent): void {
    switch (e.type) {
      case 'roundStarted':
        this.respawnAll();
        this.hudFeed.hideResult();
        return;
      case 'roundEnded': {
        const phase = this.state.phase;
        this.hudFeed.showResult(e.result, phase.kind === 'roundEnd' && phase.pendingSwap !== null);
        return;
      }
      case 'playerKilled': {
        const victim = this.player(e.playerId);
        const attacker = e.attackerId === null ? undefined : this.player(e.attackerId);
        this.hudFeed.killFeed({
          victim: this.nameOf(e.playerId),
          victimTeam: victim?.team ?? 't',
          attacker: e.attackerId === null ? null : this.nameOf(e.attackerId),
          attackerTeam: attacker?.team ?? null,
        });
        if (e.playerId === LOCAL) this.startSpectating();
        return;
      }
      case 'playerDamaged': {
        if (e.playerId !== LOCAL) return;
        const hit = localDamageOf(e, (id) => {
          const c = this.controllerOf(id);
          return c === null ? null : { x: c.origin.x, z: c.origin.z };
        });
        for (const listener of this.damageListeners) listener(hit);
        return;
      }
      case 'grenadeDetonated':
        this.fx.detonate(e.kind, e.pos);
        return;
      default:
        return;
    }
  }

  private nameOf(id: PlayerId): string {
    if (id === LOCAL) return HUD_TEXT.you;
    return this.bots.find((b) => b.id === id)?.name ?? id;
  }

  /** Everyone onto their side's spawn: CTs around the map spawn, Ts in their own area. */
  private placeAll(): void {
    const used = { t: 0, ct: 0 };
    for (const p of this.state.players) {
      const c = this.controllerOf(p.id);
      const slot = this.slots[p.team][used[p.team]++] ?? this.deps.spawn;
      if (c !== null) teleport(c, slot);
    }
    this.resetFalls();
  }

  /** Round start: everyone back on a spawn slot. */
  private respawnAll(): void {
    this.placeAll();
    for (const bot of this.bots) {
      bot.brain.reset();
      bot.intent = IDLE_INTENT;
      bot.holdTimer = 0;
      bot.pendingKnife = null;
      bot.pendingThrow = null;
    }
    this.localKnife = null;
    this.localThrow = null;
    this.spectatingNow = false;
    this.fx.clear();
    this.appliedTeam = null;
  }

  /** A teleport is not a fall. */
  private resetFalls(): void {
    this.localFall.reset();
    for (const bot of this.bots) bot.fall.reset();
  }

  private startSpectating(): void {
    const c = this.deps.player;
    this.freeCam.x = c.origin.x;
    this.freeCam.y = c.origin.y + c.eyeHeight;
    this.freeCam.z = c.origin.z;
    this.spectatingNow = true;
  }

  /** Free-cam controls from the local player's controller, as the web game reads them. */
  private playerLook(): FreeCamInput {
    const c = this.deps.player;
    const i = c.input;
    return { forward: i.forward, back: i.back, left: i.left, right: i.right, down: i.duck, slow: i.walk, yaw: c.yaw, pitch: c.pitch };
  }

  private flyFreeCam(dt: number, i: FreeCamInput): void {
    const f = viewForward(i.yaw, i.pitch);
    const rx = Math.cos(i.yaw * DEG);
    const rz = -Math.sin(i.yaw * DEG);
    const fwd = (i.forward ? 1 : 0) - (i.back ? 1 : 0);
    const side = (i.right ? 1 : 0) - (i.left ? 1 : 0);
    const up = i.down ? -1 : 0;
    const speed = FREE_CAM.speed * (i.slow ? FREE_CAM.walkScale : 1) * dt;
    this.freeCam.x += (f.x * fwd + rx * side) * speed;
    this.freeCam.y += (f.y * fwd + up) * speed;
    this.freeCam.z += (f.z * fwd + rz * side) * speed;
  }

  /** A bot as a team-coloured hull box (standing or ducked) with a head box on top; ice-tinted while frozen. */
  private pushBotBoxes(c: PlayerController, team: Team, iced: boolean, alpha: number, out: DynamicBox[]): void {
    const x = c.prevPos.x + (c.currPos.x - c.prevPos.x) * alpha;
    const y = c.prevPos.y + (c.currPos.y - c.prevPos.y) * alpha;
    const z = c.prevPos.z + (c.currPos.z - c.prevPos.z) * alpha;
    const mins = c.mins;
    const maxs = c.maxs;
    const body = iced ? mixRgb(TEAM_COLOR[team], AVATAR_FX.iceColor, AVATAR_FX.iceColorMix) : TEAM_COLOR[team];
    const head = mixRgb(body, BOT_BOX.headTowards, BOT_BOX.headLighten);
    const h = BOT_BOX.headSize;
    const top = y + maxs.y;
    out.push(
      { min: { x: x + mins.x, y: y + mins.y, z: z + mins.z }, max: { x: x + maxs.x, y: top - h, z: z + maxs.z }, color: body },
      { min: { x: x - h / 2, y: top - h, z: z - h / 2 }, max: { x: x + h / 2, y: top, z: z + h / 2 }, color: head },
    );
  }

  /** The rules own team and inventory; the viewmodel follows. */
  private syncLocalLoadout(): void {
    const me = this.localPlayer();
    if (me === undefined) return;
    const vm = this.deps.viewmodel;
    if (this.appliedTeam !== me.team) {
      this.appliedTeam = me.team;
      vm.setTeam(TEAM_TO_VIEWMODEL[me.team]);
    }
    // Frozen or dead CTs keep the knife out but cannot swing it, so no slash plays for a hit the rules reject.
    const knifeAttacks = me.team === 'ct' && me.alive && !isFrozen(this.state, me);
    const g = vm.loadout.grenades;
    if (vm.loadout.knifeAttacks !== knifeAttacks || g.flashbang !== me.inventory.flash || g.decoy !== me.inventory.decoy) {
      vm.setLoadout({ knifeAttacks, grenades: { flashbang: me.inventory.flash, decoy: me.inventory.decoy } });
    }
  }
}
