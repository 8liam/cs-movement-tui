import type { BotDifficulty } from '../../chasemod/chasemod.config';
import type { MapId } from '../../map/map.types';

/** Mode picker id: a chasemod side, or free roam. */
export type ModeChoice = 't' | 'ct' | 'sandbox';

/** Home before a map is in play, pause once it is. */
export type MenuContext = 'home' | 'pause';

export type LoadStatus =
  | { readonly phase: 'idle' }
  | { readonly phase: 'loading' }
  | { readonly phase: 'error'; readonly message: string };

export interface HomeModel {
  readonly context: MenuContext;
  readonly mode: ModeChoice;
  readonly bots: number;
  readonly minBots: number;
  readonly maxBots: number;
  readonly map: MapId;
  readonly maps: readonly MapId[];
  readonly difficulty: BotDifficulty;
  readonly status: LoadStatus;
}

export interface HomeActions {
  play(): void;
  openSettings(): void;
  quit(): void;
  setMode(mode: ModeChoice): void;
  setBots(bots: number): void;
  setMap(map: MapId): void;
  setDifficulty(difficulty: BotDifficulty): void;
}
