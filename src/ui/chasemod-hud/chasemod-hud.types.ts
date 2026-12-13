import type { RoundResult, Team } from '../../gamemode';
import type { ChasemodHudModel, KillFeedLine } from '../ChasemodHud.types';

/** A kill feed line with its age, s. `self` marks lines naming the local player. */
export interface KillFeedEntry extends KillFeedLine {
  readonly age: number;
  readonly self: boolean;
}

export interface RoundBanner {
  readonly result: RoundResult;
  /** Teams swap before the next round. */
  readonly swap: boolean;
}

/** Everything drawChasemodHud reads: the web HUD's per-frame model plus its kill feed and banner. */
export interface ChasemodHudData extends ChasemodHudModel {
  readonly feed: readonly KillFeedEntry[];
  readonly banner: RoundBanner | null;
}

export type ChipKind = 'immune' | 'frozen';

export interface HudChip {
  readonly kind: ChipKind;
  readonly text: string;
}

/** The round-start CT freeze countdown. */
export interface FreezeCountdown {
  readonly seconds: string;
  readonly caption: string;
  readonly urgent: boolean;
}

/** One side's top panel. */
export interface TeamPanel {
  readonly team: Team;
  readonly score: string;
  readonly alive: string;
}

/** The HUD's text, ready to draw: derived from ChasemodHudData by buildHudText. */
export interface HudText {
  readonly timer: string;
  readonly timerLow: boolean;
  readonly phase: string;
  /** "You T" suffix, null when on no team. */
  readonly youAre: { readonly label: string; readonly team: Team } | null;
  readonly sides: readonly [TeamPanel, TeamPanel];
  readonly freeze: FreezeCountdown | null;
  readonly chips: readonly HudChip[];
  readonly hint: string;
  readonly banner: { readonly text: string; readonly note: string | null; readonly winner: Team } | null;
}
