// Terminal styles and layout for the chasemod HUD. Strings and timings are
// shared with the web HUD in ../ChasemodHud.config.ts.

import type { StyleInput } from 'tui';
import type { Team } from '../../gamemode';
import { TEAM_COLOR } from '../../chasemod/match.config';
import type { ChipKind } from './chasemod-hud.types';

const hex = (rgb: number): `#${string}` => `#${rgb.toString(16).padStart(6, '0')}`;

/** Colours from the web hud.css (panel: --hud-panel without its alpha). */
const COLOR = {
  text: '#eef1f4',
  red: '#ff3b30',
  panel: '#080a0d',
  immune: '#a6f0c6',
  frozen: '#bfe6ff',
} as const;

export const HUD_STYLE = {
  team: {
    t: { fg: hex(TEAM_COLOR.t), bg: COLOR.panel, bold: true },
    ct: { fg: hex(TEAM_COLOR.ct), bg: COLOR.panel, bold: true },
  } satisfies Record<Team, StyleInput>,
  panel: { fg: COLOR.text, bg: COLOR.panel },
  timer: { fg: COLOR.text, bg: COLOR.panel, bold: true },
  timerLow: { fg: COLOR.red, bg: COLOR.panel, bold: true },
  muted: { fg: COLOR.text, bg: COLOR.panel, dim: true },
  countdown: { fg: hex(TEAM_COLOR.ct), bold: true },
  countdownUrgent: { fg: COLOR.red, bold: true },
  caption: { fg: COLOR.text },
  chip: {
    immune: { fg: COLOR.immune, bg: COLOR.panel },
    frozen: { fg: COLOR.frozen, bg: COLOR.panel },
  } satisfies Record<ChipKind, StyleInput>,
  feed: { fg: COLOR.text, bg: COLOR.panel, italic: true },
  feedSelf: { fg: COLOR.text, bg: COLOR.panel, italic: true, bold: true },
  hint: { fg: COLOR.text, dim: true },
} as const;

export const HUD_LAYOUT = {
  /** Spaces either side of a panel's text. */
  pad: 1,
  /** Gap between the side panels and the timer panel. */
  gap: 1,
  /** Rows: top panel at 0..1, chips from 3, freeze countdown and banner around these fractions of the height. */
  chipsRow: 3,
  freezeAt: 0.4,
  bannerAt: 0.3,
  /** Kill feed: right edge inset, first row. */
  feedRow: 0,
  feedInset: 1,
  separator: ' · ',
} as const;
