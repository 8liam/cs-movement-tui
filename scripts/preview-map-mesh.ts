// Verifies the baked mesh: renders frames from the map spawn with a tiny CPU
// rasterizer (texture x light, the web colour pipeline) and prints ANSI half-blocks.
// Run: npx tsx scripts/preview-map-mesh.ts [--png <dir>] [--size <w>x<h>] [--eye x,y,z] [--yaw a,b] [--pitch deg]
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { decodeCs2Collision } from '../src/map/cs2/cs2.collision';
import { isCs2Collision } from '../src/map/load-map';
import { loadMapMesh } from '../src/map-mesh/load-map-mesh';
import { CS2_BAKE, MAP_MESH_DISPLAY, MAP_MESH_FILE, MAP_MESH_PREVIEW, MATERIAL_FLAGS } from '../src/map-mesh/map-mesh.config';
import type { MeshTexture, TexturedMesh } from '../src/map-mesh/map-mesh.types';
import { shadeTexel } from '../src/map-mesh/shade-texel';

const DEG = Math.PI / 180;
/** Per-vertex attributes carried through clipping: view x, y, z, u, v, light r, g, b. */
type Vert = Float64Array;

interface Frame {
  width: number;
  height: number;
  rgb: Uint8Array;
  depth: Float32Array;
}

type Triple = readonly [number, number, number];

interface Camera {
  eye: Triple;
  right: Triple;
  up: Triple;
  forward: Triple;
  focal: number;
}

const dot = (a: Triple, b: Triple): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function cameraAt(eye: Triple, yawDeg: number, pitchDeg: number, frame: Frame): Camera {
  const yaw = yawDeg * DEG;
  const pitch = pitchDeg * DEG;
  const vfov = 2 * Math.atan(Math.tan((MAP_MESH_PREVIEW.fovDeg * DEG) / 2) * MAP_MESH_PREVIEW.fovAspect);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return {
    eye,
    // three.js camera with rotation (pitch, yaw, 0) in YXZ order looks down (-sin yaw cos pitch, sin pitch, -cos yaw cos pitch).
    forward: [-Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp],
    right: [Math.cos(yaw), 0, -Math.sin(yaw)],
    up: [Math.sin(yaw) * sp, cp, Math.cos(yaw) * sp],
    focal: frame.height / 2 / Math.tan(vfov / 2),
  };
}

function toView(mesh: TexturedMesh, cam: Camera, i: number): Vert {
  const p: Triple = [
    (mesh.positions[i * 3] ?? 0) - cam.eye[0],
    (mesh.positions[i * 3 + 1] ?? 0) - cam.eye[1],
    (mesh.positions[i * 3 + 2] ?? 0) - cam.eye[2],
  ];
  return Float64Array.from([
    dot(p, cam.right),
    dot(p, cam.up),
    dot(p, cam.forward),
    mesh.uvs[i * 2] ?? 0,
    mesh.uvs[i * 2 + 1] ?? 0,
    mesh.light[i * 3] ?? 0,
    mesh.light[i * 3 + 1] ?? 0,
    mesh.light[i * 3 + 2] ?? 0,
  ]);
}

/** Sutherland-Hodgman against the near plane z = near. */
function clipNear(poly: Vert[]): Vert[] {
  const out: Vert[] = [];
  const near = MAP_MESH_PREVIEW.near;
  poly.forEach((a, k) => {
    const b = poly[(k + 1) % poly.length] ?? a;
    const za = a[2] ?? 0;
    const zb = b[2] ?? 0;
    if (za >= near) out.push(a);
    if (za >= near !== zb >= near) {
      const t = (near - za) / (zb - za);
      out.push(a.map((v, j) => v + ((b[j] ?? 0) - v) * t));
    }
  });
  return out;
}

const shaded = new Uint8Array(3);

function drawTriangle(frame: Frame, cam: Camera, tri: [Vert, Vert, Vert], tex: MeshTexture, translucent: boolean): void {
  const half = { x: frame.width / 2, y: frame.height / 2 };
  // Screen x, y and perspective-correct attributes (attr / z, 1 / z).
  const s = tri.map((v) => {
    const iz = 1 / (v[2] ?? 1);
    return { x: half.x + (v[0] ?? 0) * iz * cam.focal, y: half.y - (v[1] ?? 0) * iz * cam.focal, iz, v };
  });
  const [a, b, c] = s;
  if (!a || !b || !c) return;
  // Counter-clockwise on screen (y up) is the front face.
  const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  if (area === 0) return;
  if (area > 0 && !(tex.flags & MATERIAL_FLAGS.doubleSided)) return;
  const bias = tex.flags & MATERIAL_FLAGS.overlay ? 1 + MAP_MESH_DISPLAY.overlayDepthBias : 1;
  const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
  const maxX = Math.min(frame.width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
  const minY = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
  const maxY = Math.min(frame.height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const w0 = ((b.x - px) * (c.y - py) - (c.x - px) * (b.y - py)) / area;
      const w1 = ((c.x - px) * (a.y - py) - (a.x - px) * (c.y - py)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const iz = w0 * a.iz + w1 * b.iz + w2 * c.iz;
      const z = 1 / iz;
      const at = y * frame.width + x;
      if (z > (frame.depth[at] ?? Infinity) * bias) continue;
      const attr = (j: number): number => (w0 * (a.v[j] ?? 0) * a.iz + w1 * (b.v[j] ?? 0) * b.iz + w2 * (c.v[j] ?? 0) * c.iz) * z;
      const u = attr(3);
      const v = attr(4);
      const tx = Math.floor((u - Math.floor(u)) * tex.width) % tex.width;
      const ty = Math.floor((v - Math.floor(v)) * tex.height) % tex.height;
      const t = ty * tex.width + tx;
      const alpha = ((tex.alpha?.[t] ?? 255) / 255) * tex.opacity;
      if (tex.flags & MATERIAL_FLAGS.alphaTest && alpha < tex.alphaCutoff) continue;
      const r = tex.rgb[t * 3] ?? 0;
      const g = tex.rgb[t * 3 + 1] ?? 0;
      const bl = tex.rgb[t * 3 + 2] ?? 0;
      const o = at * 3;
      if (tex.flags & MATERIAL_FLAGS.decalMod2x) {
        frame.rgb[o] = Math.min(255, ((frame.rgb[o] ?? 0) * 2 * r) / 255);
        frame.rgb[o + 1] = Math.min(255, ((frame.rgb[o + 1] ?? 0) * 2 * g) / 255);
        frame.rgb[o + 2] = Math.min(255, ((frame.rgb[o + 2] ?? 0) * 2 * bl) / 255);
        continue;
      }
      shadeTexel(r, g, bl, attr(5), attr(6), attr(7), shaded, 0);
      if (translucent) {
        for (let k = 0; k < 3; k++) {
          frame.rgb[o + k] = Math.round((frame.rgb[o + k] ?? 0) * (1 - alpha) + (shaded[k] ?? 0) * alpha);
        }
      } else {
        frame.rgb.set(shaded, o);
        frame.depth[at] = z;
      }
    }
  }
}

function render(mesh: TexturedMesh, cam: Camera, frame: Frame): void {
  const sky = [(MAP_MESH_DISPLAY.sky >> 16) & 0xff, (MAP_MESH_DISPLAY.sky >> 8) & 0xff, MAP_MESH_DISPLAY.sky & 0xff];
  for (let i = 0; i < frame.width * frame.height; i++) frame.rgb.set(sky, i * 3);
  frame.depth.fill(Infinity);
  const translucentFlags = MATERIAL_FLAGS.blend | MATERIAL_FLAGS.overlay | MATERIAL_FLAGS.decalMod2x;
  // Opaque and alpha-tested first, then translucent surfaces without depth writes.
  for (const translucent of [false, true]) {
    for (let t = 0; t < mesh.triangleMaterials.length; t++) {
      const tex = mesh.textures[mesh.triangleMaterials[t] ?? 0];
      if (!tex || ((tex.flags & translucentFlags) !== 0) !== translucent) continue;
      const verts = [0, 1, 2].map((k) => toView(mesh, cam, mesh.indices[t * 3 + k] ?? 0));
      const poly = clipNear(verts);
      for (let k = 1; k + 1 < poly.length; k++) {
        const p0 = poly[0];
        const p1 = poly[k];
        const p2 = poly[k + 1];
        if (p0 && p1 && p2) drawTriangle(frame, cam, [p0, p1, p2], tex, translucent);
      }
    }
  }
}

function toAnsi(frame: Frame): string {
  const lines: string[] = [];
  const px = (x: number, y: number): string =>
    [0, 1, 2].map((k) => frame.rgb[(y * frame.width + x) * 3 + k] ?? 0).join(';');
  for (let y = 0; y + 1 < frame.height; y += 2) {
    let line = '';
    for (let x = 0; x < frame.width; x++) line += `\x1b[38;2;${px(x, y)}m\x1b[48;2;${px(x, y + 1)}m${MAP_MESH_PREVIEW.halfBlock}`;
    lines.push(`${line}\x1b[0m`);
  }
  return lines.join('\n');
}

interface Args {
  png: string | null;
  width: number;
  height: number;
  eye: Triple | null;
  yaws: readonly number[];
  pitch: number;
}

function parseArgs(argv: readonly string[]): Args {
  const value = (flag: string): string | undefined => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const numbers = (flag: string): number[] | null => {
    const list = value(flag)?.split(',').map(Number);
    return list && list.every(Number.isFinite) ? list : null;
  };
  const size = /^(\d+)x(\d+)$/.exec(value('--size') ?? '');
  const eye = numbers('--eye');
  return {
    png: value('--png') ?? null,
    width: size ? Number(size[1]) : MAP_MESH_PREVIEW.width,
    height: size ? Number(size[2]) : MAP_MESH_PREVIEW.height,
    eye: eye?.length === 3 ? [eye[0] ?? 0, eye[1] ?? 0, eye[2] ?? 0] : null,
    yaws: numbers('--yaw') ?? MAP_MESH_PREVIEW.yawsDeg,
    pitch: numbers('--pitch')?.[0] ?? 0,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const mesh = await loadMapMesh(join(CS2_BAKE.dir, MAP_MESH_FILE.name));
  const raw: unknown = JSON.parse(await readFile(join(CS2_BAKE.dir, CS2_BAKE.collision), 'utf8'));
  if (!isCs2Collision(raw)) throw new Error('Malformed collision.json.');
  const { spawn } = decodeCs2Collision(raw);
  const eye = args.eye ?? ([spawn.x, spawn.y + MAP_MESH_PREVIEW.eyeHeight, spawn.z] as const);
  for (const yaw of args.yaws) {
    const frame: Frame = {
      width: args.width,
      height: args.height,
      rgb: new Uint8Array(args.width * args.height * 3),
      depth: new Float32Array(args.width * args.height),
    };
    const started = performance.now();
    render(mesh, cameraAt(eye, yaw, args.pitch, frame), frame);
    const ms = (performance.now() - started).toFixed(0);
    console.log(`yaw ${yaw}, eye ${eye.map((v) => v.toFixed(0)).join(' ')}, ${mesh.indices.length / 3} triangles, ${ms} ms`);
    if (args.png) {
      const out = join(args.png, `preview-yaw${yaw}.png`);
      await sharp(frame.rgb, { raw: { width: frame.width, height: frame.height, channels: 3 } }).png().toFile(out);
      console.log(out);
    } else console.log(toAnsi(frame));
  }
}

await main();
