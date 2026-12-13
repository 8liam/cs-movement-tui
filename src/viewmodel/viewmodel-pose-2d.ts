// Maps a sampled clip frame (bone-space metres and degrees from the web
// game's clips) to a 2D pose, and crossfades between clips the way the web
// ClipPlayer does in spirit: each change of clip blends from the pose shown
// to the new clip over that clip's blendIn (or blendFrom) with a smoothstep.
// Visual only: gameplay timing stays in ItemController.

import { CLIP_GAINS, POSE_2D } from './terminal-viewmodel.config';
import { DEG2RAD as DEG } from './viewmodel-motion.config';
import { emptyFrame, sampleClip, smoothstep } from './ViewmodelClip';
import { IDLE_BLEND_IN } from './ViewmodelClip.config';
import type { ClipLibrary } from './ViewmodelData';
import type { ClipFrame, ClipId, ClipRequest } from './Viewmodel.types';
import type { ClipPose2D } from './terminal-viewmodel.types';


export function restPose(): ClipPose2D {
  return { x: 0, y: 0, toCentre: 0, scale: 1, armRot: 0, handRot: 0, flip: 1, spin: 0, left: 0, leftX: 0, leftY: 0, detach: false, release: false };
}

/** Clip frame to 2D. See CLIP_GAINS for what each bone channel becomes. */
export function frameToPose(f: ClipFrame, out: ClipPose2D): ClipPose2D {
  const forward = f.armPos[1];
  const roll = Math.cos(f.armRot[1] * DEG);
  out.x = f.armPos[0] * CLIP_GAINS.lateral;
  out.y = -f.armPos[2] * CLIP_GAINS.vertical + f.armRot[0] * CLIP_GAINS.pitchShift - f.handRot[0] * CLIP_GAINS.wristFlexShift;
  out.toCentre = forward * CLIP_GAINS.forwardToCentre;
  out.scale = 1 - forward * CLIP_GAINS.forwardScale;
  // Bone roll is counter-clockwise for positive degrees; screen angles are clockwise.
  out.armRot = -f.armRot[2] * DEG * CLIP_GAINS.armSwing;
  out.handRot = -f.handRot[2] * DEG;
  out.flip = keepVisible(roll);
  out.spin = f.spin;
  out.left = f.left;
  out.leftX = f.leftPos[0] * CLIP_GAINS.leftPos;
  out.leftY = -f.leftPos[1] * CLIP_GAINS.leftPos;
  out.detach = f.detach;
  out.release = f.release;
  return out;
}

/** A horizontal scale kept off zero, sign kept, so an edge-on hand still shows a sliver. */
const keepVisible = (flip: number): number => Math.sign(flip || 1) * Math.max(CLIP_GAINS.minFlip, Math.abs(flip));

const lerp = (a: number, b: number, w: number): number => a + (b - a) * w;

/** Blend into `out`: numbers lerp, spin the short way round, flags from `to`. */
export function blendPose(from: ClipPose2D, to: ClipPose2D, w: number, out: ClipPose2D): ClipPose2D {
  const turns = Math.round((to.spin - from.spin) / POSE_2D.fullTurn);
  const fromSpin = from.spin + turns * POSE_2D.fullTurn;
  out.x = lerp(from.x, to.x, w);
  out.y = lerp(from.y, to.y, w);
  out.toCentre = lerp(from.toCentre, to.toCentre, w);
  out.scale = lerp(from.scale, to.scale, w);
  out.armRot = lerp(from.armRot, to.armRot, w);
  out.handRot = lerp(from.handRot, to.handRot, w);
  out.flip = keepVisible(lerp(from.flip, to.flip, w));
  out.spin = lerp(fromSpin, to.spin, w);
  out.left = lerp(from.left, to.left, w);
  out.leftX = lerp(from.leftX, to.leftX, w);
  out.leftY = lerp(from.leftY, to.leftY, w);
  out.detach = to.detach;
  out.release = to.release;
  return out;
}

/** Plays ItemController.request() as a 2D pose with crossfades between clips. */
export class ClipPose2DPlayer {
  private readonly frame = emptyFrame();
  private readonly overlayFrame = emptyFrame();
  private readonly target = restPose();
  private readonly overlay = restPose();
  private readonly from = restPose();
  private readonly shown = restPose();
  private current: ClipId | null = null;
  private lastT = 0;
  private age = 0;
  private blendIn = 0;

  constructor(private readonly lib: ClipLibrary) {}

  get pose(): Readonly<ClipPose2D> {
    return this.shown;
  }

  update(dt: number, req: ClipRequest): Readonly<ClipPose2D> {
    const name = req?.name ?? null;
    const restarted = req !== null && name === this.current && !this.lib.meta[req.name].loop && req.t < this.lastT - POSE_2D.restartEpsilon;
    if (name !== this.current || restarted) {
      Object.assign(this.from, this.shown);
      this.blendIn = req === null ? IDLE_BLEND_IN : this.blendTime(req.name);
      this.age = req === null ? 0 : (req.since ?? req.t);
      this.current = name;
    } else {
      this.age += dt;
    }
    this.lastT = req?.t ?? 0;
    this.sample(req);
    const w = this.blendIn > 0 ? smoothstep(Math.min(1, this.age / this.blendIn)) : 1;
    return blendPose(this.from, this.target, w, this.shown);
  }

  private blendTime(name: ClipId): number {
    const meta = this.lib.meta[name];
    const from = this.current === null ? undefined : meta.blendFrom?.[this.current];
    return from ?? meta.blendIn;
  }

  private sample(req: ClipRequest): void {
    if (req === null) {
      Object.assign(this.target, restPose());
      return;
    }
    sampleClip(this.lib.keys(req.name), req.t, this.frame, 'cubic', this.lib.meta[req.name].loop);
    frameToPose(this.frame, this.target);
    const ov = req.overlay;
    if (!ov) return;
    // The overlay is an idle loop of offsets from the rest pose, scaled by its weight.
    sampleClip(this.lib.keys(ov.name), ov.t, this.overlayFrame, 'cubic', true);
    frameToPose(this.overlayFrame, this.overlay);
    const rest = restPose();
    const t = this.target;
    const o = this.overlay;
    const k = ov.weight;
    t.x += (o.x - rest.x) * k;
    t.y += (o.y - rest.y) * k;
    t.toCentre += (o.toCentre - rest.toCentre) * k;
    t.scale += (o.scale - rest.scale) * k;
    t.armRot += (o.armRot - rest.armRot) * k;
    t.handRot += (o.handRot - rest.handRot) * k;
  }
}
