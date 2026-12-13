export interface PointerLockPort {
  /** True once the helper is built and running. */
  readonly available: boolean;
  /** Lock or release the cursor. Cheap to call every frame: only changes reach the helper. */
  setLocked(locked: boolean): void;
  /** Screen points moved since the last call. */
  takeDelta(): { dx: number; dy: number };
  dispose(): void;
}
