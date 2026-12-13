import type { PlayerView, Team } from '../gamemode';

/** Everything the chasemod HUD draws in one frame. */
export interface ChasemodHudModel {
  readonly view: PlayerView;
  /** Gamemode clock, for the absolute end times in the view. */
  readonly time: number;
  readonly alive: Readonly<Record<Team, number>>;
  /** Dead or joined mid-round: free camera until the next round. */
  readonly spectating: boolean;
}

export interface KillFeedLine {
  readonly attacker: string | null;
  readonly victim: string;
  readonly attackerTeam: Team | null;
  readonly victimTeam: Team;
}
