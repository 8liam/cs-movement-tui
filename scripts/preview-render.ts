// Renders one frame from the CS2 spawn through blitFramebuffer + createTestApp and prints it
// as truecolor half-blocks. Usage: npx tsx scripts/preview-render.ts [yaw] [pitch] [out.ppm] [overview] [--textured]
// --textured draws the baked textured mesh (terminal-mesh.bin) instead of the collision brushes.
import { writeFileSync } from 'node:fs';
import { createTestApp, type Frame } from 'tui';
import { CS2_MAP } from '../src/map/cs2/cs2.config';
import { loadMapMesh } from '../src/map-mesh/load-map-mesh';
import { blitFramebuffer } from '../src/render/blit';
import type { PreparedWorld, RenderScene } from '../src/render/render.types';
import { createSceneRenderer, prepareTexturedWorld } from '../src/render/scene-renderer';
import { FOG, SKY, loadCs2Fixture } from '../tests/render/cs2-fixture';

const COLUMNS = 120;
const ROWS = 32;
const TEXTURED_FLAG = '--textured';
const TEXTURED_MESH_PATH = new URL('../maps/jukecity-cs2/terminal-mesh.bin', import.meta.url);

function hex(color: string | number): [number, number, number] {
  const n = typeof color === 'string' && color.startsWith('#') ? Number.parseInt(color.slice(1), 16) : 0;
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

const fixture = loadCs2Fixture();
if (fixture) {
  const textured = process.argv.includes(TEXTURED_FLAG);
  const args = process.argv.slice(2).filter((arg) => arg !== TEXTURED_FLAG);
  const yaw = Number(args[0] ?? 0);
  const pitch = Number(args[1] ?? 0);
  const out = args[2];
  const renderer = createSceneRenderer();
  renderer.resize(COLUMNS, ROWS * 2);
  const world: PreparedWorld = textured
    ? prepareTexturedWorld(await loadMapMesh(TEXTURED_MESH_PATH.pathname))
    : renderer.prepareWorld(fixture.brushes);
  const scene: RenderScene = textured
    ? { world, boxes: [], sky: CS2_MAP.sky, fog: { ...FOG, color: CS2_MAP.sky } }
    : { world, boxes: [], sky: SKY, fog: FOG };
  const camera = args[3] === 'overview' ? fixture.overviewCamera(yaw) : fixture.spawnCamera(yaw, pitch);
  const fb = renderer.render(camera, scene);
  const app = createTestApp({ columns: COLUMNS, rows: ROWS, view: (frame: Frame) => blitFramebuffer(frame, frame.rect, fb) });

  let text = '';
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLUMNS; x++) {
      const cell = app.cell(x, y);
      const [fr, fg, fbl] = hex(cell.fg);
      const [br, bg, bb] = hex(cell.bg);
      text += `\x1b[38;2;${fr};${fg};${fbl}m\x1b[48;2;${br};${bg};${bb}m${cell.text || ' '}`;
    }
    text += '\x1b[0m\n';
  }
  process.stdout.write(text);
  console.log(`yaw ${yaw} pitch ${pitch}, ${world.triangleCount} triangles${textured ? ', textured' : ''}`);

  if (out) {
    const header = Buffer.from(`P6\n${fb.width} ${fb.height}\n255\n`);
    const body = Buffer.alloc(fb.width * fb.height * 3);
    fb.color.forEach((c, i) => {
      body[i * 3] = (c >> 16) & 0xff;
      body[i * 3 + 1] = (c >> 8) & 0xff;
      body[i * 3 + 2] = c & 0xff;
    });
    writeFileSync(out, Buffer.concat([header, body]));
  }
}
