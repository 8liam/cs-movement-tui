import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSettings, saveSettings } from '@unsurf/cs-movement';
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUI_SETTINGS } from '../../src/app/app.config';
import { parseCliArgs } from '../../src/app/cli-args';
import { parseTuiSettings } from '../../src/app/game-settings';
import { FileStorage, installStorage, resolveStoragePath } from '../../src/storage/file-storage';

describe('file storage', () => {
  it('persists library settings to the file and reads them back', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'cs-tui-')), 'nested', 'storage.json');
    installStorage(new FileStorage(path));
    const s = loadSettings();
    s.sensitivity = 3.5;
    saveSettings(s);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toHaveProperty(['hns-movement-sandbox.settings.v2']);
    installStorage(new FileStorage(path));
    expect(loadSettings().sensitivity).toBe(3.5);
  });

  it('resolves the path from the env override, then XDG, then ~/.config', () => {
    expect(resolveStoragePath({ CS_TUI_STORAGE: '/x/s.json' })).toBe('/x/s.json');
    expect(resolveStoragePath({ XDG_CONFIG_HOME: '/cfg' })).toBe('/cfg/cs-movement-tui/storage.json');
    expect(resolveStoragePath({})).toMatch(/\.config\/cs-movement-tui\/storage\.json$/);
  });
});

describe('terminal settings and CLI', () => {
  it('drops bad stored fields', () => {
    expect(parseTuiSettings({ renderScale: 9, mouseMode: 'drag', map: 'nope' })).toEqual({ ...DEFAULT_TUI_SETTINGS, mouseMode: 'drag' });
  });

  it('parses --map, --mode and --bots', () => {
    expect(parseCliArgs([])).toEqual({ autoStart: false });
    expect(parseCliArgs(['--map', 'cs2', '--mode', 'ct', '--bots', '99'])).toEqual({ map: 'cs2', setup: { mode: 'match', team: 'ct', bots: 9 }, autoStart: true });
    expect(parseCliArgs(['--mode', 'sandbox'])).toEqual({ setup: { mode: 'sandbox' }, autoStart: true });
    expect(() => parseCliArgs(['--mode', 'x'])).toThrow();
  });
});
