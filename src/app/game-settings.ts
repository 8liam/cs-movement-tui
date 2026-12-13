// Loads and saves every settings object through localStorage (the file shim in
// the terminal). The menu calls saveGameSettings after each change, as the web
// MenuUI.changed() did.

import { loadSettings, saveSettings } from '@unsurf/cs-movement';
import { MOUSE_MODES, type MouseMode } from '../input/input.config';
import { MAP_IDS, type MapId } from '../map/map.types';
import {
  loadBotSettings,
  loadHealthSettings,
  loadViewmodelSettings,
  saveBotSettings,
  saveHealthSettings,
  saveViewmodelSettings,
} from '../settings/settings';
import { DEFAULT_TUI_SETTINGS, TUI_LIMITS, TUI_SETTINGS_STORAGE_KEY } from './app.config';
import type { GameSettings, TuiSettings } from './app.types';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isMouseMode = (v: unknown): v is MouseMode => typeof v === 'string' && (MOUSE_MODES as readonly string[]).includes(v);
export const isMapId = (v: unknown): v is MapId => typeof v === 'string' && (MAP_IDS as readonly string[]).includes(v);

const inRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** Stored terminal settings; each bad or missing field falls back to its default. */
export function parseTuiSettings(raw: unknown): TuiSettings {
  const out: TuiSettings = { ...DEFAULT_TUI_SETTINGS };
  if (!isRecord(raw)) return out;
  const { renderScale, mouseScale } = TUI_LIMITS;
  if (inRange(raw.renderScale, renderScale.min, renderScale.max)) out.renderScale = raw.renderScale;
  if (inRange(raw.mouseScale, mouseScale.min, mouseScale.max)) out.mouseScale = raw.mouseScale;
  if (isMouseMode(raw.mouseMode)) out.mouseMode = raw.mouseMode;
  if (isMapId(raw.map)) out.map = raw.map;
  return out;
}

export function loadTuiSettings(): TuiSettings {
  try {
    const text = localStorage.getItem(TUI_SETTINGS_STORAGE_KEY);
    return text === null ? { ...DEFAULT_TUI_SETTINGS } : parseTuiSettings(JSON.parse(text));
  } catch {
    return { ...DEFAULT_TUI_SETTINGS };
  }
}

export function saveTuiSettings(s: TuiSettings): void {
  localStorage.setItem(TUI_SETTINGS_STORAGE_KEY, JSON.stringify(s));
}

export function loadGameSettings(): GameSettings {
  return {
    movement: loadSettings(),
    health: loadHealthSettings(),
    viewmodel: loadViewmodelSettings(),
    bots: loadBotSettings(),
    terminal: loadTuiSettings(),
  };
}

/** Persist everything. Storage errors (read-only disk) leave the live values as they are. */
export function saveGameSettings(s: GameSettings): void {
  try {
    saveSettings(s.movement);
    saveHealthSettings(s.health);
    saveViewmodelSettings(s.viewmodel);
    saveBotSettings(s.bots);
    saveTuiSettings(s.terminal);
  } catch {
    // Settings still apply for this run.
  }
}
