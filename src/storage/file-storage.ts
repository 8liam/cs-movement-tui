// A Web Storage implementation backed by one JSON file, so code written for
// the browser (loadSettings/saveSettings, src/settings) persists in Node.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { STORAGE_FILE } from './storage.config';

/** Storage file path: CS_TUI_STORAGE, else $XDG_CONFIG_HOME or ~/.config, plus cs-movement-tui/storage.json. */
export function resolveStoragePath(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env[STORAGE_FILE.env];
  if (explicit !== undefined && explicit !== '') return explicit;
  const root = env[STORAGE_FILE.xdgEnv] || join(homedir(), STORAGE_FILE.homeConfigDir);
  return join(root, STORAGE_FILE.appDir, STORAGE_FILE.fileName);
}

function readEntries(path: string): Map<string, string> {
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const entries = new Map<string, string>();
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return entries;
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === 'string') entries.set(key, value);
    }
    return entries;
  } catch {
    // Missing or corrupt file: start empty. The next write replaces it.
    return new Map();
  }
}

/** Storage over `path`. `path` null keeps everything in memory (tests). Writes are synchronous. */
export class FileStorage implements Storage {
  private readonly entries: Map<string, string>;

  constructor(private readonly path: string | null) {
    this.entries = path === null ? new Map() : readEntries(path);
  }

  get length(): number {
    return this.entries.size;
  }

  key(index: number): string | null {
    return [...this.entries.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.entries.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.entries.set(key, String(value));
    this.flush();
  }

  removeItem(key: string): void {
    if (this.entries.delete(key)) this.flush();
  }

  clear(): void {
    this.entries.clear();
    this.flush();
  }

  private flush(): void {
    if (this.path === null) return;
    mkdirSync(dirname(this.path), { recursive: true });
    const temp = this.path + STORAGE_FILE.tempSuffix;
    writeFileSync(temp, JSON.stringify(Object.fromEntries(this.entries), null, 2));
    renameSync(temp, this.path);
  }
}

/**
 * Puts `storage` on globalThis.localStorage. Node 26 ships its own getter for
 * it that warns, so this redefines the property rather than assigning.
 */
export function installStorage(storage: Storage): Storage {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true, enumerable: true });
  return storage;
}
