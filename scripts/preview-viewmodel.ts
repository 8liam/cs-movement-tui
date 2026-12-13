// Draws each item into a small framebuffer over grey and prints it as ANSI
// half-blocks: idle, then mid-action (knife mid-slash; grenades have no
// slash, so they show the pin pull and the throw wind-up). Seeded, so the
// output repeats.
//   npx tsx scripts/preview-viewmodel.ts [team: t|ct]
import { createTerminalViewmodel } from '../src/viewmodel/terminal-viewmodel';
import { mulberry32 } from '../src/viewmodel/clip-select';
import { LIBRARY } from '../src/viewmodel/ViewmodelData';
import { PREVIEW } from '../src/viewmodel/terminal-viewmodel.config';
import { ITEM_KINDS, TEAMS, type ItemInput, type ItemKind, type Team } from '../src/viewmodel/Viewmodel.types';
import type { ViewmodelPort } from '../src/viewmodel/viewmodel-port.types';
import type { MotionPlayerState } from '../src/viewmodel/viewmodel-motion.types';
import type { Framebuffer } from '../src/render/render.types';


const STILL: MotionPlayerState = { velocity: { x: 0, y: 0, z: 0 }, onGround: true, duckFrac: 0, walking: false, yaw: 0, pitch: 0 };

function framebuffer(): Framebuffer {
  const { width, height } = PREVIEW;
  return { width, height, color: new Uint32Array(width * height).fill(PREVIEW.background), depth: new Float32Array(width * height).fill(Infinity) };
}

function run(vm: ViewmodelPort, seconds: number): void {
  const steps = Math.round(seconds / PREVIEW.frameDt);
  for (let i = 0; i < steps; i++) vm.update(PREVIEW.frameDt, STILL);
}

function render(vm: ViewmodelPort): Framebuffer {
  const fb = framebuffer();
  vm.draw(fb);
  return fb;
}

const rgb = (c: number): string => `${(c >> 16) & 0xff};${(c >> 8) & 0xff};${c & 0xff}`;

function toAnsi(fb: Framebuffer): string {
  const lines: string[] = [];
  for (let y = 0; y < fb.height; y += 2) {
    let line = '';
    for (let x = 0; x < fb.width; x++) {
      const top = fb.color[y * fb.width + x];
      const bottom = y + 1 < fb.height ? fb.color[(y + 1) * fb.width + x] : PREVIEW.background;
      line += `\x1b[38;2;${rgb(top)}m\x1b[48;2;${rgb(bottom)}m▀`;
    }
    lines.push(`${line}\x1b[0m`);
  }
  return lines.join('\n');
}

interface Shot {
  readonly label: string;
  readonly inputs: readonly ItemInput[];
  /** Seconds to run after the inputs. */
  readonly after: number;
}

/** Knife: idle and mid-slash. Grenades have no slash: idle, pin pull, and the throw wind-up just before release. */
function shotsFor(item: ItemKind): readonly Shot[] {
  const idle: Shot = { label: 'idle', inputs: [], after: 0 };
  if (item === 'knife') return [idle, { label: 'mid-slash', inputs: [{ type: 'primaryDown' }, { type: 'primaryUp' }], after: PREVIEW.midSlash }];
  const pinReady = LIBRARY.ready('pinPull');
  return [
    idle,
    { label: 'pin pull', inputs: [{ type: 'primaryDown' }], after: PREVIEW.pinPull },
    { label: 'throw wind-up', inputs: [{ type: 'primaryDown' }, { type: 'primaryUp' }], after: pinReady + PREVIEW.windUp },
  ];
}

export function renderShot(item: ItemKind, team: Team, shot: Shot): Framebuffer {
  const vm = createTerminalViewmodel({ rng: mulberry32(PREVIEW.seed), now: () => 0 });
  vm.setTeam(team);
  vm.select(item);
  run(vm, PREVIEW.settle);
  for (const input of shot.inputs) vm.dispatch(input);
  run(vm, shot.after);
  return render(vm);
}

export function allShots(team: Team): { name: string; fb: Framebuffer }[] {
  return ITEM_KINDS.flatMap((item) => shotsFor(item).map((shot) => ({ name: `${item} (${team}) ${shot.label}`, fb: renderShot(item, team, shot) })));
}

if (process.argv[1]?.endsWith('preview-viewmodel.ts')) {
  const team: Team = TEAMS.find((t) => t === process.argv[2]) ?? 't';
  for (const { name, fb } of allShots(team)) {
    console.log(name);
    console.log(toAnsi(fb));
  }
}
