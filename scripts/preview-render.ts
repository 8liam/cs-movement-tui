// Renders one frame from the CS2 spawn through blitFramebuffer + createTestApp and prints it
// as truecolor half-blocks. Usage: npx tsx scripts/preview-render.ts [yaw] [pitch] [out.ppm] [overview]
import { writeFileSync } from 'node:fs';
import { createTestApp, type Frame } from 'tui';
import { blitFramebuffer } from '../src/render/blit';
import { createSceneRenderer } from '../src/render/scene-renderer';
import { FOG, SKY, loadCs2Fixture } from '../tests/render/cs2-fixture';

const COLUMNS = 120;
const ROWS = 32;

function hex(color: string | number): [number, number, number] {
  const n = typeof color === 'string' && color.startsWith('#') ? Number.parseInt(color.slice(1), 16) : 0;
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

const fixture = loadCs2Fixture();
if (fixture) {
  const yaw = Number(process.argv[2] ?? 0);
  const pitch = Number(process.argv[3] ?? 0);
  const out = process.argv[4];
  const renderer = createSceneRenderer();
  renderer.resize(COLUMNS, ROWS * 2);
  const world = renderer.prepareWorld(fixture.brushes);
  const camera = process.argv[5] === 'overview' ? fixture.overviewCamera(yaw) : fixture.spawnCamera(yaw, pitch);
  const fb = renderer.render(camera, { world, boxes: [], sky: SKY, fog: FOG });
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
  console.log(`yaw ${yaw} pitch ${pitch}, ${world.triangleCount} triangles`);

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
