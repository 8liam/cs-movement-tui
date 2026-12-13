export interface ScreenFxModel {
  /** Flashbang white-out, 0..1. */
  readonly flash: number;
  /** Damage vignette opacity, 0..1. */
  readonly vignette: number;
  /** CT round-start freeze: the screen is blacked out. */
  readonly blackout: boolean;
  /** Decoy freeze tint, 0..1. */
  readonly frost: number;
}
