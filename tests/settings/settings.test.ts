import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOT_STORAGE_KEY,
  DEFAULT_BOT_SETTINGS,
  HEALTH_SETTINGS_VERSION,
  HEALTH_STORAGE_KEY,
  loadBotSettings,
  loadHealthSettings,
  migrateHealthSettings,
  parseBotSettings,
  saveBotSettings,
  saveHealthSettings,
} from '../../src/settings/settings';

/** In-memory stand-in for the browser's localStorage. */
function fakeStorage(): Map<string, string> {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  });
  return items;
}

describe('health settings migration', () => {
  let items: Map<string, string>;
  beforeEach(() => {
    items = fakeStorage();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('drops a pre-version-2 fallDamageEnabled so the new default wins, then saves', () => {
    items.set(HEALTH_STORAGE_KEY, JSON.stringify({ fallDamageEnabled: false }));
    expect(loadHealthSettings().fallDamageEnabled).toBe(true);
    expect(JSON.parse(items.get(HEALTH_STORAGE_KEY) ?? 'null')).toEqual({ fallDamageEnabled: true, version: HEALTH_SETTINGS_VERSION });
  });

  it('keeps a choice saved at the current version', () => {
    saveHealthSettings({ fallDamageEnabled: false });
    expect(JSON.parse(items.get(HEALTH_STORAGE_KEY) ?? 'null')).toEqual({ fallDamageEnabled: false, version: HEALTH_SETTINGS_VERSION });
    expect(loadHealthSettings().fallDamageEnabled).toBe(false);
  });

  it('falls back to the defaults on junk', () => {
    expect(migrateHealthSettings('nope').fallDamageEnabled).toBe(true);
    expect(migrateHealthSettings({ version: HEALTH_SETTINGS_VERSION, fallDamageEnabled: 'no' }).fallDamageEnabled).toBe(true);
    items.set(HEALTH_STORAGE_KEY, '{broken');
    expect(loadHealthSettings().fallDamageEnabled).toBe(true);
  });
});

describe('bot settings', () => {
  let items: Map<string, string>;
  beforeEach(() => {
    items = fakeStorage();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults to normal and round-trips a choice', () => {
    expect(loadBotSettings()).toEqual(DEFAULT_BOT_SETTINGS);
    expect(DEFAULT_BOT_SETTINGS.difficulty).toBe('normal');
    saveBotSettings({ difficulty: 'hard' });
    expect(loadBotSettings().difficulty).toBe('hard');
  });

  it('rejects an unknown difficulty', () => {
    expect(parseBotSettings({ difficulty: 'insane' })).toEqual(DEFAULT_BOT_SETTINGS);
    items.set(BOT_STORAGE_KEY, JSON.stringify({ difficulty: 7 }));
    expect(loadBotSettings()).toEqual(DEFAULT_BOT_SETTINGS);
  });
});
