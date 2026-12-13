import type { PlayerController, Settings, Vec3 as LibVec3, World } from '@unsurf/cs-movement';
import type { PlayerId, Team, Vec3 } from '../gamemode';
import type { DynamicBox, ViewCamera } from '../render/render.types';
import type { ViewmodelPort } from '../viewmodel/viewmodel-port.types';
import type { BotDifficulty } from './chasemod.config';

export interface MatchDeps {
  readonly world: World;
  readonly settings: Settings;
  readonly spawn: LibVec3;
  readonly player: PlayerController;
  readonly viewmodel: ViewmodelPort;
  /** Read live, so the menu toggle applies mid-match. A landing in water takes no damage. */
  readonly fallDamage: { readonly enabled: () => boolean; readonly inWater: (p: Vec3) => boolean };
  /** Bot skill preset at match start; `setBotDifficulty` changes it after. */
  readonly botDifficulty: BotDifficulty;
}

/**
 * Spectator free-cam controls. By default the match reads them from the local
 * player's controller (`input` and `yaw`/`pitch`), which the app keeps writing
 * while the player is dead; pass one to `frame` to drive the camera directly.
 */
export interface FreeCamInput {
  readonly forward: boolean;
  readonly back: boolean;
  readonly left: boolean;
  readonly right: boolean;
  /** Fly straight down (duck key). */
  readonly down: boolean;
  /** Slow fly (walk key). */
  readonly slow: boolean;
  /** Degrees, PlayerController convention. */
  readonly yaw: number;
  readonly pitch: number;
}

/** What one rendered frame of the match shows on top of the map. */
export interface MatchFrame {
  /** Bots (body and head), grenades in flight and detonation effects. */
  readonly boxes: readonly DynamicBox[];
  /** Spectator free-cam while the local player is dead, else null (first person). */
  readonly camera: ViewCamera | null;
  /** Local flash-blind amount 0..1, for a white overlay. */
  readonly flash: number;
}

export interface BotDebug {
  readonly id: PlayerId;
  readonly team: Team;
  readonly origin: Vec3;
  readonly speed: number;
  readonly onGround: boolean;
  readonly onLadder: boolean;
  readonly ladderPhase: string | null;
}

export interface NavDebug {
  readonly tSpawn: Vec3 | null;
  readonly nodes: number;
  readonly ladders: number;
}
