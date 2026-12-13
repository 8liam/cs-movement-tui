// Where the file-backed localStorage shim keeps its data.

export const STORAGE_FILE = {
  /** Env var holding a full path to the storage file. Wins over everything else. */
  env: 'CS_TUI_STORAGE',
  /** Env var for the config root, as on Linux. Falls back to ~/.config. */
  xdgEnv: 'XDG_CONFIG_HOME',
  homeConfigDir: '.config',
  appDir: 'cs-movement-tui',
  fileName: 'storage.json',
  /** Suffix for the temp file a write goes through before the rename. */
  tempSuffix: '.tmp',
} as const;
