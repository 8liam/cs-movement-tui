// Load/save for the sandbox-local settings. All three are the same
// localStorage round-trip (merge stored JSON over the defaults, fall back to a
// fresh clone on any error), so that lives in one generic helper; the typed
// wrappers below keep each domain's call sites self-documenting.
//
// Re-exports the types and defaults too, so consumers have a single import.

export * from './settings.types';
export * from './settings.config';

import { BOT_DIFFICULTIES, type BotDifficulty } from '../chasemod/chasemod.config';
import type { AudioSettings, BotSettings, HealthSettings, TrailSettings, ViewmodelSettings } from './settings.types';
import {
  AUDIO_STORAGE_KEY,
  BOT_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_BOT_SETTINGS,
  DEFAULT_HEALTH_SETTINGS,
  DEFAULT_TRAIL_SETTINGS,
  DEFAULT_VIEWMODEL_SETTINGS,
  HEALTH_SETTINGS_VERSION,
  HEALTH_STORAGE_KEY,
  TRAIL_STORAGE_KEY,
  VIEWMODEL_STORAGE_KEY,
} from './settings.config';

function load<T extends object>(key: string, defaults: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return structuredClone(defaults);
    return { ...structuredClone(defaults), ...JSON.parse(raw) };
  } catch {
    return structuredClone(defaults);
  }
}

function save<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value));
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Stored health JSON merged over the defaults. A save from before
 * HEALTH_SETTINGS_VERSION loses `fallDamageEnabled`, so the new default wins.
 * Only known keys are copied: a new health key needs a line here.
 */
export function migrateHealthSettings(raw: unknown): HealthSettings {
  const out = structuredClone(DEFAULT_HEALTH_SETTINGS);
  if (!isRecord(raw)) return out;
  const version = typeof raw.version === 'number' ? raw.version : 0;
  if (version >= HEALTH_SETTINGS_VERSION && typeof raw.fallDamageEnabled === 'boolean') out.fallDamageEnabled = raw.fallDamageEnabled;
  return out;
}

export const saveHealthSettings = (s: HealthSettings): void => save(HEALTH_STORAGE_KEY, { ...s, version: HEALTH_SETTINGS_VERSION });

export function loadHealthSettings(): HealthSettings {
  try {
    const text = localStorage.getItem(HEALTH_STORAGE_KEY);
    if (text === null) return structuredClone(DEFAULT_HEALTH_SETTINGS);
    const raw: unknown = JSON.parse(text);
    const settings = migrateHealthSettings(raw);
    const version = isRecord(raw) && typeof raw.version === 'number' ? raw.version : 0;
    if (version < HEALTH_SETTINGS_VERSION) saveHealthSettings(settings);
    return settings;
  } catch {
    return structuredClone(DEFAULT_HEALTH_SETTINGS);
  }
}

const isDifficulty = (v: unknown): v is BotDifficulty => typeof v === 'string' && (BOT_DIFFICULTIES as readonly string[]).includes(v);

/** Stored bot JSON; an unknown difficulty falls back to the default. */
export function parseBotSettings(raw: unknown): BotSettings {
  return { difficulty: isRecord(raw) && isDifficulty(raw.difficulty) ? raw.difficulty : DEFAULT_BOT_SETTINGS.difficulty };
}

export function loadBotSettings(): BotSettings {
  try {
    const text = localStorage.getItem(BOT_STORAGE_KEY);
    return text === null ? structuredClone(DEFAULT_BOT_SETTINGS) : parseBotSettings(JSON.parse(text));
  } catch {
    return structuredClone(DEFAULT_BOT_SETTINGS);
  }
}
export const saveBotSettings = (s: BotSettings): void => save(BOT_STORAGE_KEY, s);

export const loadTrailSettings = (): TrailSettings => load(TRAIL_STORAGE_KEY, DEFAULT_TRAIL_SETTINGS);
export const saveTrailSettings = (s: TrailSettings): void => save(TRAIL_STORAGE_KEY, s);

export const loadViewmodelSettings = (): ViewmodelSettings => load(VIEWMODEL_STORAGE_KEY, DEFAULT_VIEWMODEL_SETTINGS);
export const saveViewmodelSettings = (s: ViewmodelSettings): void => save(VIEWMODEL_STORAGE_KEY, s);

export const loadAudioSettings = (): AudioSettings => load(AUDIO_STORAGE_KEY, DEFAULT_AUDIO_SETTINGS);
export const saveAudioSettings = (s: AudioSettings): void => save(AUDIO_STORAGE_KEY, s);
