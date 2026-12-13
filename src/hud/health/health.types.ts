export interface HealthModel {
  /** Always in a match; in free roam only with fall damage on. */
  readonly visible: boolean;
  readonly hp: number;
  readonly dead: boolean;
  /** Seconds since the last hit, Infinity if none. */
  readonly hitAge: number;
}
