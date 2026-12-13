// Settings dialog: tabs, row labels, ranges and choices. Mirrors the web
// MenuUI tabs that make sense in a terminal. Audio, trails and graphics
// quality are left out: the terminal has no sound and no trail renderer.

import { RENDER_SCALES, TUI_LIMITS } from '../../app/app.config';
import type { SettingsTab } from './settings.types';

export const SETTINGS_TABS = [
  { value: 'look', label: 'Look' },
  { value: 'movement', label: 'Movement' },
  { value: 'bhop', label: 'Perf & stamina' },
  { value: 'crosshair', label: 'Crosshair' },
  { value: 'hud', label: 'HUD' },
  { value: 'health', label: 'Health' },
  { value: 'viewmodel', label: 'Viewmodel' },
  { value: 'bots', label: 'Bots' },
] as const satisfies ReadonlyArray<{ value: SettingsTab; label: string }>;

export const SETTINGS_TEXT = {
  title: ' Settings ',
  hint: 'Tab moves · ←→ change · Esc closes',
} as const;

export const SETTINGS_IDS = {
  dialog: 'settings',
  tabs: 'settings-tabs',
  rowPrefix: 'setting-',
} as const;

export const SETTINGS_LAYOUT = {
  width: 64,
  height: 22,
} as const;

/** Labels and ranges per row. Keys are the row ids. */
export const ROWS = {
  sensitivity: { label: 'Sensitivity (CS:GO scale)', min: 0.05, max: 10, step: 0.05 },
  fov: { label: 'FOV (horizontal)', min: 60, max: 110, step: 1 },
  viewPunch: { label: 'View punch on landing' },
  mouseMode: {
    label: 'Mouse look',
    items: [
      { value: 'lock', label: 'Locked to window (macOS)' },
      { value: 'move', label: 'Follow pointer' },
      { value: 'drag', label: 'Only while dragging' },
      { value: 'off', label: 'Off (arrow keys)' },
    ],
  },
  mouseScale: { label: 'Mouse look scale', ...TUI_LIMITS.mouseScale },
  renderScale: {
    label: 'Render scale',
    items: RENDER_SCALES.map((v) => ({ value: String(v), label: `${Math.round(v * 100)}%` })),
  },

  presetHns: { label: 'Preset: HNS (default)' },
  presetChasemod: { label: 'Preset: ChaseMod' },
  autobhop: { label: 'Autobunnyhop' },
  bhopSpeedClamp: { label: 'Bhop speed clamp' },
  noPrestrafe: { label: 'No Prestrafe (nopre)' },
  airAccelerate: { label: 'sv_airaccelerate', min: 1, max: 1000, step: 1 },
  runSpeed: { label: 'Run speed', min: 50, max: 500, step: 5 },
  walkSpeed: { label: 'Walk speed', min: 25, max: 300, step: 5 },
  crouchSpeed: { label: 'Crouch speed', min: 25, max: 300, step: 5 },
  tickRate: {
    label: 'Tick rate',
    items: [
      { value: '64', label: '64 tick' },
      { value: '128', label: '128 tick' },
    ],
  },
  perf: { label: 'Perf (perfect-bhop carry)' },
  perfMaxAirSpeed: { label: 'Perf max air speed', min: 250, max: 1000, step: 10 },
  stamina: { label: 'Stamina system' },
  staminaJumpCost: { label: 'Stamina jump cost', min: 0, max: 1, step: 0.01 },
  staminaLandCost: { label: 'Stamina land cost', min: 0, max: 1, step: 0.01 },
  staminaRecovery: { label: 'Stamina recovery/sec', min: 0, max: 10, step: 0.05 },
  staminaMaxPenalty: { label: 'Stamina max penalty', min: 0, max: 1, step: 0.05 },

  crosshairColor: {
    label: 'Color',
    items: [
      { value: '#00ff00', label: 'Green' },
      { value: '#ffff00', label: 'Yellow' },
      { value: '#00ffff', label: 'Cyan' },
      { value: '#ff00ff', label: 'Magenta' },
      { value: '#ff0000', label: 'Red' },
      { value: '#ffffff', label: 'White' },
    ],
  },
  crosshairSize: { label: 'Size', min: 1, max: 20, step: 1 },
  crosshairThickness: { label: 'Thickness', min: 1, max: 6, step: 0.5 },
  crosshairGap: { label: 'Gap', min: 0, max: 15, step: 1 },
  crosshairOutline: { label: 'Outline' },
  crosshairDot: { label: 'Center dot' },
  crosshairTStyle: { label: 'T-style' },

  showSpeed: { label: 'Speedometer' },
  showFps: { label: 'FPS counter' },
  showDebug: { label: 'Developer info' },

  fallDamage: { label: 'Fall damage' },
  viewmodelEnabled: { label: 'Knife viewmodel' },
  botDifficulty: { label: 'Bot difficulty' },
} as const;

/** Movement presets from the web MenuUI.applyMovementPreset. */
export const MOVEMENT_PRESETS = {
  hns: { autobhop: false, bhopSpeedClamp: true, noPrestrafe: true, airAccelerate: 150, perf: { enabled: true, maxAirSpeed: 390 }, staminaEnabled: null },
  chasemod: { autobhop: true, bhopSpeedClamp: true, noPrestrafe: false, airAccelerate: 150, perf: { enabled: true, maxAirSpeed: 390 }, staminaEnabled: false },
} as const;
