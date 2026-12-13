// Terminal keys and mouse to PlayerController input, view angles and item
// actions. Held state comes from tui's frame.held; one-shot events from keys().

import { PITCH_CLAMP } from '@unsurf/cs-movement';
import { matchesShortcut, type Key } from 'tui';
import { SLOT_ORDER } from '../viewmodel/Viewmodel.config';
import type { ItemInput } from '../viewmodel/Viewmodel.types';
import {
  ACTION_BINDS,
  LOOK_BINDS,
  LOOK_SPEED,
  MOUSE_LOOK,
  MOVE_BINDS,
  QUIT_SHORTCUT,
  SHIFT_FALLBACK_MS,
  WHEEL_ACTION,
  type MouseMode,
  type WheelAction,
} from './input.config';
import type { GameAction, HeldFn, LookSettings, LookTarget, MoveInput } from './input.types';

type Button = 'primary' | 'secondary';

const anyHeld = (held: HeldFn, keys: readonly string[]): boolean => keys.some((k) => held(k));

const isUpperLetter = (text: string): boolean => text.length === 1 && text !== text.toLowerCase();

const MOVE_LETTERS: readonly string[] = [...MOVE_BINDS.forward, ...MOVE_BINDS.back, ...MOVE_BINDS.left, ...MOVE_BINDS.right];

export class InputController {
  /** Jump presses not yet seen by a tick: each one is +jump for exactly one tick. */
  private jumpPulses = 0;
  /** Mouse cells moved since the last frame. */
  private mouseDx = 0;
  private mouseDy = 0;
  /** Screen points from the pointer-lock helper since the last frame. */
  private lockDx = 0;
  private lockDy = 0;
  private pointer: { x: number; y: number } | null = null;
  /** Which mouse button holds which attack, so a release reported as button "none" still ends it. */
  private readonly mouseHeld = new Set<Button>();
  private readonly keyHeld = new Set<Button>();
  /** When a shifted movement letter last arrived, for terminals that never report Shift alone. */
  private shiftSeenAt = Number.NEGATIVE_INFINITY;

  /** `mouseMode` is read on every pointer event, so a settings change applies at once. */
  constructor(
    private readonly mouseMode: () => MouseMode,
    private readonly wheel: WheelAction = WHEEL_ACTION,
  ) {}

  /** A key or mouse event no menu part took. `now` is in ms. Returns what it asks of the game, if anything. */
  handleKey(key: Key, now: number): GameAction | null {
    if (matchesShortcut(key, QUIT_SHORTCUT)) return { type: 'quit' };
    if (key.name === 'mouse' && key.mouse !== undefined) return this.handleMouse(key.mouse);
    if (key.name === ACTION_BINDS.menu) return { type: 'menu' };

    if (isUpperLetter(key.text) && MOVE_LETTERS.includes(key.base)) this.shiftSeenAt = now;
    // Terminals without the kitty protocol send auto-repeat as plain presses: each is a fresh +jump.
    // With it, a repeat is the same press still held, which must not re-jump.
    if (MOVE_BINDS.jump.some((k) => k === key.base)) {
      if (key.event === 'press') this.jumpPulses++;
      return null;
    }
    if (key.event === 'repeat' || key.ctrl || key.alt) return null;

    const slot = ACTION_BINDS.slots.findIndex((k) => k === key.base);
    if (slot >= 0) {
      const item = SLOT_ORDER[slot];
      return item === undefined ? null : { type: 'item', input: { type: 'select', item } };
    }
    if (key.base === ACTION_BINDS.inspect) return { type: 'item', input: { type: 'inspect' } };
    if (key.base === ACTION_BINDS.respawn) return { type: 'respawn' };
    return null;
  }

  /** Movement keys as PlayerController.input fields, read from what is held now. */
  move(held: HeldFn, now: number): MoveInput {
    const shiftAlone = anyHeld(held, MOVE_BINDS.walk);
    return {
      forward: anyHeld(held, MOVE_BINDS.forward),
      back: anyHeld(held, MOVE_BINDS.back),
      left: anyHeld(held, MOVE_BINDS.left),
      right: anyHeld(held, MOVE_BINDS.right),
      duck: anyHeld(held, MOVE_BINDS.duck),
      walk: shiftAlone || now - this.shiftSeenAt < SHIFT_FALLBACK_MS,
    };
  }

  /**
   * +jump for one tick. A queued press counts once; holding Space counts every
   * tick only with autobhop, so a manual hop still needs a fresh press per landing.
   */
  jumpForTick(held: HeldFn, autobhop: boolean): boolean {
    const pulse = this.jumpPulses > 0;
    if (pulse) this.jumpPulses--;
    return pulse || (autobhop && anyHeld(held, MOVE_BINDS.jump));
  }

  /** Mouse motion from the pointer-lock helper, in screen points. */
  addPointerDelta(dx: number, dy: number): void {
    this.lockDx += dx;
    this.lockDy += dy;
  }

  /** Turns the view by arrow keys and the mouse cells moved since the last call. Clamps pitch. */
  look(target: LookTarget, held: HeldFn, dt: number, settings: LookSettings): void {
    const turn = (held(LOOK_BINDS.left) ? 1 : 0) - (held(LOOK_BINDS.right) ? 1 : 0);
    const tilt = (held(LOOK_BINDS.up) ? 1 : 0) - (held(LOOK_BINDS.down) ? 1 : 0);
    target.yaw += turn * LOOK_SPEED.yaw * dt;
    target.pitch += tilt * LOOK_SPEED.pitch * dt;

    const sens = settings.sensitivity * settings.mYaw * settings.mouseScale;
    target.yaw -= this.mouseDx * MOUSE_LOOK.countsPerColumn * sens;
    target.pitch -= this.mouseDy * MOUSE_LOOK.countsPerRow * sens;
    target.yaw -= this.lockDx * MOUSE_LOOK.countsPerPoint * sens;
    target.pitch -= this.lockDy * MOUSE_LOOK.countsPerPoint * sens;
    this.mouseDx = 0;
    this.mouseDy = 0;
    this.lockDx = 0;
    this.lockDy = 0;
    target.pitch = Math.max(-PITCH_CLAMP, Math.min(PITCH_CLAMP, target.pitch));
  }

  /** Keyboard attack binds have no release event, so their edges come from held() each frame. */
  attackKeys(held: HeldFn): ItemInput[] {
    const out: ItemInput[] = [];
    this.edge(held(ACTION_BINDS.primary), 'primary', out);
    this.edge(held(ACTION_BINDS.secondary), 'secondary', out);
    return out;
  }

  /** Forget held buttons, queued jumps and mouse motion: the menu opened or the game restarted. */
  reset(): ItemInput[] {
    this.jumpPulses = 0;
    this.mouseDx = 0;
    this.mouseDy = 0;
    this.lockDx = 0;
    this.lockDy = 0;
    this.pointer = null;
    this.mouseHeld.clear();
    this.keyHeld.clear();
    this.shiftSeenAt = Number.NEGATIVE_INFINITY;
    return [{ type: 'releaseButtons' }];
  }

  private edge(down: boolean, button: Button, out: ItemInput[]): void {
    const was = this.keyHeld.has(button);
    if (down === was) return;
    if (down) this.keyHeld.add(button);
    else this.keyHeld.delete(button);
    out.push(pressOf(button, down));
  }

  private handleMouse(m: NonNullable<Key['mouse']>): GameAction | null {
    const last = this.pointer;
    this.pointer = { x: m.x, y: m.y };
    switch (m.action) {
      case 'move':
      case 'drag': {
        const mode = this.mouseMode();
        const counts = mode === 'move' || (mode === 'drag' && m.action === 'drag');
        if (counts && last !== null) {
          this.mouseDx += m.x - last.x;
          this.mouseDy += m.y - last.y;
        }
        return null;
      }
      case 'press': {
        const button = buttonOf(m.button);
        if (button === null) return null;
        this.mouseHeld.add(button);
        return { type: 'item', input: pressOf(button, true) };
      }
      case 'release': {
        // Some terminals report every release as button "none": end whichever is held.
        const button = buttonOf(m.button) ?? [...this.mouseHeld][0] ?? null;
        if (button === null || !this.mouseHeld.delete(button)) return null;
        return { type: 'item', input: pressOf(button, false) };
      }
      case 'scroll-up':
      case 'scroll-down': {
        if (this.wheel === 'jump') {
          this.jumpPulses++;
          return null;
        }
        return { type: 'item', input: { type: 'cycle', dir: m.action === 'scroll-up' ? -1 : 1 } };
      }
      default:
        return null;
    }
  }
}

function buttonOf(button: string): Button | null {
  if (button === 'left') return 'primary';
  if (button === 'right') return 'secondary';
  return null;
}

function pressOf(button: Button, down: boolean): ItemInput {
  if (button === 'primary') return down ? { type: 'primaryDown' } : { type: 'primaryUp' };
  return down ? { type: 'secondaryDown' } : { type: 'secondaryUp' };
}
