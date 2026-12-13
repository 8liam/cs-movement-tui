// One loaded map in play: world, player, match or free roam, the fixed-tick
// loop and the frame it draws. Mirrors the web main.ts frame() step for step.

import { MAX_FRAME_TIME, PlayerController, World, type Vec3 } from '@unsurf/cs-movement';
import type { Frame, Rect } from 'tui';
import type { MatchSetup } from '../chasemod/chasemod.types';
import { damageSourceOf } from '../chasemod/local-damage';
import { FallTracker } from '../gameplay/fallTracker';
import { drawCrosshair } from '../hud/crosshair/crosshair.component';
import { drawDamageArcs } from '../hud/damage/damage.component';
import { DamageIndicator } from '../hud/damage/damage.model';
import { drawDebugInfo } from '../hud/debug-info/debug-info.component';
import { drawFps } from '../hud/fps/fps.component';
import { FpsMeter } from '../hud/fps/fps.model';
import { drawHealth } from '../hud/health/health.component';
import { drawInventory } from '../hud/inventory/inventory.component';
import { applyScreenFx } from '../hud/screen-fx/screen-fx.component';
import { drawSpeedometer } from '../hud/speedometer/speedometer.component';
import { PerfectHopFlash } from '../hud/speedometer/speedometer.model';
import type { MoveInput } from '../input/input.types';
import type { MapData } from '../map/map.types';
import type { DynamicBox, Framebuffer, PreparedWorld, SceneRenderer, ViewCamera } from '../render/render.types';
import { HUD_TIMING } from '../ui/ChasemodHud.config';
import type { DamageEvent } from '../ui/DamageHud.types';
import { DEFAULT_LOADOUT, DEFAULT_TEAM } from '../viewmodel/Viewmodel.config';
import type { ViewmodelPort } from '../viewmodel/viewmodel-port.types';
import { CELL_PIXELS, FOG, HP_MAX, JUMP_LAUNCH_MIN_VY, WATER_MARGIN } from './app.config';
import type { GameDeps, GameSettings, MatchPort } from './app.types';

/** Input for one frame: held movement, and +jump asked once per simulated tick. */
export interface FrameInput {
  readonly move: MoveInput;
  readonly jump: () => boolean;
}

/** Decoy frost: `base` when about to thaw, full at `fullAt` seconds left (web ChasemodHud). */
function frostAmount(frozenUntil: number | null, time: number): number {
  if (frozenUntil === null || frozenUntil <= time) return 0;
  const { base, fullAt } = HUD_TIMING.frost;
  return base + (1 - base) * Math.min(1, (frozenUntil - time) / fullAt);
}

const NO_MOVE: MoveInput = { forward: false, back: false, left: false, right: false, duck: false, walk: false };

function emptyFramebuffer(width: number, height: number): Framebuffer {
  return { width, height, color: new Uint32Array(width * height), depth: new Float32Array(width * height) };
}

/** Nearest-neighbour copy of `src` over all of `dst`. */
function upscale(src: Framebuffer, dst: Framebuffer): void {
  for (let y = 0; y < dst.height; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / dst.height));
    for (let x = 0; x < dst.width; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / dst.width));
      dst.color[y * dst.width + x] = src.color[sy * src.width + sx] ?? 0;
    }
  }
}

export class GameSession {
  readonly world = new World();
  readonly player: PlayerController;
  readonly viewmodel: ViewmodelPort;
  readonly damage = new DamageIndicator();
  match: MatchPort | null = null;
  /** The mode this session last set up. */
  setup: MatchSetup = { mode: 'sandbox' };
  /** Free-roam health; a match keeps its own. */
  health: number = HP_MAX;
  dead = false;
  /** Speed at the last takeoff, null while grounded (movementhud's takeoff speed). */
  takeoffSpeed: number | null = null;

  private readonly renderer: SceneRenderer;
  private readonly prepared: PreparedWorld;
  private readonly fall = new FallTracker();
  private readonly perfect = new PerfectHopFlash(JUMP_LAUNCH_MIN_VY);
  private readonly fps = new FpsMeter();
  private unsubscribeDamage: (() => void) | null = null;
  private accumulator = 0;
  private alpha = 0;
  private hitAge = Number.POSITIVE_INFINITY;
  private renderSize = { width: 0, height: 0 };
  private screen: Framebuffer = emptyFramebuffer(0, 0);

  constructor(
    private readonly deps: GameDeps,
    readonly map: MapData,
    private readonly settings: GameSettings,
    setup: MatchSetup,
  ) {
    this.world.solids = map.brushes.map((p) => p.brush);
    this.world.ladders = [...map.ladders];
    this.player = new PlayerController(this.world, settings.movement, map.spawn);
    this.viewmodel = deps.createViewmodel();
    this.renderer = deps.createRenderer();
    this.prepared =
      (map.mesh !== undefined ? this.renderer.prepareTexturedWorld?.(map.mesh) : undefined) ??
      this.renderer.prepareWorld(map.brushes);
    this.applySetup(setup);
  }

  /** Free roam or a match. Rebuilds the match in place, as the web applySetup did. */
  applySetup(setup: MatchSetup): void {
    this.setup = setup;
    this.unsubscribeDamage?.();
    this.unsubscribeDamage = null;
    this.match?.dispose();
    this.match = null;
    this.damage.clear();
    this.player.respawn();
    // A death or fall from the previous mode must not carry into the next one.
    this.health = HP_MAX;
    this.dead = false;
    this.fall.reset();
    this.accumulator = 0;
    if (setup.mode === 'match') {
      const health = this.settings.health;
      this.match = this.deps.createMatch(
        {
          world: this.world,
          settings: this.settings.movement,
          spawn: this.map.spawn,
          player: this.player,
          viewmodel: this.viewmodel,
          fallDamage: { enabled: () => health.fallDamageEnabled, inWater: (p) => this.inWater(p) },
          botDifficulty: this.settings.bots.difficulty,
        },
        setup.team,
        setup.bots,
      );
      this.unsubscribeDamage = this.match.onLocalDamage((hit) =>
        this.showDamage({ damage: hit.damage, source: damageSourceOf(hit) }),
      );
    } else {
      // Back to free roam: the sandbox's own knife and nades.
      this.viewmodel.setTeam(DEFAULT_TEAM);
      this.viewmodel.setLoadout({ knifeAttacks: DEFAULT_LOADOUT.knifeAttacks, grenades: { ...DEFAULT_LOADOUT.grenades } });
    }
  }

  /** R in free roam: back to spawn with full health. In a match the rules decide. */
  respawn(): void {
    if (this.match !== null) return;
    this.player.input.reset = true;
    this.health = HP_MAX;
    this.dead = false;
    this.damage.clear();
  }

  /** Bot difficulty changed in the menu. */
  applyBotDifficulty(): void {
    this.match?.setBotDifficulty(this.settings.bots.difficulty);
  }

  /** Runs the fixed-tick simulation for one frame of `dt` seconds. */
  update(dtSeconds: number, input: FrameInput): void {
    const dt = Math.min(dtSeconds, MAX_FRAME_TIME);
    const step = 1 / this.settings.movement.tickRate;
    const player = this.player;
    this.accumulator += dt;

    while (this.match !== null && this.accumulator >= step) {
      this.writeInput(input.move, input.jump());
      const wasGrounded = player.onGround;
      this.match.tick(step);
      this.trackTakeoff(wasGrounded);
      this.accumulator -= step;
    }
    while (this.accumulator >= step) {
      // Dead: freeze movement only. Look stays live, and tick() keeps running so the body settles.
      // Jump is always consumed, so presses mashed while dead do not fire after a respawn.
      const jump = input.jump();
      this.writeInput(this.dead ? NO_MOVE : input.move, !this.dead && jump);
      const wasGrounded = player.onGround;
      this.fall.before(player);
      player.tick(step);
      this.trackTakeoff(wasGrounded);
      // A ladder or surf ramp touched mid-fall forgives the fall up to that touch: see FallTracker.after.
      const damage = this.fall.after(player, this.inWater(player.origin));
      if (this.settings.health.fallDamageEnabled && !this.dead && damage > 0) {
        this.health = Math.max(0, this.health - damage);
        if (this.health === 0) this.dead = true;
        this.showDamage({ damage, source: { kind: 'fall' } });
      }
      this.accumulator -= step;
    }
    this.alpha = this.accumulator / step;
  }

  /** Scene, viewmodel, crosshair and screen effects, then the HUD text over them. */
  draw(frame: Frame, rect: Rect, dtSeconds: number): void {
    const dt = Math.min(dtSeconds, MAX_FRAME_TIME);
    const p = this.player;
    const a = this.alpha;
    const px = p.prevPos.x + (p.currPos.x - p.prevPos.x) * a;
    const py = p.prevPos.y + (p.currPos.y - p.prevPos.y) * a;
    const pz = p.prevPos.z + (p.currPos.z - p.prevPos.z) * a;
    const eye = p.prevEye + (p.currEye - p.prevEye) * a;

    const matchFrame = this.match?.frame(dt, a) ?? null;
    const spectating = this.match?.spectating ?? false;
    // View angles come straight from the latest input, not interpolated, so aim stays responsive.
    const camera: ViewCamera = matchFrame?.camera ?? {
      position: { x: px, y: py + eye - p.landPunch, z: pz },
      yaw: p.yaw,
      pitch: p.pitch,
      fov: this.settings.movement.fov,
    };

    const matchView = this.match?.view() ?? null;
    this.hitAge += dt;
    this.damage.update(dt, { yaw: p.yaw, position: { x: px, z: pz } });

    const showViewmodel = !spectating && this.settings.viewmodel.enabled;
    // In a match the item state machine keeps running while hidden, or a cocked throw never releases.
    if (showViewmodel || this.match !== null) {
      this.viewmodel.update(dt, { velocity: p.velocity, onGround: p.onGround, duckFrac: p.duckFrac, walking: p.input.walk, yaw: p.yaw, pitch: p.pitch });
    }

    const fb = this.renderScene(rect, camera, matchFrame?.boxes ?? [], showViewmodel);
    drawCrosshair(fb, { visible: true, settings: this.settings.movement.crosshair });
    const hud = this.match?.hud() ?? null;
    applyScreenFx(fb, {
      flash: matchFrame?.flash ?? 0,
      vignette: this.damage.vignette(),
      blackout: hud?.view.blackout ?? false,
      frost: hud === null ? 0 : frostAmount(hud.view.frozenUntil, hud.time),
    });
    this.deps.blit(frame, rect, fb);

    const s = this.settings.movement;
    const now = frame.time;
    const perfect = this.perfect.update(p, now);
    const fpsText = this.fps.update(frame.delta, now);
    drawSpeedometer(frame, rect, { visible: s.showSpeed, speed: p.horizontalSpeed, takeoff: this.takeoffSpeed, perfect });
    drawDamageArcs(frame, rect, { arcs: this.damage.arcs() });
    if (matchView !== null) {
      drawHealth(frame, rect, { visible: !spectating && matchView.alive, hp: matchView.hp, dead: false, hitAge: this.hitAge });
    } else {
      drawHealth(frame, rect, { visible: this.settings.health.fallDamageEnabled, hp: this.health, dead: this.dead, hitAge: this.hitAge });
    }
    drawInventory(frame, rect, { visible: !spectating && (matchView?.alive ?? !this.dead), item: this.viewmodel.item, loadout: this.viewmodel.loadout });
    drawDebugInfo(frame, rect, {
      visible: s.showDebug,
      origin: p.origin,
      velocity: p.velocity,
      onGround: p.onGround,
      surfing: p.surfing,
      onLadder: p.onLadder !== null,
      ducked: p.ducked,
    });
    if (hud !== null) this.deps.drawMatchHud(frame, rect, hud);
    drawFps(frame, rect, { visible: s.showFps, text: fpsText });
  }

  dispose(): void {
    this.unsubscribeDamage?.();
    this.unsubscribeDamage = null;
    this.match?.dispose();
    this.match = null;
  }

  private writeInput(move: MoveInput, jump: boolean): void {
    const input = this.player.input;
    input.forward = move.forward;
    input.back = move.back;
    input.left = move.left;
    input.right = move.right;
    input.duck = move.duck;
    input.walk = move.walk;
    input.jump = jump;
  }

  /** Post-tick, so it reflects whatever bhopSpeedClamp did this tick: the real takeoff speed. */
  private trackTakeoff(wasGrounded: boolean): void {
    if (wasGrounded && !this.player.onGround) this.takeoffSpeed = this.player.horizontalSpeed;
    else if (this.player.onGround) this.takeoffSpeed = null;
  }

  private showDamage(event: DamageEvent): void {
    this.damage.hit(event);
    this.hitAge = 0;
  }

  private inWater(pos: { readonly x: number; readonly y: number; readonly z: number }): boolean {
    const m = WATER_MARGIN;
    return this.map.water.some(
      (w: { readonly min: Vec3; readonly max: Vec3 }) =>
        pos.x >= w.min.x - m && pos.x <= w.max.x + m &&
        pos.y >= w.min.y - m && pos.y <= w.max.y + m &&
        pos.z >= w.min.z - m && pos.z <= w.max.z + m,
    );
  }

  /** Renders at the render scale, draws the viewmodel, and returns a full-size framebuffer. */
  private renderScene(rect: Rect, camera: ViewCamera, boxes: readonly DynamicBox[], showViewmodel: boolean): Framebuffer {
    const fullW = Math.max(1, rect.columns * CELL_PIXELS.x);
    const fullH = Math.max(1, rect.rows * CELL_PIXELS.y);
    const scale = this.settings.terminal.renderScale;
    const width = Math.max(1, Math.round(fullW * scale));
    const height = Math.max(1, Math.round(fullH * scale));
    if (width !== this.renderSize.width || height !== this.renderSize.height) {
      this.renderer.resize(width, height);
      this.renderSize = { width, height };
    }
    const fb = this.renderer.render(camera, {
      world: this.prepared,
      boxes,
      sky: this.map.sky,
      fog: { color: this.map.sky, near: FOG.near, far: FOG.far },
    });
    if (showViewmodel) this.viewmodel.draw(fb);
    if (fb.width === fullW && fb.height === fullH) return fb;
    if (this.screen.width !== fullW || this.screen.height !== fullH) this.screen = emptyFramebuffer(fullW, fullH);
    upscale(fb, this.screen);
    return this.screen;
  }
}
