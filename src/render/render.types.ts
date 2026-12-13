// Contract between the game and the software renderer. The renderer draws
// into a plain RGB framebuffer; the app blits it to the terminal.
import type { Brush } from '@unsurf/cs-movement';

/** A colour as 0xrrggbb. */
export type Rgb = number;

/** Game space: Source units, Y up (Source z maps to y), same as the web game. */
export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** First-person camera. Angles in degrees, same convention as PlayerController.yaw/pitch. */
export interface ViewCamera {
  readonly position: Vec3Like;
  readonly yaw: number;
  readonly pitch: number;
  /** CS-style horizontal FOV in 4:3 terms; vertical FOV = 2·atan(tan(fov/2)·3/4) (Hor+). */
  readonly fov: number;
}

/** A brush plus how it is painted. The map layer picks the colour; the renderer shades it. */
export interface PaintedBrush {
  readonly brush: Brush;
  readonly color: Rgb;
}

/** An axis-aligned box drawn each frame: bots, grenades, pickups. */
export interface DynamicBox {
  readonly min: Vec3Like;
  readonly max: Vec3Like;
  readonly color: Rgb;
}

export interface Fog {
  readonly color: Rgb;
  /** Distance where fog starts and where it is total, in units. */
  readonly near: number;
  readonly far: number;
}

/** What one frame shows. `world` is prepared once per map with prepareWorld. */
export interface RenderScene {
  readonly world: PreparedWorld;
  readonly boxes: readonly DynamicBox[];
  readonly sky: Rgb;
  readonly fog: Fog;
}

/** Opaque, renderer-owned geometry built from the map's brushes. */
export interface PreparedWorld {
  readonly triangleCount: number;
}

export interface Framebuffer {
  readonly width: number;
  readonly height: number;
  /** width·height colours, row-major, top row first. */
  readonly color: Uint32Array;
  /** Linear view depth per pixel, Infinity where nothing was drawn. */
  readonly depth: Float32Array;
}

export interface SceneRenderer {
  /** Pixel size of the framebuffer. With half-blocks a cell is 1×2 pixels. */
  resize(width: number, height: number): void;
  prepareWorld(brushes: readonly PaintedBrush[]): PreparedWorld;
  render(camera: ViewCamera, scene: RenderScene): Framebuffer;
}
