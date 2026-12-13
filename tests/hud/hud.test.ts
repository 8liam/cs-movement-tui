import { DEFAULT_SETTINGS } from '@unsurf/cs-movement';
import { describe, expect, it } from 'vitest';
import { createTestApp } from 'tui';
import { drawCrosshair } from '../../src/hud/crosshair/crosshair.component';
import { DamageIndicator } from '../../src/hud/damage/damage.model';
import { FpsMeter } from '../../src/hud/fps/fps.model';
import { drawHealth } from '../../src/hud/health/health.component';
import { mixRgb, parseHexColor } from '../../src/hud/hud-draw';
import { drawInventory } from '../../src/hud/inventory/inventory.component';
import { applyScreenFx } from '../../src/hud/screen-fx/screen-fx.component';
import { drawSpeedometer } from '../../src/hud/speedometer/speedometer.component';
import { PerfectHopFlash } from '../../src/hud/speedometer/speedometer.model';
import type { Framebuffer } from '../../src/render/render.types';
import { DAMAGE_ARC } from '../../src/ui/DamageHud.config';

const fb = (w: number, h: number, fill = 0): Framebuffer => {
  const color = new Uint32Array(w * h).fill(fill);
  return { width: w, height: h, color, depth: new Float32Array(w * h) };
};

describe('hud', () => {
  it('parses and mixes colours', () => {
    expect(parseHexColor('#00ff00')).toBe(0x00ff00);
    expect(parseHexColor('#fff')).toBe(0xffffff);
    expect(parseHexColor('green')).toBeNull();
    expect(mixRgb(0x000000, 0xffffff, 0.5)).toBe(0x808080);
  });

  it('draws the crosshair at the framebuffer centre in its colour, with a gap', () => {
    const target = fb(80, 48);
    const ch = { ...DEFAULT_SETTINGS.crosshair, color: '#ff0000', outline: false, dot: false, gap: 60, size: 60, tStyle: false };
    // Settings are 1080p CSS pixels: on a 48 px tall framebuffer, 60 scales to about 3.
    drawCrosshair(target, { visible: true, settings: ch });
    expect(target.color[24 * 80 + 40]).toBe(0);
    const right = [...Array(80).keys()].filter((x) => target.color[24 * 80 + x] === 0xff0000);
    expect(right.length).toBeGreaterThan(0);
    expect(Math.min(...right.filter((x) => x > 40))).toBeGreaterThan(41);
    // T-style drops the top arm.
    const t = fb(80, 48);
    drawCrosshair(t, { visible: true, settings: { ...ch, tStyle: true } });
    expect([...Array(24).keys()].some((y) => t.color[y * 80 + 40] === 0xff0000)).toBe(false);
  });

  it('whites out on flash and reddens edges on damage', () => {
    const a = fb(10, 10, 0x000000);
    applyScreenFx(a, { flash: 1, vignette: 0, blackout: false, frost: 0 });
    expect(a.color[0]).toBe(0xffffff);
    const b = fb(20, 20, 0x000000);
    applyScreenFx(b, { flash: 0, vignette: 1, blackout: false, frost: 0 });
    expect(b.color[0]).not.toBe(0);
    expect(b.color[10 * 20 + 10]).toBe(0);
    const c = fb(4, 4, 0x808080);
    applyScreenFx(c, { flash: 0, vignette: 0, blackout: true, frost: 1 });
    expect(c.color[5]).toBe(0);
  });

  it('decays the damage vignette and arcs, and points a fall arc down', () => {
    const d = new DamageIndicator();
    d.hit({ damage: 30, source: { kind: 'fall' } });
    d.update(0.01, { yaw: 0, position: { x: 0, z: 0 } });
    expect(d.vignette()).toBeGreaterThan(0);
    expect(d.arcs()[0]?.angle).toBe(180);
    d.update(DAMAGE_ARC.hold + DAMAGE_ARC.fade + 1, { yaw: 0, position: { x: 0, z: 0 } });
    expect(d.vignette()).toBe(0);
    expect(d.arcs()).toHaveLength(0);
  });

  it('flashes the speedometer only after a perfect jump', () => {
    const flash = new PerfectHopFlash(150);
    expect(flash.update({ onGround: true, velocity: { y: 0 }, lastHopQuality: 'perfect' }, 0)).toBe(false);
    expect(flash.update({ onGround: false, velocity: { y: 300 }, lastHopQuality: 'perfect' }, 10)).toBe(true);
    expect(flash.update({ onGround: false, velocity: { y: 200 }, lastHopQuality: 'perfect' }, 1000)).toBe(false);
  });

  it('averages fps over a window', () => {
    const m = new FpsMeter();
    let label = '';
    for (let t = 0; t <= 300; t += 10) label = m.update(10, t);
    expect(label).toContain('100 fps');
  });

  it('draws speed, takeoff, health and inventory text', () => {
    const app = createTestApp({
      columns: 60,
      rows: 20,
      view: (frame) => {
        drawSpeedometer(frame, frame.rect, { visible: true, speed: 287.4, takeoff: 250, perfect: false });
        drawHealth(frame, frame.rect, { visible: true, hp: 0, dead: true, hitAge: Infinity });
        drawInventory(frame, frame.rect, { visible: true, item: 'flashbang', loadout: { knifeAttacks: true, grenades: { flashbang: 2, decoy: 0 } } });
      },
    });
    const screen = app.screen().join('\n');
    expect(screen).toContain('287');
    expect(screen).toContain('(250)');
    expect(screen).toContain('You died. Press R to respawn');
    expect(screen).toContain('Flash');
    expect(screen).toContain('●●');
    expect(screen).not.toContain('Freeze');
  });
});
