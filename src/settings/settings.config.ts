import { BOT_DEFAULT_DIFFICULTY } from '../chasemod/chasemod.config';
import type { AudioSettings, BotSettings, HealthSettings, TrailSettings, ViewmodelSettings } from './settings.types';

export const DEFAULT_HEALTH_SETTINGS: HealthSettings = {
  fallDamageEnabled: true,
};

/**
 * Stored with the health settings. Version 2 turned fall damage on by
 * default, so an older save's `fallDamageEnabled` (written while off was the
 * default) is dropped on load.
 */
export const HEALTH_SETTINGS_VERSION = 2;

export const DEFAULT_BOT_SETTINGS: BotSettings = {
  difficulty: BOT_DEFAULT_DIFFICULTY,
};

export const DEFAULT_TRAIL_SETTINGS: TrailSettings = {
  enabled: false,
  color: '#7fdfff',
  width: 3,
  length: 0.6,
  minSpeed: 250,
  opacity: 0.75,
};

// Defaults sit the hands lower, further right and further back than the
// authored rest pose so they cover less of the screen.
export const DEFAULT_VIEWMODEL_SETTINGS: ViewmodelSettings = {
  enabled: true,
  fov: 68,
  offsetX: 3,
  offsetY: 3,
  offsetZ: -3,
  bobScale: 1,
};

/** Menu slider ranges for the viewmodel placement. */
export const VIEWMODEL_LIMITS = {
  fov: { min: 54, max: 80, step: 1 },
  offset: { min: -6, max: 6, step: 0.5 },
  bobScale: { min: 0, max: 2, step: 0.1 },
} as const;

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  enabled: true,
  master: 0.7,
  footsteps: 1,
  landing: 1,
  jump: 1,
};

export const HEALTH_STORAGE_KEY = 'hns-movement-sandbox.health.v1';
export const TRAIL_STORAGE_KEY = 'hns-movement-sandbox.trails.v1';
export const VIEWMODEL_STORAGE_KEY = 'hns-movement-sandbox.viewmodel.v1';
export const AUDIO_STORAGE_KEY = 'hns-movement-sandbox.audio.v1';
export const BOT_STORAGE_KEY = 'hns-movement-sandbox.bots.v1';
