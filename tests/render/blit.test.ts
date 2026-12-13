import { createTestApp, type Frame } from 'tui';
import { describe, expect, it } from 'vitest';
import { blitFramebuffer } from '../../src/render/blit';
import type { Framebuffer } from '../../src/render/render.types';

describe('blitFramebuffer', () => {
  it('puts pixel (x, y) in cell (rect.x + x, rect.y + floor(y / 2)), upper as fg, lower as bg', () => {
    const w = 3;
    const h = 3; // odd: the last row's lower half has no pixel
    const color = new Uint32Array(w * h).fill(0x00ff00);
    color[0] = 0xff0000; // (0,0) upper of cell (0,0)
    color[w] = 0x0000ff; // (0,1) lower of cell (0,0)
    const fb: Framebuffer = { width: w, height: h, color, depth: new Float32Array(w * h) };
    let styleGrowth = -1;
    const app = createTestApp({
      columns: 10,
      rows: 5,
      view: (frame: Frame) => {
        const before = frame.styles.foregrounds.length;
        blitFramebuffer(frame, { x: 2, y: 1, columns: 8, rows: 4 }, fb);
        styleGrowth = frame.styles.foregrounds.length - before;
      },
    });
    const cell = app.cell(2, 1);
    expect(cell.text).toBe('▀');
    expect(String(cell.fg).toLowerCase()).toBe('#ff0000');
    expect(String(cell.bg).toLowerCase()).toBe('#0000ff');
    expect(app.cell(2 + w - 1, 2).text).toBe('▀');
    // Nothing drawn past the framebuffer's width or its last cell row.
    expect(app.cell(2 + w, 1).text).not.toBe('▀');
    expect(app.cell(2, 1 + Math.ceil(h / 2)).text).not.toBe('▀');
    expect(styleGrowth).toBe(0);
  });
});
