// --map, --mode and --bots. Narrowed by hand: the project has no zod.
import { parseArgs } from 'node:util';
import { clampBots } from '../chasemod/match-setup';
import { MATCH_SETUP } from '../chasemod/chasemod.config';
import type { MatchSetup } from '../chasemod/chasemod.types';
import { CLI_FLAGS, CLI_MODES } from './cli-args.config';
import type { LaunchOptions } from './app.types';
import { isMapId } from './game-settings';

export class CliError extends Error {}

const isMode = (v: string): v is (typeof CLI_MODES)[number] => (CLI_MODES as readonly string[]).includes(v);

/** Parses argv (without node and the script). Any flag given starts play at once. Throws CliError on bad input. */
export function parseCliArgs(argv: readonly string[]): LaunchOptions {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      [CLI_FLAGS.map]: { type: 'string' },
      [CLI_FLAGS.mode]: { type: 'string' },
      [CLI_FLAGS.bots]: { type: 'string' },
    },
    strict: true,
    allowPositionals: false,
  });
  const mapArg = values[CLI_FLAGS.map];
  const modeArg = values[CLI_FLAGS.mode];
  const botsArg = values[CLI_FLAGS.bots];

  if (mapArg !== undefined && !isMapId(mapArg)) throw new CliError(`unknown map "${mapArg}"`);
  if (modeArg !== undefined && !isMode(modeArg)) throw new CliError(`--${CLI_FLAGS.mode} must be one of ${CLI_MODES.join(', ')}`);
  const bots = botsArg === undefined ? undefined : Number(botsArg);
  if (bots !== undefined && !Number.isFinite(bots)) throw new CliError(`--${CLI_FLAGS.bots} must be a number`);

  let setup: MatchSetup | undefined;
  if (modeArg === 'sandbox') setup = { mode: 'sandbox' };
  else if (modeArg !== undefined) setup = { mode: 'match', team: modeArg, bots: clampBots(bots ?? MATCH_SETUP.defaultBots) };
  else if (bots !== undefined) setup = { mode: 'match', team: MATCH_SETUP.defaultTeam, bots: clampBots(bots) };

  const autoStart = mapArg !== undefined || setup !== undefined;
  return {
    ...(mapArg !== undefined ? { map: mapArg } : {}),
    ...(setup !== undefined ? { setup } : {}),
    autoStart,
  };
}
