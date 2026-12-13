// Key binds and look tuning for the terminal. Keys are tui `Key.base` names
// as `frame.held` takes them: letters lower case, "space", "shift", "ctrl", arrows.

/** Held keys for PlayerController.input. Any key in a list holds the action. */
export const MOVE_BINDS = {
  forward: ['w'],
  back: ['s'],
  left: ['a'],
  right: ['d'],
  jump: ['space'],
  /** Shift alone is only reported with the kitty keyboard protocol; a shifted letter also counts. */
  walk: ['shift'],
  /** Ctrl alone is only reported with the kitty keyboard protocol; C works everywhere. */
  duck: ['ctrl', 'c'],
} as const;

/** Keyboard look, like +left/+right/+lookup/+lookdown. */
export const LOOK_BINDS = { left: 'left', right: 'right', up: 'up', down: 'down' } as const;

/** One-shot keys. Slot keys select SLOT_ORDER in order: 1 knife, 2 flash, 3 decoy; 4 has no item yet. */
export const ACTION_BINDS = {
  slots: ['1', '2', '3', '4'],
  inspect: 'f',
  respawn: 'r',
  menu: 'escape',
  /** Keyboard stand-ins for the mouse buttons. */
  primary: 'e',
  secondary: 'q',
} as const;

/** Shortcut that quits from anywhere. */
export const QUIT_SHORTCUT = 'ctrl+c';

export const LOOK_SPEED = {
  /** cl_yawspeed, degrees per second. */
  yaw: 210,
  /** cl_pitchspeed, degrees per second. */
  pitch: 225,
} as const;

/**
 * Mouse look without pointer lock: each cell the pointer moves counts as this
 * many mouse counts, which then go through sensitivity × m_yaw like a real mouse.
 * Cells are about twice as tall as wide, so a row is worth twice a column.
 */
export const MOUSE_LOOK = {
  countsPerColumn: 20,
  countsPerRow: 40,
  /** With pointer lock: mouse counts per screen point the cursor moved. */
  countsPerPoint: 1,
} as const;

export const MOUSE_MODES = ['lock', 'move', 'drag', 'off'] as const;
export type MouseMode = (typeof MOUSE_MODES)[number];

export const WHEEL_ACTIONS = ['cycle', 'jump'] as const;
export type WheelAction = (typeof WHEEL_ACTIONS)[number];
/** Wheel cycles items. The web game binds it to +jump for wheel bhop; 'jump' restores that. */
export const WHEEL_ACTION: WheelAction = 'cycle';

/**
 * Without the kitty protocol a terminal never reports Shift alone, so a
 * shifted movement letter keeps walk on for this long (ms), like tui's own
 * hold-without-release window.
 */
export const SHIFT_FALLBACK_MS = 500;
