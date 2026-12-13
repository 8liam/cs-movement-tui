// App-level constants: frame rate, camera, fog, terminal-only settings.

import type { MapId } from '../map/map.types';
import type { MouseMode } from '../input/input.config';
import type { TuiSettings } from './app.types';

/** Frames a second runApp draws. Physics is fixed-tick and does not depend on it. */
export const APP_FPS = 60;

/** Pixels per terminal cell: half-block rendering, one column by two rows. */
export const CELL_PIXELS = { x: 1, y: 2 } as const;

/** Landing within this many units of a water volume counts as in it (see the web main.ts). */
export const WATER_MARGIN = 4;

/** Fog distances in units. Its colour is the map's sky. */
export const FOG = { near: 1800, far: 7000 } as const;

/** A jump launches at velocity.y ~300; this gate keeps the perfect-hop flash off ledge drops. */
export const JUMP_LAUNCH_MIN_VY = 150;

export const HP_MAX = 100;

export const MS_PER_SECOND = 1000;

export const RENDER_SCALES = [1, 0.75, 0.5, 0.25] as const;

export const TUI_SETTINGS_STORAGE_KEY = 'cs-movement-tui.terminal.v1';

/** The web game's default; falls back to the first available map when its assets are missing. */
export const DEFAULT_MAP: MapId = 'cs2';

export const DEFAULT_TUI_SETTINGS: TuiSettings = {
  renderScale: 1,
  mouseMode: 'move' satisfies MouseMode,
  mouseScale: 1,
  map: DEFAULT_MAP,
};

export const TUI_LIMITS = {
  renderScale: { min: 0.25, max: 1 },
  mouseScale: { min: 0.1, max: 4, step: 0.1 },
} as const;
