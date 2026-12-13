import type { ItemInput } from '../viewmodel/Viewmodel.types';

/** `frame.held` from tui: whether a key (by base name) is down. */
export type HeldFn = (key: string) => boolean;

/** Movement fields of PlayerController.input that the app writes every frame. Jump goes per tick. */
export interface MoveInput {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  duck: boolean;
  walk: boolean;
}

/** View angles in degrees, PlayerController convention: yaw grows to the left, pitch up is positive. */
export interface LookTarget {
  yaw: number;
  pitch: number;
}

/** Look tuning read live from settings. */
export interface LookSettings {
  readonly sensitivity: number;
  readonly mYaw: number;
  /** Multiplier on MOUSE_LOOK counts per cell. */
  readonly mouseScale: number;
}

/** What a one-shot key or mouse event asks of the game. */
export type GameAction =
  | { readonly type: 'item'; readonly input: ItemInput }
  | { readonly type: 'respawn' }
  | { readonly type: 'menu' }
  | { readonly type: 'quit' };
