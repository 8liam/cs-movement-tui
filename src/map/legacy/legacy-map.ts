// Port of the web game's MapBuilder.ts: the same collision brushes, ladders
// and spawn, with no three.js. Render-only pieces (deco, gables, plants,
// signs) emit no collision there, so they are left out here. Layout numbers
// are copied verbatim, in the same order, so brush i here is brush i there.
import { brushFromAABB, brushFromOrientedBox, vec3, type LadderVolume } from '@unsurf/cs-movement';
import type { PaintedBrush } from '../../render/render.types';
import type { MapData } from '../map.types';
import { LADDER, LEGACY_PALETTE, LEGACY_SKY, LEGACY_SPAWN, RAMP, type LegacyMaterial } from './legacy-map.config';

type Facing = 'N' | 'S' | 'E' | 'W';

const FACING_DIR = {
  N: { x: 0, z: -1 },
  S: { x: 0, z: 1 },
  E: { x: 1, z: 0 },
  W: { x: -1, z: 0 },
} as const satisfies Record<Facing, { x: number; z: number }>;

const DEG = Math.PI / 180;

class LegacyBuilder {
  readonly brushes: PaintedBrush[] = [];
  readonly ladders: LadderVolume[] = [];

  /** Axis-aligned solid: min corner + size. */
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, mat: LegacyMaterial): void {
    const brush = brushFromAABB(vec3(x, y, z), vec3(x + sx, y + sy, z + sz));
    this.brushes.push({ brush, color: LEGACY_PALETTE[mat] });
  }

  /**
   * Surf ramp: tilted box whose top face's low edge sits at (footX, -sink, footZ).
   * Axes match three.js makeRotationFromEuler(-tilt, yaw, 0, 'YXZ') columns.
   */
  ramp(footX: number, footZ: number, yawDeg: number, tiltDeg: number, width: number, slopeLen: number): void {
    const { thickness, sink } = RAMP;
    const tilt = tiltDeg * DEG;
    const yaw = yawDeg * DEG;
    const [sy, cy, st, ct] = [Math.sin(yaw), Math.cos(yaw), Math.sin(tilt), Math.cos(tilt)];
    const ax = vec3(cy, 0, -sy);
    const ay = vec3(-sy * st, ct, -cy * st);
    const az = vec3(sy * ct, st, cy * ct);
    const along = slopeLen / 2;
    const down = thickness / 2;
    const center = vec3(
      footX + az.x * along - ay.x * down,
      -sink + az.y * along - ay.y * down,
      footZ + az.z * along - ay.z * down,
    );
    const brush = brushFromOrientedBox(center, vec3(width / 2, thickness / 2, slopeLen / 2), ax, ay, az);
    this.brushes.push({ brush, color: LEGACY_PALETTE.ramp });
  }

  /** Climbable volume against a wall; (cx, cz) is the footprint centre at the wall face. */
  ladder(cx: number, cz: number, yBottom: number, yTop: number, facing: Facing): void {
    const dir = FACING_DIR[facing];
    const { depth, width } = LADDER;
    const minX = dir.x !== 0 ? Math.min(cx, cx + dir.x * depth) : cx - width / 2;
    const maxX = dir.x !== 0 ? Math.max(cx, cx + dir.x * depth) : cx + width / 2;
    const minZ = dir.z !== 0 ? Math.min(cz, cz + dir.z * depth) : cz - width / 2;
    const maxZ = dir.z !== 0 ? Math.max(cz, cz + dir.z * depth) : cz + width / 2;
    const brush = brushFromAABB(vec3(minX, yBottom, minZ), vec3(maxX, yTop, maxZ));
    this.ladders.push({ ...brush, facing: vec3(dir.x, 0, dir.z) });
  }

  build(): void {
    this.groundAndPerimeter();
    this.walkwayRing();
    this.buildingA();
    this.buildingB();
    this.buildingC();
    this.buildingD();
    this.courtyardShed();
    this.surfRamps();
    this.props();
  }

  private groundAndPerimeter(): void {
    this.box(-2048, -64, -2048, 4096, 64, 4096, 'ground');
    this.box(-512, 0, -512, 1024, 4, 1024, 'court');
    this.box(-2112, 0, -2112, 4224, 512, 64, 'brick');
    this.box(-2112, 0, 2048, 4224, 512, 64, 'brick');
    this.box(-2112, 0, -2048, 64, 512, 4096, 'brick');
    this.box(2048, 0, -2048, 64, 512, 4096, 'brick');
  }

  private walkwayRing(): void {
    const y = 272;
    const t = 16;
    const seg = (x: number, z: number, sx: number, sz: number): void => {
      this.box(x, y, z, sx, t, sz, 'metal');
      this.box(x, 0, z + sz / 2 - 8, 16, y, 16, 'metal');
      this.box(x + sx - 16, 0, z + sz / 2 - 8, 16, y, 16, 'metal');
    };
    const segNS = (x: number, z: number, sz: number): void => {
      this.box(x, y, z, 64, t, sz, 'metal');
      this.box(x + 24, 0, z, 16, y, 16, 'metal');
      this.box(x + 24, 0, z + sz - 16, 16, y, 16, 'metal');
    };
    seg(-592, -592, 432, 64);
    seg(0, -592, 256, 64);
    seg(416, -592, 176, 64);
    seg(-592, 528, 528, 64);
    seg(96, 528, 496, 64);
    segNS(-592, -528, 432);
    segNS(-592, 64, 464);
    segNS(528, -528, 656);
    segNS(528, 288, 240);
  }

  private buildingA(): void {
    const H = 320;
    this.box(-1536, 0, -1536, 16, H, 896, 'wall');
    this.box(-1536, 0, -1536, 896, H, 16, 'wall');
    this.box(-656, 0, -1536, 16, H, 384, 'wall');
    this.box(-656, 0, -1024, 16, H, 384, 'wall');
    this.box(-656, 128, -1152, 16, H - 128, 128, 'wall');
    this.box(-1536, 0, -656, 384, H, 16, 'wall');
    this.box(-1024, 0, -656, 384, H, 16, 'wall');
    this.box(-1152, 128, -656, 128, H - 128, 16, 'wall');
    this.box(-1536, H, -1536, 896, 16, 136, 'roof');
    this.box(-1536, H, -1304, 896, 16, 664, 'roof');
    this.box(-1536, H, -1400, 16, 16, 96, 'roof');
    this.box(-1424, H, -1400, 784, 16, 96, 'roof');
    this.box(-1536, 336, -1536, 448, 24, 8, 'roof');
    this.box(-1024, 336, -1536, 384, 24, 8, 'roof');
    this.box(-1536, 336, -648, 896, 24, 8, 'roof');
    this.box(-1536, 336, -1528, 8, 24, 872, 'roof');
    this.box(-648, 336, -1528, 8, 24, 872, 'roof');
    this.box(-1520, 144, -1520, 864, 16, 288, 'metal');
    this.box(-1520, 56, -1520, 864, 88, 288, 'crate');
    for (let i = 0; i < 10; i++) {
      this.box(-752, 16 * i, -980 - 28 * (i + 1), 96, 16, 28, 'metal');
    }
    this.ladder(-1520, -1360, 160, 352, 'E');
    this.ladder(-1056, -1536, 0, 352, 'N');
    this.box(-900, 0, -900, 64, 64, 64, 'crate');
    this.box(-836, 0, -900, 48, 48, 48, 'crate');
    this.box(-1100, 0, -800, 64, 32, 64, 'crate');
  }

  private buildingB(): void {
    this.box(1024, 0, -1536, 16, 480, 512, 'brick');
    this.box(1520, 0, -1536, 16, 480, 208, 'brick');
    this.box(1520, 0, -1232, 16, 480, 208, 'brick');
    this.box(1520, 112, -1328, 16, 368, 96, 'brick');
    this.box(1024, 0, -1536, 512, 480, 16, 'brick');
    this.box(1024, 0, -1040, 512, 480, 16, 'brick');
    this.box(1024, 464, -1536, 512, 16, 512, 'roofLight');
    this.box(640, 0, -1536, 16, 352, 512, 'brick');
    this.box(640, 0, -1536, 384, 352, 16, 'brick');
    this.box(640, 0, -1040, 152, 352, 16, 'brick');
    this.box(888, 0, -1040, 152, 352, 16, 'brick');
    this.box(792, 112, -1040, 96, 240, 16, 'brick');
    this.box(640, 336, -1536, 384, 16, 512, 'roofLight');
    this.box(640, 0, -1024, 16, 224, 384, 'brick');
    this.box(1520, 0, -1024, 16, 224, 384, 'brick');
    this.box(640, 0, -656, 424, 224, 16, 'brick');
    this.box(1160, 0, -656, 376, 224, 16, 'brick');
    this.box(1064, 112, -656, 96, 112, 16, 'brick');
    this.box(640, 208, -1024, 896, 16, 384, 'roofLight');
    this.box(760, 224, -920, 96, 48, 64, 'metal');
    this.box(1240, 224, -840, 80, 40, 80, 'metal');
    this.box(656, 224, -720, 48, 32, 48, 'hazard');
    this.box(1020, 224, -930, 40, 40, 40, 'crate');
    this.box(1065, 224, -935, 40, 44, 40, 'crate');
    this.box(1015, 224, -885, 36, 36, 36, 'crate');
    this.box(1058, 224, -880, 36, 40, 36, 'crate');
    this.ladder(1536, -1280, 0, 496, 'E');
  }

  private buildingC(): void {
    const H = 192;
    this.box(-1536, 0, 640, 16, H, 896, 'wall');
    this.box(-1536, 0, 640, 416, H, 16, 'wall');
    this.box(-1064, 0, 640, 424, H, 16, 'wall');
    this.box(-1120, 56, 640, 56, H - 56, 16, 'wall');
    this.box(-1536, 0, 1520, 416, H, 16, 'wall');
    this.box(-1064, 0, 1520, 424, H, 16, 'wall');
    this.box(-1120, 56, 1520, 56, H - 56, 16, 'wall');
    this.box(-656, 0, 640, 16, H, 400, 'wall');
    this.box(-656, 0, 1136, 16, H, 400, 'wall');
    this.box(-656, 112, 1040, 16, H - 112, 96, 'wall');
    this.box(-1536, 176, 640, 896, 16, 896, 'roof');
    this.box(-1220, 0, 576, 96, 48, 56, 'dumpster');
    this.box(-1030, 104, 592, 96, 16, 48, 'metal');
    this.box(-1100, 0, 1060, 48, H - 16, 48, 'wall');
    this.box(-1450, 0, 1380, 64, 64, 64, 'crate');
    this.box(-1386, 0, 1380, 48, 40, 48, 'crate');
    this.ladder(-520, 592, 0, 304, 'S');
  }

  private buildingD(): void {
    const H = 384;
    this.box(640, 0, 640, 16, H, 896, 'brick');
    this.box(1520, 0, 640, 16, H, 896, 'brick');
    this.box(640, 0, 640, 16, H, 16, 'brick');
    this.box(656, 0, 640, 96, 288, 16, 'brick');
    this.box(752, 0, 640, 288, H, 16, 'brick');
    this.box(1136, 0, 640, 400, H, 16, 'brick');
    this.box(1040, 112, 640, 96, H - 112, 16, 'brick');
    this.box(640, 0, 1520, 896, H, 16, 'brick');
    this.box(640, 368, 640, 896, 16, 896, 'roofLight');
    this.box(656, 272, 656, 864, 16, 544, 'metal');
    this.ladder(1536 - 448, 1536, 0, 400, 'S');
    this.box(1300, 0, 1300, 64, 64, 64, 'crate');
  }

  private courtyardShed(): void {
    const wallH = 120;
    this.box(-600, 0, 940, 120, wallH, 8, 'wood');
    this.box(-600, 0, 1022, 120, wallH, 8, 'wood');
    this.box(-600, 0, 940, 8, wallH, 90, 'wood');
    this.box(-480, 0, 940, 8, wallH, 25, 'wood');
    this.box(-480, 0, 1005, 8, wallH, 25, 'wood');
    this.box(-480, 96, 965, 8, wallH - 96, 40, 'wood');
    this.box(-460, 0, 950, 44, 44, 44, 'crate');
    this.box(-600, 0, 895, 120, 36, 30, 'foliage');
  }

  private surfRamps(): void {
    const run50 = 280 * Math.cos(50 * DEG);
    this.ramp(0, -run50, 0, 50, 1000, 280);
    this.ramp(0, run50, 180, 50, 1000, 280);
    const run55 = 240 * Math.cos(55 * DEG);
    this.ramp(1790 - run55, 0, 90, 55, 2800, 240);
    this.ramp(1790 + run55, 0, 270, 55, 2800, 240);
    this.ramp(-1663, 0, 270, 52, 2800, 300);
    this.ramp(-320, 300, 0, 60, 160, 200);
    this.ramp(-96, 230, 0, 48, 320, 430);
  }

  private props(): void {
    this.box(-900, 0, -600, 96, 48, 48, 'dumpster');
    this.box(340, 4, -460, 64, 64, 64, 'crate');
    this.box(404, 4, -460, 48, 48, 48, 'crate');
    this.box(430, 4, 380, 64, 64, 64, 'crate');
    this.box(300, 0, -2004, 96, 96, 96, 'crate');
    this.box(300, 0, -1864, 96, 96, 96, 'crate');
  }
}

/** The hand-built jukecity map from the web game, as painted brushes. */
export function buildLegacyMap(): MapData {
  const builder = new LegacyBuilder();
  builder.build();
  return {
    id: 'legacy',
    brushes: builder.brushes,
    ladders: builder.ladders,
    water: [],
    spawn: vec3(LEGACY_SPAWN.x, LEGACY_SPAWN.y, LEGACY_SPAWN.z),
    sky: LEGACY_SKY,
  };
}
