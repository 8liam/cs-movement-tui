export interface SpeedometerModel {
  readonly visible: boolean;
  /** Horizontal speed, u/s. */
  readonly speed: number;
  /** Speed at the last takeoff while airborne, null on the ground. */
  readonly takeoff: number | null;
  /** Inside the green flash after a perfect hop. */
  readonly perfect: boolean;
}

/** What the perfect-hop flash reads off the player each frame. */
export interface HopState {
  readonly onGround: boolean;
  readonly velocity: { readonly y: number };
  readonly lastHopQuality: 'perfect' | 'normal' | null;
}
