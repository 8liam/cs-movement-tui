import { describe, expect, it } from 'vitest';
import type { Key } from 'tui';
import { InputController } from '../../src/input/input-controller';
import { LOOK_SPEED, MOUSE_LOOK } from '../../src/input/input.config';
import type { HeldFn } from '../../src/input/input.types';

const key = (base: string, over: Partial<Key> = {}): Key => ({
  name: 'char',
  text: base.length === 1 ? base : '',
  base,
  ctrl: false,
  alt: false,
  shift: false,
  event: 'press',
  alone: true,
  ...over,
});
const mouse = (action: NonNullable<Key['mouse']>['action'], x: number, y: number, button: NonNullable<Key['mouse']>['button'] = 'none'): Key =>
  key('mouse', { name: 'mouse', text: '', mouse: { action, button, x, y } });
const heldOf = (...keys: string[]): HeldFn => (k) => keys.includes(k);
const LOOK = { sensitivity: 1, mYaw: 0.022, mouseScale: 1 };

describe('InputController', () => {
  it('maps WASD, C crouch and Shift walk from held keys', () => {
    const input = new InputController(() => 'move');
    expect(input.move(heldOf('w', 'a', 'c', 'shift'), 0)).toEqual({ forward: true, back: false, left: true, right: false, duck: true, walk: true });
    expect(input.move(heldOf('ctrl'), 0).duck).toBe(true);
  });

  it('walks on a shifted letter when the terminal never reports Shift alone', () => {
    const input = new InputController(() => 'move');
    input.handleKey(key('w', { text: 'W' }), 1000);
    expect(input.move(heldOf('w'), 1100).walk).toBe(true);
    expect(input.move(heldOf('w'), 2000).walk).toBe(false);
  });

  it('gives one tick of +jump per press, ignoring kitty repeats, and holds only with autobhop', () => {
    const input = new InputController(() => 'move');
    input.handleKey(key('space'), 0);
    input.handleKey(key('space', { event: 'repeat' }), 10);
    const held = heldOf('space');
    expect(input.jumpForTick(held, false)).toBe(true);
    expect(input.jumpForTick(held, false)).toBe(false);
    expect(input.jumpForTick(held, true)).toBe(true);
  });

  it('turns with arrows at cl_yawspeed / cl_pitchspeed and clamps pitch', () => {
    const input = new InputController(() => 'move');
    const view = { yaw: 0, pitch: 0 };
    input.look(view, heldOf('left', 'up'), 0.2, LOOK);
    expect(view.yaw).toBeCloseTo(LOOK_SPEED.yaw * 0.2);
    expect(view.pitch).toBeCloseTo(LOOK_SPEED.pitch * 0.2);
    input.look(view, heldOf('up'), 10, LOOK);
    expect(view.pitch).toBe(89);
  });

  it('turns by the pointer cell delta × sensitivity, only while dragging in drag mode', () => {
    let mode: 'move' | 'drag' = 'move';
    const input = new InputController(() => mode);
    const view = { yaw: 0, pitch: 0 };
    input.handleKey(mouse('move', 10, 10), 0);
    input.handleKey(mouse('move', 12, 10), 0);
    input.look(view, heldOf(), 0, LOOK);
    expect(view.yaw).toBeCloseTo(-2 * MOUSE_LOOK.countsPerColumn * LOOK.sensitivity * LOOK.mYaw);

    mode = 'drag';
    const before = view.yaw;
    input.handleKey(mouse('move', 20, 10), 0);
    input.look(view, heldOf(), 0, LOOK);
    expect(view.yaw).toBe(before);
    input.handleKey(mouse('drag', 21, 11), 0);
    input.look(view, heldOf(), 0, LOOK);
    expect(view.yaw).toBeLessThan(before);
    expect(view.pitch).toBeLessThan(0);
  });

  it('maps mouse buttons, slots, inspect, wheel, respawn, Esc and Ctrl+C', () => {
    const input = new InputController(() => 'move');
    expect(input.handleKey(mouse('press', 0, 0, 'left'), 0)).toEqual({ type: 'item', input: { type: 'primaryDown' } });
    // A release reported as button "none" still ends the held button.
    expect(input.handleKey(mouse('release', 0, 0), 0)).toEqual({ type: 'item', input: { type: 'primaryUp' } });
    expect(input.handleKey(mouse('press', 0, 0, 'right'), 0)).toEqual({ type: 'item', input: { type: 'secondaryDown' } });
    expect(input.handleKey(mouse('scroll-down', 0, 0), 0)).toEqual({ type: 'item', input: { type: 'cycle', dir: 1 } });
    expect(input.handleKey(key('2'), 0)).toEqual({ type: 'item', input: { type: 'select', item: 'flashbang' } });
    expect(input.handleKey(key('4'), 0)).toBeNull();
    expect(input.handleKey(key('f'), 0)).toEqual({ type: 'item', input: { type: 'inspect' } });
    expect(input.handleKey(key('f', { event: 'repeat' }), 0)).toBeNull();
    expect(input.handleKey(key('r'), 0)).toEqual({ type: 'respawn' });
    expect(input.handleKey(key('escape', { name: 'escape', text: '' }), 0)).toEqual({ type: 'menu' });
    expect(input.handleKey(key('c', { ctrl: true }), 0)).toEqual({ type: 'quit' });
  });

  it('turns keyboard attack binds into down/up edges', () => {
    const input = new InputController(() => 'move');
    expect(input.attackKeys(heldOf('e'))).toEqual([{ type: 'primaryDown' }]);
    expect(input.attackKeys(heldOf('e'))).toEqual([]);
    expect(input.attackKeys(heldOf())).toEqual([{ type: 'primaryUp' }]);
  });
});

describe('pointer lock look', () => {
  it('turns like the web game: right is -yaw, down is -pitch', () => {
    const c = new InputController(() => 'lock');
    const target = { yaw: 0, pitch: 0 };
    c.addPointerDelta(10, 5);
    c.look(target, () => false, 0.016, { sensitivity: 1, mYaw: 0.022, mouseScale: 1 });
    expect(target.yaw).toBeCloseTo(-0.22);
    expect(target.pitch).toBeCloseTo(-0.11);
  });
});
