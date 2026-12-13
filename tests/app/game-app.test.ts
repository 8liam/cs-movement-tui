import { beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from 'tui';
import { APP_FPS } from '../../src/app/app.config';
import { createGameApp } from '../../src/app/game-app';
import { FileStorage, installStorage } from '../../src/storage/file-storage';
import { fakeDeps, flushPromises } from './fakes';

const FRAME_MS = 1000 / APP_FPS;
// Kitty keyboard protocol: CSI code u is a press, CSI code;1:3 u a release.
const kittyPress = (code: number): string => `\x1b[${code}u`;
const kittyRelease = (code: number): string => `\x1b[${code};1:3u`;
const KEY_W = 119;
const KEY_X = 120;

function setup(quit: () => void = () => undefined) {
  const game = createGameApp(fakeDeps(), {}, { quit });
  const app = createTestApp({ columns: 100, rows: 30, view: game.view, keys: game.keys, fps: APP_FPS, heldKeys: true, mouse: true });
  return { game, app };
}

async function startSandbox(app: ReturnType<typeof setup>['app'], game: ReturnType<typeof setup>['game']): Promise<void> {
  const freeRoam = app.find('Free roam');
  expect(freeRoam).not.toBeNull();
  if (freeRoam === null) return;
  app.click(freeRoam.x, freeRoam.y);
  expect(game.state().setup).toEqual({ mode: 'sandbox' });
  expect(app.focus('home-play')).toBe(true);
  app.press('enter');
  await flushPromises();
  app.advance(FRAME_MS);
  expect(game.state().menuOpen).toBe(false);
  expect(game.state().session).not.toBeNull();
}

describe('game app', () => {
  beforeEach(() => {
    installStorage(new FileStorage(null));
  });

  it('opens on the home menu', () => {
    const { app, game } = setup();
    expect(game.state().menuOpen).toBe(true);
    expect(app.screen().join('\n')).toContain('Play');
  });

  it('starts sandbox from the menu and moves forward while W is held for 1 s', async () => {
    const { app, game } = setup();
    await startSandbox(app, game);
    const session = game.state().session;
    if (session === null) throw new Error('no session');

    // Let the player land on the floor first.
    for (let i = 0; i < APP_FPS / 2; i++) app.advance(FRAME_MS);
    const start = { x: session.player.origin.x, z: session.player.origin.z };

    // A release of another key tells tui the terminal reports releases, so W stays held until released.
    app.input(kittyRelease(KEY_X));
    app.input(kittyPress(KEY_W));
    for (let i = 0; i < APP_FPS; i++) app.advance(FRAME_MS);
    app.input(kittyRelease(KEY_W));

    const moved = Math.hypot(session.player.origin.x - start.x, session.player.origin.z - start.z);
    expect(moved).toBeGreaterThan(100);
    // Yaw 0 looks down -Z.
    expect(session.player.origin.z).toBeLessThan(start.z);
  });

  it('opens the pause menu on Esc and resumes on Esc', async () => {
    const { app, game } = setup();
    await startSandbox(app, game);
    app.press('escape');
    app.advance(FRAME_MS);
    expect(game.state().menuOpen).toBe(true);
    expect(app.screen().join('\n')).toContain('Resume');
    app.press('escape');
    app.advance(FRAME_MS);
    expect(game.state().menuOpen).toBe(false);
  });

  it('respawns on R in free roam', async () => {
    const { app, game } = setup();
    await startSandbox(app, game);
    const session = game.state().session;
    if (session === null) throw new Error('no session');
    session.player.origin.x = 500;
    session.player.currPos.x = 500;
    session.health = 10;
    app.press('r');
    app.advance(FRAME_MS);
    expect(session.health).toBe(100);
    expect(Math.abs(session.player.origin.x)).toBeLessThan(1);
  });

  it('quits on Ctrl+C', () => {
    let quit = 0;
    const { app } = setup(() => quit++);
    app.press('ctrl+c');
    expect(quit).toBe(1);
  });

  it('opens settings and applies a change live', async () => {
    const { app, game } = setup();
    expect(app.focus('home-settings')).toBe(true);
    app.press('enter');
    app.advance(FRAME_MS);
    expect(game.state().settingsOpen).toBe(true);
    expect(app.screen().join('\n')).toContain('Sensitivity');
    const before = game.state().settings.movement.sensitivity;
    expect(app.focus('setting-sensitivity')).toBe(true);
    app.press('right');
    app.advance(FRAME_MS);
    expect(game.state().settings.movement.sensitivity).toBeGreaterThan(before);
    expect(localStorage.getItem('hns-movement-sandbox.settings.v2')).toContain('"sensitivity"');
  });
});
