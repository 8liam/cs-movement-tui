// Renders the CS2 map from its spawn and prints ms/frame, then times the terminal blit.
import { performance } from 'node:perf_hooks';
import { createCanvas, createTestApp, drawCanvas, type Frame } from 'tui';
import { blitFramebuffer } from '../src/render/blit';
import type { Framebuffer, RenderScene } from '../src/render/render.types';
import { createSceneRenderer } from '../src/render/scene-renderer';
import { FOG, SKY, loadCs2Fixture } from '../tests/render/cs2-fixture';

const SIZES = [
  [160, 96],
  [240, 128],
] as const;
const WARMUP = 30;
const FRAMES = 240;
const BLIT_REPS = 200;

const fixture = loadCs2Fixture();
if (fixture) {
  const renderer = createSceneRenderer();
  const t0 = performance.now();
  const world = renderer.prepareWorld(fixture.brushes);
  console.log(`prepareWorld: ${fixture.brushes.length} brushes -> ${world.triangleCount} triangles in ${(performance.now() - t0).toFixed(0)} ms`);
  const scene: RenderScene = { world, boxes: [], sky: SKY, fog: FOG };

  let last: Framebuffer | null = null;
  for (const [w, h] of SIZES) {
    renderer.resize(w, h);
    for (let i = 0; i < WARMUP; i++) renderer.render(fixture.spawnCamera(i * 12, 0), scene);
    let total = 0;
    let worst = 0;
    for (let i = 0; i < FRAMES; i++) {
      // Sweep yaw through 360° and nod the pitch, so one lucky view doesn't decide the number.
      const camera = fixture.spawnCamera((i * 360) / FRAMES, Math.sin(i / 20) * 20);
      const start = performance.now();
      last = renderer.render(camera, scene);
      const ms = performance.now() - start;
      total += ms;
      if (ms > worst) worst = ms;
    }
    let overTotal = 0;
    let overWorst = 0;
    for (let i = 0; i < FRAMES; i++) {
      const start = performance.now();
      renderer.render(fixture.overviewCamera((i * 360) / FRAMES), scene);
      const ms = performance.now() - start;
      overTotal += ms;
      if (ms > overWorst) overWorst = ms;
    }
    const spawn = performance.now();
    renderer.render(fixture.spawnCamera(0, 0), scene);
    const spawnMs = performance.now() - spawn;
    console.log(
      `${w}x${h}: spawn sweep avg ${(total / FRAMES).toFixed(2)} ms/frame, worst ${worst.toFixed(2)} ms, spawn view ${spawnMs.toFixed(2)} ms; ` +
        `overview sweep avg ${(overTotal / FRAMES).toFixed(2)} ms, worst ${overWorst.toFixed(2)} ms`);
  }

  // Blit timing at the last size: drawShader (packed styles) vs createCanvas('blocks').
  const fb = last;
  if (fb) {
    const columns = fb.width;
    const rows = Math.ceil(fb.height / 2);
    const canvas = createCanvas('blocks');
    canvas.resize(columns, rows);
    let report = '';
    const view = (frame: Frame): void => {
      const rect = { x: 0, y: 0, columns, rows };
      const stylesBefore = frame.styles.foregrounds.length;
      let start = performance.now();
      for (let i = 0; i < BLIT_REPS; i++) blitFramebuffer(frame, rect, fb);
      const shaderMs = (performance.now() - start) / BLIT_REPS;
      const shaderStyles = frame.styles.foregrounds.length - stylesBefore;
      const canvasBefore = frame.styles.foregrounds.length;
      start = performance.now();
      for (let i = 0; i < BLIT_REPS; i++) {
        for (let y = 0; y < fb.height; y++)
          for (let x = 0; x < fb.width; x++) canvas.set(x, y, fb.color[y * fb.width + x] ?? 0);
        drawCanvas(frame, rect, canvas);
      }
      const canvasMs = (performance.now() - start) / BLIT_REPS;
      const canvasStyles = frame.styles.foregrounds.length - canvasBefore;
      report =
        `blit ${columns}x${rows} cells: drawShader ${shaderMs.toFixed(2)} ms (+${shaderStyles} styles), ` +
        `canvas ${canvasMs.toFixed(2)} ms (+${canvasStyles} styles)`;
    };
    createTestApp({ columns, rows, view });
    console.log(report);
  }
}
