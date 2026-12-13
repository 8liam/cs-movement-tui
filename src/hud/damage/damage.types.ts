import type { ArcSource } from '../../ui/DamageHud.types';

/** One arc as the HUD draws it this frame. */
export interface ArcView {
  /** Degrees clockwise from screen-up. */
  readonly angle: number;
  readonly opacity: number;
}

export interface DamageArc {
  readonly source: ArcSource;
  readonly peak: number;
  age: number;
}

export interface DamageModel {
  readonly arcs: readonly ArcView[];
}
