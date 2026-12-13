// Home and pause screen copy, ids and layout. Copy follows the web MenuUI.config.

import type { BotDifficulty } from '../../chasemod/chasemod.config';
import type { MapId } from '../../map/map.types';
import type { ModeChoice } from './home.types';

export const BRAND = {
  wordmark: 'HNS',
  subtitle: 'Hide n Seek',
  tagline: 'Chasemod in the terminal',
} as const;

export const HOME_TEXT = {
  play: 'Play',
  resume: 'Resume',
  settings: 'Settings',
  quit: 'Quit',
  homeEyebrow: 'Main menu',
  pauseEyebrow: 'Paused',
  modeLabel: 'Team',
  botsLabel: 'Practice bots',
  mapLabel: 'Map',
  difficultyLabel: 'Bot difficulty',
  loading: 'Loading map',
  failed: 'Map failed to load: ',
  homeHint: 'Tab moves · Enter picks · Ctrl+C quits',
  pauseHint: 'Esc resumes · Tab moves · Enter picks',
  controls: 'WASD move · Space jump · Shift walk · Ctrl/C crouch · ←→↑↓ look · mouse look · 1-3 items · F inspect · R respawn',
} as const;

/** Mode picker: a chasemod side or free roam. */
export const MODE_CHOICES = [
  { value: 't', label: 'T runner' },
  { value: 'ct', label: 'CT chaser' },
  { value: 'sandbox', label: 'Free roam' },
] as const satisfies ReadonlyArray<{ value: ModeChoice; label: string }>;

export const MAP_NAMES = {
  legacy: 'jukecity (legacy)',
  cs2: 'hns_jukecity',
} as const satisfies Record<MapId, string>;

export const DIFFICULTY_CHOICES = [
  { value: 'easy', label: 'Easy' },
  { value: 'normal', label: 'Normal' },
  { value: 'hard', label: 'Hard' },
] as const satisfies ReadonlyArray<{ value: BotDifficulty; label: string }>;

/** Stable component ids, so focus and tests can find them. */
export const HOME_IDS = {
  play: 'home-play',
  settings: 'home-settings',
  quit: 'home-quit',
  mode: 'home-mode',
  bots: 'home-bots',
  map: 'home-map',
  difficulty: 'home-difficulty',
} as const;

export const HOME_LAYOUT = {
  width: 60,
  height: 20,
  /** Width of the left column (buttons). */
  navColumns: 16,
  gap: 3,
} as const;

export const HOME_STYLE = {
  panel: { bg: '#0d0f13' },
  border: { fg: '#3a3f47', bg: '#0d0f13' },
  wordmark: { fg: '#8b7cf6', bg: '#0d0f13', bold: true },
  subtitle: { fg: '#e6e6e6', bg: '#0d0f13', bold: true },
  eyebrow: { fg: '#9aa0a6', bg: '#0d0f13' },
  label: { fg: '#9aa0a6', bg: '#0d0f13' },
  error: { fg: '#ff5a5a', bg: '#0d0f13' },
  backdrop: { bg: '#07080a' },
} as const;
