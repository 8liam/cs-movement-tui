import { TEAMS, type Team } from '../gamemode';
import { MATCH_SETUP } from './chasemod.config';
import type { MatchSetup } from './chasemod.types';

export const DEFAULT_SETUP: MatchSetup = { mode: 'match', team: MATCH_SETUP.defaultTeam, bots: MATCH_SETUP.defaultBots };

export const clampBots = (n: number): number =>
  Math.min(MATCH_SETUP.maxBots, Math.max(MATCH_SETUP.minBots, Math.round(n)));

const isTeam = (v: unknown): v is Team => typeof v === 'string' && (TEAMS as readonly string[]).includes(v);

/** Narrow stored JSON to a setup; anything malformed falls back to the default. */
export function parseSetup(raw: unknown): MatchSetup {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_SETUP;
  const r = raw as Record<string, unknown>;
  if (r.mode === 'sandbox') return { mode: 'sandbox' };
  if (r.mode !== 'match') return DEFAULT_SETUP;
  const team = isTeam(r.team) ? r.team : MATCH_SETUP.defaultTeam;
  const bots = typeof r.bots === 'number' && Number.isFinite(r.bots) ? clampBots(r.bots) : MATCH_SETUP.defaultBots;
  return { mode: 'match', team, bots };
}

/** Saved menu choice; `?mode=sandbox` forces free roam for this page load. */
export function loadSetup(search: string): MatchSetup {
  const q = MATCH_SETUP.query;
  if (new URLSearchParams(search).get(q.key) === q.sandbox) return { mode: 'sandbox' };
  try {
    const text = localStorage.getItem(MATCH_SETUP.storageKey);
    return text === null ? DEFAULT_SETUP : parseSetup(JSON.parse(text));
  } catch {
    return DEFAULT_SETUP;
  }
}

export function saveSetup(setup: MatchSetup): void {
  try {
    localStorage.setItem(MATCH_SETUP.storageKey, JSON.stringify(setup));
  } catch {
    // Private mode or blocked storage: the choice lasts for this page only.
  }
}
