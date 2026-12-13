// A grenade only leaves the hand on primaryUp, so every way the terminal can
// press and release the attack has to reach the viewmodel as both edges.
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from 'tui';
import { APP_FPS } from '../../src/app/app.config';
import { createGameApp } from '../../src/app/game-app';
import { realDeps } from '../../src/app/real-deps';
import { FileStorage, installStorage } from '../../src/storage/file-storage';
import { flushPromises } from './fakes';

const FRAME_MS = 1000 / APP_FPS;
const KEY_E = 101;
const KEY_X = 120;

async function sandboxWithFlash() {
  const game = createGameApp(realDeps, { map: 'legacy', setup: { mode: 'sandbox' }, autoStart: true }, { quit: () => undefined });
  const app = createTestApp({ columns: 100, rows: 30, view: game.view, keys: game.keys, fps: APP_FPS, heldKeys: true, mouse: true });
  for (let i = 0; i < 10; i++) await flushPromises();
  app.advance(FRAME_MS);
  const session = game.state().session;
  if (session === null) throw new Error('no session');
  const thrown: string[] = [];
  session.viewmodel.onThrow((kind) => thrown.push(kind));
  app.press('2');
  advance(app, 1.5);
  expect(session.viewmodel.item).toBe('flashbang');
  return { app, thrown };
}

function advance(app: ReturnType<typeof createTestApp>, seconds: number): void {
  for (let i = 0; i < seconds * APP_FPS; i++) app.advance(FRAME_MS);
}

describe('grenade throw input', () => {
  beforeEach(() => installStorage(new FileStorage(null)));

  it('throws on a mouse press and release', async () => {
    const { app, thrown } = await sandboxWithFlash();
    app.input('\x1b[<0;50;20M');
    advance(app, 0.5);
    app.input('\x1b[<0;50;20m');
    advance(app, 1.5);
    expect(thrown).toEqual(['flashbang']);
  });

  it('throws on a kitty press and release of E', async () => {
    const { app, thrown } = await sandboxWithFlash();
    app.input(`\x1b[${KEY_X};1:3u`);
    app.input(`\x1b[${KEY_E}u`);
    advance(app, 0.5);
    app.input(`\x1b[${KEY_E};1:3u`);
    advance(app, 1.5);
    expect(thrown).toEqual(['flashbang']);
  });

  it('throws on a plain E tap in a terminal without key releases', async () => {
    const { app, thrown } = await sandboxWithFlash();
    app.input('e');
    advance(app, 2);
    expect(thrown).toEqual(['flashbang']);
  });
});
