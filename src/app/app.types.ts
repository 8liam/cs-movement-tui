import type { Settings } from '@unsurf/cs-movement';
import type { Frame, Rect } from 'tui';
import type { BotDifficulty } from '../chasemod/chasemod.config';
import type { MatchSetup } from '../chasemod/chasemod.types';
import type { LocalDamage } from '../chasemod/local-damage';
import type { MatchDeps, MatchFrame } from '../chasemod/match.types';
import type { PlayerView, Team } from '../gamemode';
import type { MouseMode } from '../input/input.config';
import type { PointerLockPort } from '../input/pointer-lock/pointer-lock.types';
import type { MapData, MapId } from '../map/map.types';
import type { Framebuffer, SceneRenderer } from '../render/render.types';
import type { BotSettings, HealthSettings, ViewmodelSettings } from '../settings/settings';
import type { ChasemodHudData } from '../ui/chasemod-hud/chasemod-hud.types';
import type { ViewmodelPort } from '../viewmodel/viewmodel-port.types';

/** Terminal-only preferences, stored next to the web game's settings. */
export interface TuiSettings {
  /** Framebuffer size relative to the terminal (1 = one pixel per half cell). Lower is faster. */
  renderScale: number;
  mouseMode: MouseMode;
  /** Multiplier on mouse look per cell moved. */
  mouseScale: number;
  /** Last map picked in the menu. */
  map: MapId;
}

/** Every settings object the game reads live and the menu edits. */
export interface GameSettings {
  readonly movement: Settings;
  readonly health: HealthSettings;
  readonly viewmodel: ViewmodelSettings;
  readonly bots: BotSettings;
  readonly terminal: TuiSettings;
}

/** What the app needs of ChasemodMatch. Structural so tests can pass a fake. */
export interface MatchPort {
  readonly spectating: boolean;
  tick(dt: number): void;
  frame(dt: number, alpha: number): MatchFrame;
  view(): PlayerView;
  hud(): ChasemodHudData;
  onLocalDamage(listener: (hit: LocalDamage) => void): () => void;
  setBotDifficulty(difficulty: BotDifficulty): void;
  dispose(): void;
}

/** Everything from other modules the app is built from. main.ts wires the real ones; tests pass fakes. */
export interface GameDeps {
  createRenderer(): SceneRenderer;
  /** Keeps the cursor inside the window (macOS). Absent in tests and on other platforms. */
  createPointerLock?(): PointerLockPort;
  blit(frame: Frame, rect: Rect, fb: Framebuffer): void;
  loadMap(id: MapId): Promise<MapData>;
  availableMaps(): readonly MapId[];
  createViewmodel(): ViewmodelPort;
  createMatch(deps: MatchDeps, team: Team, bots: number): MatchPort;
  drawMatchHud(frame: Frame, rect: Rect, data: ChasemodHudData): void;
}

/** Choices from the command line; each overrides the saved one. */
export interface LaunchOptions {
  readonly map?: MapId;
  readonly setup?: MatchSetup;
  /** Start playing at once instead of on the home menu. */
  readonly autoStart?: boolean;
}
