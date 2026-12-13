// The terminal viewmodel: the web game's ItemController (unchanged, so knife
// cadence and throw release match it exactly) and procedural motion layer,
// drawn as vector pixel art over the finished framebuffer.
//
// Update order follows the web Viewmodel.update: the item state machine
// steps and reports events, the clip it requests is sampled (here into a 2D
// pose with crossfades), the deploy amount is read, then the motion layer
// steps. draw() places the rig at the grip, applies motion and deploy as 2D
// offset, rotation and scale, swings the forearm about the elbow and turns
// the item about its pivot by the clip's spin.

import { ItemController, isGrenade } from './ItemController';
import { DEFAULT_TEAM, DEPLOY, VIEWMODEL_FOV } from './Viewmodel.config';
import { LIBRARY } from './ViewmodelData';
import { ViewmodelMotion } from './viewmodel-motion';
import { DEG2RAD as DEG, MOTION_CLOCK } from './viewmodel-motion.config';
import { ClipPose2DPlayer } from './viewmodel-pose-2d';
import { buildSprites, pinAnchor, type SpriteSet } from './viewmodel-sprites';
import { PIN_ON_LEFT_HAND } from './viewmodel-sprites.config';
import { clearLayer, compose, composite, createLayer, fillShape, rotate, rotateAbout, scale, translate } from './pixel-raster';
import { FIRST_LAYER_ID, LAYOUT, LEFT_VISIBLE, MOTION_GAINS, PROJECTION } from './terminal-viewmodel.config';
import type { Framebuffer } from '../render/render.types';
import type { MotionInput, MotionPlayerState } from './viewmodel-motion.types';
import type { SlashListener, ThrowListener, ViewmodelPort } from './viewmodel-port.types';
import type { ItemEvent, ItemInput, ItemKind, Loadout, LoadoutPatch, Team } from './Viewmodel.types';
import type { Affine, PixelLayer, SpritePart, TerminalViewmodelOptions } from './terminal-viewmodel.types';


class TerminalViewmodel implements ViewmodelPort {
  private readonly controller: ItemController;
  private readonly clips: ClipPose2DPlayer;
  private readonly motion = new ViewmodelMotion();
  private readonly throwListeners = new Set<ThrowListener>();
  private readonly slashListeners = new Set<SlashListener>();
  private readonly now: () => number;
  private readonly sprites = new Map<Team, SpriteSet>();
  private team: Team = DEFAULT_TEAM;
  private layer: PixelLayer | null = null;
  private deploy = 0;
  private lastUpdateMs: number | null = null;
  private nextId = FIRST_LAYER_ID;

  constructor(opts: TerminalViewmodelOptions) {
    const library = opts.library ?? LIBRARY;
    this.controller = new ItemController({ library, rng: opts.rng });
    this.clips = new ClipPose2DPlayer(library);
    this.now = opts.now ?? (() => performance.now());
    this.deploy = this.controller.deploy();
  }

  get item(): ItemKind {
    return this.controller.item;
  }

  get loadout(): Readonly<Loadout> {
    return this.controller.loadout;
  }

  setLoadout(patch: LoadoutPatch): void {
    this.emit(this.controller.setLoadout(patch));
  }

  onThrow(listener: ThrowListener): () => void {
    this.throwListeners.add(listener);
    return () => this.throwListeners.delete(listener);
  }

  onSlash(listener: SlashListener): () => void {
    this.slashListeners.add(listener);
    return () => this.slashListeners.delete(listener);
  }

  select(item: ItemKind): void {
    this.dispatch({ type: 'select', item });
  }

  cycle(dir: 1 | -1): void {
    this.dispatch({ type: 'cycle', dir });
  }

  setTeam(team: Team): void {
    this.team = team;
  }

  dispatch(input: ItemInput): void {
    this.emit(this.controller.handle(input));
  }

  private emit(events: readonly ItemEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'throw') for (const l of this.throwListeners) l(ev.kind);
      else if (ev.type === 'slash') for (const l of this.slashListeners) l(ev.action);
    }
  }

  update(dt: number, player: MotionPlayerState): void {
    this.emit(this.controller.update(dt));
    this.clips.update(dt, this.controller.request());
    this.deploy = this.controller.deploy();
    const input = {
      velocity: player.velocity,
      onGround: player.onGround,
      duckFrac: player.duckFrac,
      walking: player.walking,
      yaw: player.yaw,
      pitch: player.pitch,
      inspecting: this.controller.state.kind === 'inspecting',
    } satisfies MotionInput;
    const now = this.now();
    if (this.lastUpdateMs !== null && now - this.lastUpdateMs > MOTION_CLOCK.resetAfterGap * MOTION_CLOCK.msPerSecond) this.motion.reset(input);
    this.lastUpdateMs = now;
    this.motion.update(dt, input);
  }

  private spritesFor(team: Team): SpriteSet {
    const cached = this.sprites.get(team);
    if (cached) return cached;
    const built = buildSprites(team);
    this.sprites.set(team, built);
    return built;
  }

  private layerFor(fb: Framebuffer): PixelLayer {
    if (!this.layer || this.layer.width !== fb.width || this.layer.height !== fb.height) this.layer = createLayer(fb.width, fb.height);
    clearLayer(this.layer);
    return this.layer;
  }

  private paint(layer: PixelLayer, parts: readonly SpritePart[], m: Affine): void {
    for (const p of parts) fillShape(layer, p.contours, m, p.color, this.nextId++, p.shade);
  }

  draw(fb: Framebuffer): void {
    const { width: w, height: h } = fb;
    if (w <= 0 || h <= 0) return;
    const layer = this.layerFor(fb);
    this.nextId = FIRST_LAYER_ID;
    const sprites = this.spritesFor(this.team);
    const item = this.controller.item;
    const sprite = sprites.items[item];
    const p = this.clips.pose;
    const { pos, rot } = this.motion.pose;

    const unit = Math.min(h * LAYOUT.unitOfHeight, w * LAYOUT.unitOfWidth);
    const pxPerM = h / (2 * PROJECTION.rigDepth * Math.tan((VIEWMODEL_FOV / 2) * DEG));
    const depth = PROJECTION.rigDepth;
    const gripX = w * LAYOUT.grip.x;
    const gripY = h * LAYOUT.grip.y;
    const gx = gripX + (w / 2 - gripX) * p.toCentre + (p.x + pos[0] - rot[1] * depth * MOTION_GAINS.yawToX) * pxPerM;
    const gy = gripY + (h / 2 - gripY) * p.toCentre + (p.y - pos[1] - rot[0] * depth * MOTION_GAINS.pitchToY + this.deploy * DEPLOY.drop) * pxPerM;
    const size = unit * p.scale * (1 + pos[2] * MOTION_GAINS.depthScale);
    // Motion roll and the deploy roll are counter-clockwise in view space; screen angles run clockwise.
    const root = compose(translate(gx, gy), compose(scale(size, size), rotate(-rot[2] - this.deploy * DEPLOY.roll)));
    const arm = compose(root, rotateAbout(p.armRot, LAYOUT.elbow));
    const hand = compose(arm, compose(rotate(p.handRot), scale(p.flip, 1)));
    const held = compose(hand, rotateAbout(p.spin * DEG, sprite.pivot));

    this.paint(layer, sprites.arm, arm);
    this.paint(layer, sprites.handBack, hand);
    if (!p.release) {
      this.paint(layer, sprite.parts, held);
      if (!p.detach) this.paint(layer, sprite.pin, held);
    }
    this.paint(layer, sprites.fingers, hand);

    if (isGrenade(item) && p.left > LEFT_VISIBLE) {
      const lx = gx + p.leftX * pxPerM;
      const ly = gy + p.leftY * pxPerM;
      const left = compose(translate(lx, ly), compose(scale(size, size), translate(LAYOUT.leftHand.x, LAYOUT.leftHand.y + (1 - p.left) * LAYOUT.leftHidden)));
      this.paint(layer, sprites.leftHand, left);
      if (p.detach) {
        const anchor = pinAnchor(sprite);
        this.paint(layer, sprite.pin, compose(left, translate(PIN_ON_LEFT_HAND[0] - anchor.x, PIN_ON_LEFT_HAND[1] - anchor.y)));
      }
    }
    composite(layer, fb.color);
  }
}

export function createTerminalViewmodel(opts: TerminalViewmodelOptions = {}): ViewmodelPort {
  return new TerminalViewmodel(opts);
}
