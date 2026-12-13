// Spawns the Swift pointer-lock helper (macOS) and collects its mouse deltas.
// Build or launch failures leave `available` false; the game then uses the
// terminal's pointer cells for look instead.
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POINTER_LOCK } from './pointer-lock.config';
import type { PointerLockPort } from './pointer-lock.types';

function run(command: string, args: readonly string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'ignore' });
    child.on('error', () => resolve(false));
    child.on('exit', (code) => resolve(code === 0));
  });
}

async function buildHelper(): Promise<string | null> {
  const source = fileURLToPath(new URL(`./${POINTER_LOCK.source}`, import.meta.url));
  const hash = createHash('sha1').update(readFileSync(source)).digest('hex').slice(0, POINTER_LOCK.hashLength);
  const dir = join(homedir(), ...POINTER_LOCK.cacheDir);
  const binary = join(dir, `${POINTER_LOCK.binaryPrefix}${hash}`);
  if (existsSync(binary)) return binary;
  mkdirSync(dir, { recursive: true });
  const built = await run(POINTER_LOCK.compiler, [...POINTER_LOCK.compilerArgs, source, '-o', binary]);
  return built && existsSync(binary) ? binary : null;
}

export function createPointerLock(): PointerLockPort {
  let child: ChildProcessByStdio<Writable, Readable, null> | null = null;
  let disposed = false;
  let locked = false;
  let dx = 0;
  let dy = 0;
  let pending = '';

  const send = (text: string): void => {
    if (child !== null && child.stdin.writable) child.stdin.write(text);
  };

  if (process.platform === POINTER_LOCK.platform) {
    void buildHelper().then((binary) => {
      if (binary === null || disposed) return;
      const proc = spawn(binary, [], { stdio: ['pipe', 'pipe', 'ignore'] });
      proc.on('error', () => (child = null));
      proc.on('exit', () => (child = null));
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (chunk: string) => {
        pending += chunk;
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines) {
          const [x, y] = line.split(' ').map(Number);
          if (x !== undefined && y !== undefined && Number.isFinite(x) && Number.isFinite(y)) {
            dx += x;
            dy += y;
          }
        }
      });
      child = proc;
      if (locked) send(POINTER_LOCK.commands.lock);
    });
  }

  return {
    get available() {
      return child !== null;
    },
    setLocked(next) {
      if (next === locked) return;
      locked = next;
      send(next ? POINTER_LOCK.commands.lock : POINTER_LOCK.commands.unlock);
      dx = 0;
      dy = 0;
    },
    takeDelta() {
      const out = { dx, dy };
      dx = 0;
      dy = 0;
      return out;
    },
    dispose() {
      disposed = true;
      send(POINTER_LOCK.commands.unlock);
      child?.stdin.end();
      child?.kill();
      child = null;
    },
  };
}
