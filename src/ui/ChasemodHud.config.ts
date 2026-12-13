// Strings and timings for the chasemod HUD and screen effects. Styles live
// in hud.css.

import type { Phase, RoundResult, Team } from '../gamemode';

export const HUD_TEXT = {
  phase: { waiting: 'Waiting for players', freeze: 'CTs frozen', active: 'Round', roundEnd: 'Round over' } satisfies Record<Phase, string>,
  team: { t: 'T', ct: 'CT' } satisfies Record<Team, string>,
  youAre: 'You',
  alive: 'alive',
  frozenTitle: 'Frozen',
  frozenHint: 'Ts are getting away',
  decoyFrozen: 'Frozen',
  immune: 'Knife immune',
  seconds: 's',
  spectating: 'Spectating. Free camera until the next round (WASD fly, Ctrl down, Shift slow)',
  tKnifeHint: 'Run. Ts cannot stab. Flash (2) blinds CTs, freeze nade (3) stops them',
  ctKnifeHint: 'Chase and stab the Ts',
  killedBy: 'knifed',
  died: 'died',
  you: 'You',
  botName: 'Bot',
  result: {
    elimination: 'Counter-Terrorists win. Every T caught',
    timer: 'Terrorists win. Time ran out',
    ctsLeft: 'Terrorists win. No CTs left',
  } satisfies Record<RoundResult['reason'], string>,
  swapNote: 'Teams swap',
} as const;

export const HUD_TIMING = {
  killFeedLife: 6,
  killFeedMax: 5,
  /** Freeze countdown pulses this many times a second in its last seconds. */
  urgentBelow: 3,
  /** Decoy frost opacity: `base` when about to thaw, full at `fullAt` seconds left. */
  frost: { base: 0.45, fullAt: 3 },
  /** The round timer turns red at or below this many seconds. */
  timerLowBelow: 10,
} as const;

export const HUD_ROOT_ID = 'chasemod-hud';
