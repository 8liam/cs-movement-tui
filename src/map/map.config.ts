// Where map data lives on disk. Third-party map assets stay in the gitignored maps/ folder.

export const MAPS_DIR = {
  /** Env var that overrides the maps folder. */
  env: 'CS_TUI_MAPS_DIR',
  /** Default maps folder, relative to the package root. */
  defaultSubdir: 'maps',
} as const;

export const CS2_FILES = {
  dir: 'jukecity-cs2',
  collision: 'collision.json',
} as const;

/** Colour for water volumes, for renderers that draw them. Water is never a collision brush. */
export const WATER_COLOR = 0x2f6f8f;
