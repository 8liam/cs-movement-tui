// Trimmed from the web game's player-model types: only the team tag the
// chasemod config needs. The skinned rig itself is not ported.
export const TEAMS = ['T', 'CT'] as const;
export type Team = (typeof TEAMS)[number];
