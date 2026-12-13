// Sandbox-local settings, kept separate from @unsurf/cs-movement's Settings
// (which owns movement/physics only). Health is game logic; the trail and the
// knife viewmodel are pure cosmetics — none couple to physics.

import type { BotDifficulty } from '../chasemod/chasemod.config';

export interface HealthSettings {
  fallDamageEnabled: boolean;
}

export interface BotSettings {
  /** Practice bot skill preset (BOT_SKILL). */
  difficulty: BotDifficulty;
}

export interface TrailSettings {
  enabled: boolean;
  color: string;
  width: number; // world units (Source inches)
  length: number; // seconds of trail history kept before fading out
  minSpeed: number; // u/s; below this, no new trail is laid down
  opacity: number;
}

export interface ViewmodelSettings {
  enabled: boolean;
  /** Vertical FOV of the viewmodel camera, like viewmodel_fov. Higher = smaller, further hands. */
  fov: number;
  /** Placement in centimetres, CS axes: x right, y forward (away), z up. */
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  /** Walk bob size, like cl_bobamt_lat/vert together. 0 off, 1 default. */
  bobScale: number;
}

// Player-facing mixer only. Everything about how the sounds are TRIGGERED
// (stride length, pitch jitter, the landing volume curve) is tuning, not a
// preference, so it lives in AUDIO_CONFIG in src/audio/movementSounds.ts.
export interface AudioSettings {
  enabled: boolean;
  master: number; // 0..1, multiplies every channel below
  footsteps: number;
  landing: number;
  jump: number;
}
