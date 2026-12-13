// Types for the procedural viewmodel motion layer (bob, sway, strafe roll,
// jump and land, crouch, breathing). See viewmodel-motion.ts.

/** A 3-vector as a plain object, so PlayerController's own Vec3 fits. */
export interface MotionVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * What the motion layer reads from the player each frame. Structural on
 * purpose: tests drive it with plain objects, main.ts with PlayerController
 * fields. World axes are three.js (Y up), speeds in Source units per second,
 * angles in degrees with the same convention main.ts feeds the camera
 * (rotation.y = yaw, rotation.x = pitch, order YXZ).
 */
export interface MotionPlayerState {
  readonly velocity: MotionVec3;
  readonly onGround: boolean;
  /** 0 standing, 1 fully ducked. */
  readonly duckFrac: number;
  /** Shift-walk held. */
  readonly walking: boolean;
  readonly yaw: number;
  readonly pitch: number;
}

/** One frame of input: the player state plus what the item layer knows. */
export interface MotionInput extends MotionPlayerState {
  readonly inspecting: boolean;
}

/**
 * The offset the motion layer adds to the rig, in three.js view space:
 * metres for position (+x right, +y up, +z toward the camera) and radians
 * for rotation (x pitch up, y yaw left, z roll counter-clockwise).
 */
export interface MotionPose {
  readonly pos: [number, number, number];
  readonly rot: [number, number, number];
}

/** A one-dimensional second-order spring's state. */
export interface SpringState {
  pos: number;
  vel: number;
}

/** Natural frequency (rad/s) and damping ratio (clamped to 0..1). */
export interface SpringParams {
  readonly omega: number;
  readonly zeta: number;
}
