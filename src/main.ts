// Entry: `npm start` (tsx src/main.ts). The storage shim must load first so
// every settings read goes to ~/.config/cs-movement-tui/storage.json.
import './storage/install-file-storage';
import { runApp } from 'tui';
import { APP_FPS } from './app/app.config';
import { CliError, parseCliArgs } from './app/cli-args';
import { CLI_USAGE } from './app/cli-args.config';
import { createGameApp } from './app/game-app';
import type { LaunchOptions } from './app/app.types';
import { realDeps } from './app/real-deps';

function launchOptions(): LaunchOptions {
  try {
    return parseCliArgs(process.argv.slice(2));
  } catch (error) {
    const message = error instanceof CliError || error instanceof TypeError ? error.message : String(error);
    process.stderr.write(`${message}\n${CLI_USAGE}\n`);
    process.exit(2);
  }
}

const launch = launchOptions();
if (launch.map !== undefined && !realDeps.availableMaps().includes(launch.map)) {
  process.stderr.write(`map "${launch.map}" is not installed (available: ${realDeps.availableMaps().join(', ')})\n${CLI_USAGE}\n`);
  process.exit(2);
}
let stop: () => void = () => process.exit(0);
const game = createGameApp(realDeps, launch, { quit: () => stop() });
const app = runApp({ view: game.view, keys: game.keys, fps: APP_FPS, heldKeys: true, mouse: true });
stop = app.stop;
const code = await app.done();
game.dispose();
process.exit(code);
