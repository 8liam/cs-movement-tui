// Dev tool: runs the real game headless and writes the screen as HTML, so a
// frame can be looked at without a terminal. Usage:
//   npx tsx scripts/snapshot.ts <out.png> [map] [mode] [yaw] [seconds]
import '../src/storage/install-file-storage';
import sharp from 'sharp';
import { createTestApp } from 'tui';
import { APP_FPS } from '../src/app/app.config';
import { createGameApp } from '../src/app/game-app';
import { realDeps } from '../src/app/real-deps';
import type { MapId } from '../src/map/map.types';

const [out = 'snapshot.html', map = 'cs2', mode = 'sandbox', yawArg = '', secondsArg = '1'] = process.argv.slice(2);
const setup = mode === 'sandbox' ? ({ mode: 'sandbox' } as const) : ({ mode: 'match', team: mode === 'ct' ? 'ct' : 't', bots: 6 } as const);
const game = createGameApp(realDeps, { map: map as MapId, setup, autoStart: true }, { quit: () => undefined });
const columns = 160;
const rows = 50;
const app = createTestApp({ columns, rows, view: game.view, keys: game.keys, fps: APP_FPS, heldKeys: true, mouse: true });
for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 25));
const frames = Math.round(Number(secondsArg) * APP_FPS);
for (let i = 0; i < frames; i++) {
  app.advance(1000 / APP_FPS);
  if (i === 5 && yawArg !== '') {
    const session = game.state().session;
    if (session !== null) session.player.yaw = Number(yawArg);
  }
}
// Half-blocks: a cell is two pixels, fg on top and bg below. Text cells are
// drawn as their background so the HUD shows as blocks.
const hex = (c: unknown, fallback: number): number =>
  typeof c === 'string' && c.startsWith('#') ? Number.parseInt(c.slice(1), 16) : fallback;
const scale = 4;
const width = columns * scale;
const height = rows * 2 * scale;
const rgb = Buffer.alloc(width * height * 3);
for (let y = 0; y < rows; y++) {
  for (let x = 0; x < columns; x++) {
    const c = app.cell(x, y);
    const fg = hex(c.fg, 0xcccccc);
    const bg = hex(c.bg, 0x000000);
    const half = c.text === '\u2580';
    const blank = c.text === ' ' || c.text === '';
    const top = half ? fg : blank ? bg : fg;
    const bottom = half ? bg : blank ? bg : fg;
    for (let py = 0; py < 2 * scale; py++) {
      const color = py < scale ? top : bottom;
      for (let px = 0; px < scale; px++) {
        const i = (((y * 2 * scale + py) * width) + x * scale + px) * 3;
        rgb[i] = (color >> 16) & 255;
        rgb[i + 1] = (color >> 8) & 255;
        rgb[i + 2] = color & 255;
      }
    }
  }
}
await sharp(rgb, { raw: { width, height, channels: 3 } }).png().toFile(out);
game.dispose();
process.exit(0);
