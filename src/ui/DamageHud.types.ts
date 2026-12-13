/** Horizontal world point (Source units, three.js axes: y is up and ignored here). */
export interface GroundPoint {
  readonly x: number;
  readonly z: number;
}

/** Where a hit came from: an attacker's position, or the ground (fall damage). */
export type ArcSource =
  | { readonly kind: 'attacker'; readonly position: GroundPoint }
  | { readonly kind: 'fall' };

/** Any hit source; 'unknown' (attacker gone) flashes the vignette but draws no arc. */
export type DamageSource = ArcSource | { readonly kind: 'unknown' };

export interface DamageEvent {
  readonly damage: number;
  readonly source: DamageSource;
}

/** The local view each frame: yaw in degrees (the PlayerController convention) and position. */
export interface DamageViewState {
  readonly yaw: number;
  readonly position: GroundPoint;
}
