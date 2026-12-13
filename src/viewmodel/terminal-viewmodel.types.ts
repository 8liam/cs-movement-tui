// Types for the terminal viewmodel: 2D geometry, the pixel layer it paints
// into, and the 2D pose a sampled clip frame maps to.
import type { Rng } from './clip-select';
import type { ClipLibrary } from './ViewmodelData';

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/** One closed polygon outline. */
export type Contour = readonly Vec2[];

/** 2D affine: x' = a x + c y + e, y' = b x + d y + f. */
export interface Affine {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

/** Off-screen paint buffer the size of the framebuffer; id 0 = empty. */
export interface PixelLayer {
  readonly width: number;
  readonly height: number;
  readonly color: Uint32Array;
  readonly id: Uint16Array;
}

/** One filled piece of a sprite: contours (even-odd) in sprite units, a colour, and how much light shading it gets. */
export interface SpritePart {
  readonly contours: readonly Contour[];
  readonly color: number;
  readonly shade: number;
}

/** An item's art in its own frame, plus the point its clip `spin` turns it about. */
export interface ItemSprite {
  readonly parts: readonly SpritePart[];
  /** Parts that come off with the pin (ring and pin); drawn on the off hand once detached. */
  readonly pin: readonly SpritePart[];
  readonly pivot: Vec2;
}

/**
 * The clip part of the 2D pose. Offsets are metres at the rig depth on
 * screen axes (x right, y down); angles in radians, positive clockwise on
 * screen; spin in degrees as the clip keys it.
 */
export interface ClipPose2D {
  x: number;
  y: number;
  /** Fraction of the way from the grip toward the screen centre (forearm pushed forward). */
  toCentre: number;
  scale: number;
  /** Forearm swing about the elbow. */
  armRot: number;
  /** Wrist turn about the grip. */
  handRot: number;
  /** Horizontal scale of hand and item: cos of the forearm roll, so a half roll mirrors it. */
  flip: number;
  spin: number;
  /** Off hand weight 0..1 and its offset (metres, screen axes). */
  left: number;
  leftX: number;
  leftY: number;
  detach: boolean;
  release: boolean;
}

export interface TerminalViewmodelOptions {
  /** Clips and timing; the shipped ones by default. */
  readonly library?: ClipLibrary;
  /** Random source for variant and idle picks; seeded at random by default. */
  readonly rng?: Rng;
  /** Wall clock in ms, used only to reset the motion after a long pause; performance.now by default. */
  readonly now?: () => number;
}
