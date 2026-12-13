import { describe, expect, it } from 'vitest';
import { MATERIAL_FLAGS } from '../../src/map-mesh/map-mesh.config';
import type { MeshTexture, TexturedMesh } from '../../src/map-mesh/map-mesh.types';
import { shadeTexel } from '../../src/map-mesh/shade-texel';
import type { Fog, RenderScene, ViewCamera } from '../../src/render/render.types';
import { createSceneRenderer, prepareTexturedWorld } from '../../src/render/scene-renderer';
import { shadeLinear } from '../../src/render/texel-shader';
import { SRGB_BYTE_TO_LINEAR } from '../../src/map-mesh/shade-texel';

const SKY = 0x336699;
const NO_FOG: Fog = { color: SKY, near: 100_000, far: 200_000 };
const W = 64;
const H = 48;
const CX = W / 2;
const CY = H / 2;
const camera: ViewCamera = { position: { x: 0, y: 64, z: 0 }, yaw: 0, pitch: 0, fov: 90 };

type Rgb3 = readonly [number, number, number];

function texture(width: number, height: number, texels: readonly Rgb3[], flags = 0, alpha: readonly number[] | null = null): MeshTexture {
  return {
    name: 't',
    width,
    height,
    rgb: Uint8Array.from(texels.flat()),
    alpha: alpha ? Uint8Array.from(alpha) : null,
    flags,
    alphaCutoff: 0.5,
    opacity: 1,
  };
}

interface Quad {
  /** Depth in front of the camera (the quad faces +Z, towards it). */
  readonly z: number;
  readonly half: number;
  readonly material: number;
  /** Clockwise as seen from the camera: a back face. */
  readonly reversed?: boolean;
  readonly light?: number;
}

/** Quads centred on the camera's view axis, uv (0,0) at the top-left corner. */
function mesh(quads: readonly Quad[], textures: readonly MeshTexture[]): TexturedMesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const light: number[] = [];
  const indices: number[] = [];
  const triangleMaterials: number[] = [];
  for (const q of quads) {
    const base = positions.length / 3;
    const y0 = 64 - q.half;
    const y1 = 64 + q.half;
    // Bottom-left, bottom-right, top-right, top-left: counter-clockwise from +Z.
    positions.push(-q.half, y0, -q.z, q.half, y0, -q.z, q.half, y1, -q.z, -q.half, y1, -q.z);
    uvs.push(0, 1, 1, 1, 1, 0, 0, 0);
    const l = q.light ?? 1;
    for (let i = 0; i < 4; i++) light.push(l, l, l);
    const order = q.reversed ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    for (const i of order) indices.push(base + i);
    triangleMaterials.push(q.material, q.material);
  }
  return {
    positions: Float32Array.from(positions),
    uvs: Float32Array.from(uvs),
    light: Float32Array.from(light),
    indices: Uint32Array.from(indices),
    triangleMaterials: Uint16Array.from(triangleMaterials),
    textures,
    bounds: { min: [-1000, -1000, -1000], max: [1000, 1000, 1000] },
  };
}

function render(m: TexturedMesh, fog: Fog = NO_FOG): { color: Uint32Array; depth: Float32Array } {
  const renderer = createSceneRenderer();
  renderer.resize(W, H);
  const scene: RenderScene = { world: renderer.prepareTexturedWorld?.(m) ?? prepareTexturedWorld(m), boxes: [], sky: SKY, fog };
  const fb = renderer.render(camera, scene);
  return { color: fb.color, depth: fb.depth };
}

function shaded(t: Rgb3, light = 1): number {
  const out = new Uint8Array(3);
  shadeTexel(t[0], t[1], t[2], light, light, light, out, 0);
  return ((out[0] ?? 0) << 16) | ((out[1] ?? 0) << 8) | (out[2] ?? 0);
}

const at = (x: number, y: number): number => y * W + x;
const RED: Rgb3 = [200, 30, 30];
const GREEN: Rgb3 = [30, 200, 30];
const BLUE: Rgb3 = [30, 30, 200];
const YELLOW: Rgb3 = [220, 220, 40];
const GREY: Rgb3 = [128, 128, 128];
const QUADRANTS = texture(2, 2, [RED, GREEN, BLUE, YELLOW]);

describe('texel shader', () => {
  it('matches shadeTexel byte for byte', () => {
    let seed = 12345;
    const rand = (): number => {
      seed = (seed * 1103515245 + 12345) >>> 0;
      return seed / 2 ** 32;
    };
    const out = new Uint8Array(3);
    for (let i = 0; i < 100_000; i++) {
      const r = Math.floor(rand() * 256);
      const g = Math.floor(rand() * 256);
      const b = Math.floor(rand() * 256);
      const lr = rand() * 15;
      const lg = i % 3 === 0 ? lr : rand() * 15;
      const lb = rand() * (i % 2 ? 1 : 15);
      shadeTexel(r, g, b, lr, lg, lb, out, 0);
      const want = ((out[0] ?? 0) << 16) | ((out[1] ?? 0) << 8) | (out[2] ?? 0);
      const got = shadeLinear(SRGB_BYTE_TO_LINEAR[r] ?? 0, SRGB_BYTE_TO_LINEAR[g] ?? 0, SRGB_BYTE_TO_LINEAR[b] ?? 0, lr, lg, lb);
      if (got !== want) expect(got.toString(16)).toBe(want.toString(16));
    }
  });
});

describe('textured renderer', () => {
  it('shows a textured quad with its texels in the right orientation', () => {
    const fb = render(mesh([{ z: 200, half: 64, material: 0 }], [QUADRANTS]));
    // The quad spans about ±10 px around the centre; sample each quadrant 5 px in.
    expect(fb.color[at(CX - 5, CY - 5)]).toBe(shaded(RED));
    expect(fb.color[at(CX + 5, CY - 5)]).toBe(shaded(GREEN));
    expect(fb.color[at(CX - 5, CY + 5)]).toBe(shaded(BLUE));
    expect(fb.color[at(CX + 5, CY + 5)]).toBe(shaded(YELLOW));
    expect(fb.depth[at(CX, CY)]).toBeCloseTo(200, 1);
    expect(fb.color[at(0, 0)]).toBe(SKY);
    expect(fb.depth[at(0, 0)]).toBe(Infinity);
  });

  it('applies baked light and repeats uvs past 1', () => {
    const m = mesh([{ z: 200, half: 64, material: 0, light: 0.5 }], [QUADRANTS]);
    const uvs = m.uvs;
    for (let i = 0; i < uvs.length; i++) uvs[i] = (uvs[i] ?? 0) * 2 + 3;
    const fb = render(m);
    // uv now runs 3..5, two repeats: the top-left eighth is red again.
    expect(fb.color[at(CX - 8, CY - 8)]).toBe(shaded(RED, 0.5));
    expect(fb.color[at(CX - 2, CY - 8)]).toBe(shaded(GREEN, 0.5));
  });

  it('culls back faces unless the material is double-sided', () => {
    const back = render(mesh([{ z: 200, half: 64, material: 0, reversed: true }], [QUADRANTS]));
    expect(back.depth[at(CX, CY)]).toBe(Infinity);
    const twoSided = texture(2, 2, [RED, GREEN, BLUE, YELLOW], MATERIAL_FLAGS.doubleSided);
    const both = render(mesh([{ z: 200, half: 64, material: 0, reversed: true }], [twoSided]));
    expect(both.color[at(CX - 5, CY - 5)]).toBe(shaded(RED));
  });

  it('draws an overlay over its coplanar base without z-fighting, and behind closer geometry', () => {
    const base = texture(1, 1, [GREY]);
    const overlay = texture(1, 1, [RED], MATERIAL_FLAGS.overlay | MATERIAL_FLAGS.blend, [255]);
    const fb = render(mesh([{ z: 200, half: 64, material: 0 }, { z: 200, half: 64, material: 1 }], [base, overlay]));
    for (let y = CY - 9; y <= CY + 8; y++) {
      for (let x = CX - 9; x <= CX + 8; x++) expect(fb.color[at(x, y)]).toBe(shaded(RED));
    }
    // Overlays do not write depth: the base's depth stays.
    expect(fb.depth[at(CX, CY)]).toBeCloseTo(200, 1);

    const occluder = texture(1, 1, [BLUE]);
    const hidden = render(
      mesh(
        [{ z: 200, half: 64, material: 0 }, { z: 200, half: 64, material: 1 }, { z: 100, half: 8, material: 2 }],
        [base, overlay, occluder],
      ),
    );
    expect(hidden.color[at(CX, CY)]).toBe(shaded(BLUE));
    expect(hidden.color[at(CX - 8, CY - 8)]).toBe(shaded(RED));
  });

  it('multiplies mod2x decals into what is under them', () => {
    const base = texture(1, 1, [GREY]);
    const decal = texture(1, 1, [[64, 128, 255]], MATERIAL_FLAGS.overlay | MATERIAL_FLAGS.decalMod2x);
    const fb = render(mesh([{ z: 200, half: 64, material: 0 }, { z: 200, half: 64, material: 1 }], [base, decal]));
    const dst = shaded(GREY);
    const mod = (c: number, t: number): number => Math.min(255, (c * 2 * t) / 255) | 0;
    const want = (mod((dst >> 16) & 0xff, 64) << 16) | (mod((dst >> 8) & 0xff, 128) << 8) | mod(dst & 0xff, 255);
    expect(fb.color[at(CX, CY)]).toBe(want);
  });

  it('shows what is behind a transparent texel, for blending and alpha testing', () => {
    const back = texture(1, 1, [GREEN]);
    // Left column alpha 0, right column alpha 255.
    const blend = texture(2, 1, [RED, RED], MATERIAL_FLAGS.blend, [0, 255]);
    const blended = render(mesh([{ z: 300, half: 128, material: 0 }, { z: 200, half: 64, material: 1 }], [back, blend]));
    expect(blended.color[at(CX - 5, CY)]).toBe(shaded(GREEN));
    expect(blended.color[at(CX + 5, CY)]).toBe(shaded(RED));

    const tested = texture(2, 1, [RED, RED], MATERIAL_FLAGS.alphaTest, [0, 255]);
    const cut = render(mesh([{ z: 300, half: 128, material: 0 }, { z: 200, half: 64, material: 1 }], [back, tested]));
    expect(cut.color[at(CX - 5, CY)]).toBe(shaded(GREEN));
    expect(cut.depth[at(CX - 5, CY)]).toBeCloseTo(300, 0);
    expect(cut.color[at(CX + 5, CY)]).toBe(shaded(RED));
    expect(cut.depth[at(CX + 5, CY)]).toBeCloseTo(200, 0);

    // Blended surfaces over the sky keep their colour.
    const overSky = render(mesh([{ z: 200, half: 64, material: 0 }], [texture(1, 1, [RED], MATERIAL_FLAGS.blend, [255])]));
    expect(overSky.color[at(CX, CY)]).toBe(shaded(RED));
    expect(overSky.depth[at(CX, CY)]).toBe(Infinity);
  });

  it('draws dynamic boxes and fog on the textured path', () => {
    const renderer = createSceneRenderer();
    renderer.resize(W, H);
    const world = prepareTexturedWorld(mesh([{ z: 400, half: 1024, material: 0 }], [texture(1, 1, [GREY])]));
    expect(world.kind).toBe('textured');
    const scene: RenderScene = {
      world,
      boxes: [{ min: { x: -16, y: 48, z: -116 }, max: { x: 16, y: 80, z: -84 }, color: 0x2020ff }],
      sky: SKY,
      fog: NO_FOG,
    };
    const fb = renderer.render(camera, scene);
    const c = fb.color[at(CX, CY)] ?? 0;
    expect(c & 0xff).toBeGreaterThan((c >> 16) & 0xff);
    const wall = fb.color[at(2, CY)] ?? 0;
    expect(wall).toBe(shaded(GREY));
    const fogged = renderer.render(camera, { ...scene, fog: { color: 0x000000, near: 0, far: 1 } }).color[at(2, CY)] ?? 0;
    expect(fogged).not.toBe(wall);
    expect(fogged & 0xff).toBeLessThan(wall & 0xff);
  });
});
