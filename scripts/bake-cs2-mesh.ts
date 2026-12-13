// Bakes maps/jukecity-cs2/map.glb (+ low-tier WebP textures and lightmaps) into
// terminal-mesh.bin for the software rasterizer. Mirrors the web game's
// Cs2Map.ts and cs2.lighting.ts. Run: npx tsx scripts/bake-cs2-mesh.ts
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { World, vec3 } from '@unsurf/cs-movement';
import { decodeCs2Collision } from '../src/map/cs2/cs2.collision';
import { isCs2Collision } from '../src/map/load-map';
import { encodeMapMesh } from '../src/map-mesh/map-mesh-file';
import { CS2_BAKE, MAP_MESH_FILE, MATERIAL_FLAGS } from '../src/map-mesh/map-mesh.config';
import type { MeshTexture, TexturedMesh } from '../src/map-mesh/map-mesh.types';
import { linearToSrgb, srgbToLinear } from '../src/map-mesh/shade-texel';

// ---------- minimal GLB parser ----------

const GLB = { magic: 0x46546c67, json: 0x4e4f534a, bin: 0x004e4942, headerBytes: 12, chunkHeaderBytes: 8 } as const;
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 } as const;
type AccessorType = keyof typeof COMPONENTS;
const COMPONENT_TYPES = {
  5120: { bytes: 1, read: (d: DataView, o: number) => d.getInt8(o) },
  5121: { bytes: 1, read: (d: DataView, o: number) => d.getUint8(o) },
  5122: { bytes: 2, read: (d: DataView, o: number) => d.getInt16(o, true) },
  5123: { bytes: 2, read: (d: DataView, o: number) => d.getUint16(o, true) },
  5125: { bytes: 4, read: (d: DataView, o: number) => d.getUint32(o, true) },
  5126: { bytes: 4, read: (d: DataView, o: number) => d.getFloat32(o, true) },
} as const;
type ComponentType = keyof typeof COMPONENT_TYPES;

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: ComponentType;
  count: number;
  type: AccessorType;
}
interface GltfBufferView {
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}
interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
}
interface GltfNode {
  name?: string;
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}
interface Vmat {
  ShaderName?: string;
  IntParams?: Record<string, number>;
}
interface GltfMaterial {
  name?: string;
  alphaMode?: 'OPAQUE' | 'MASK' | 'BLEND';
  alphaCutoff?: number;
  doubleSided?: boolean;
  pbrMetallicRoughness?: { baseColorTexture?: { index: number; texCoord?: number }; baseColorFactor?: number[] };
  extras?: { vmat?: Vmat };
}
interface Gltf {
  scene?: number;
  scenes: Array<{ nodes: number[] }>;
  nodes: GltfNode[];
  meshes: Array<{ name?: string; primitives: GltfPrimitive[] }>;
  materials: GltfMaterial[];
  textures: Array<{ source: number }>;
  images: Array<{ uri?: string; name?: string }>;
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isGltf = (v: unknown): v is Gltf =>
  isRecord(v) &&
  ['scenes', 'nodes', 'meshes', 'materials', 'textures', 'images', 'accessors', 'bufferViews'].every((k) => Array.isArray(v[k]));

function parseGlb(file: Buffer): { gltf: Gltf; bin: DataView } {
  const data = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (data.getUint32(0, true) !== GLB.magic) throw new Error('Not a GLB file.');
  let at = GLB.headerBytes;
  let json: unknown;
  let bin: DataView | undefined;
  while (at < file.byteLength) {
    const length = data.getUint32(at, true);
    const type = data.getUint32(at + 4, true);
    const start = at + GLB.chunkHeaderBytes;
    if (type === GLB.json) json = JSON.parse(file.subarray(start, start + length).toString('utf8'));
    if (type === GLB.bin) bin = new DataView(file.buffer, file.byteOffset + start, length);
    at = start + length;
  }
  if (!isGltf(json) || !bin) throw new Error('GLB is missing its JSON or BIN chunk.');
  return { gltf: json, bin };
}

function readAccessor(gltf: Gltf, bin: DataView, index: number): { data: Float64Array; size: number } {
  const accessor = gltf.accessors[index];
  if (!accessor || accessor.bufferView === undefined) throw new Error(`Accessor ${index} has no buffer view.`);
  const view = gltf.bufferViews[accessor.bufferView];
  if (!view) throw new Error(`Buffer view ${accessor.bufferView} missing.`);
  const size = COMPONENTS[accessor.type];
  const component = COMPONENT_TYPES[accessor.componentType];
  const stride = view.byteStride ?? size * component.bytes;
  const base = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const data = new Float64Array(accessor.count * size);
  for (let i = 0; i < accessor.count; i++) {
    for (let c = 0; c < size; c++) data[i * size + c] = component.read(bin, base + i * stride + c * component.bytes);
  }
  return { data, size };
}

// ---------- matrices (column-major, as glTF) ----------

type Mat4 = Float64Array;
const identity = (): Mat4 => Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const at4 = (m: Mat4, i: number): number => m[i] ?? 0;
function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float64Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += at4(a, k * 4 + r) * at4(b, c * 4 + k);
      out[c * 4 + r] = s;
    }
  return out;
}
function localMatrix(node: GltfNode): Mat4 {
  if (node.matrix?.length === 16) return Float64Array.from(node.matrix);
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const q = { x: x ?? 0, y: y ?? 0, z: z ?? 0, w: w ?? 1 };
  const s = { x: sx ?? 1, y: sy ?? 1, z: sz ?? 1 };
  return Float64Array.from([
    (1 - 2 * (q.y * q.y + q.z * q.z)) * s.x, 2 * (q.x * q.y + q.z * q.w) * s.x, 2 * (q.x * q.z - q.y * q.w) * s.x, 0,
    2 * (q.x * q.y - q.z * q.w) * s.y, (1 - 2 * (q.x * q.x + q.z * q.z)) * s.y, 2 * (q.y * q.z + q.x * q.w) * s.y, 0,
    2 * (q.x * q.z + q.y * q.w) * s.z, 2 * (q.y * q.z - q.x * q.w) * s.z, (1 - 2 * (q.x * q.x + q.y * q.y)) * s.z, 0,
    tx ?? 0, ty ?? 0, tz ?? 0, 1,
  ]);
}

/** Each mesh node with its world matrix, depth-first from the scene roots. */
function meshNodes(gltf: Gltf): Array<{ node: GltfNode; matrix: Mat4 }> {
  const out: Array<{ node: GltfNode; matrix: Mat4 }> = [];
  const visit = (index: number, parent: Mat4): void => {
    const node = gltf.nodes[index];
    if (!node) return;
    const matrix = multiply(parent, localMatrix(node));
    if (node.mesh !== undefined) out.push({ node, matrix });
    for (const child of node.children ?? []) visit(child, matrix);
  };
  const scene = gltf.scenes[gltf.scene ?? 0];
  for (const root of scene?.nodes ?? []) visit(root, identity());
  return out;
}

// ---------- images ----------

interface Image {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel. */
  data: Uint8Array;
}

async function decodeWebp(path: string): Promise<Image> {
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

/** Bilinear sample at uv with clamp-to-edge, as three.js samples the lightmaps. Returns channel 0..2 as 0..1. */
function sampleBilinear(img: Image, u: number, v: number, out: [number, number, number], decodeSrgb: boolean): void {
  const x = Math.min(Math.max(u * img.width - 0.5, 0), img.width - 1);
  const y = Math.min(Math.max(v * img.height - 0.5, 0), img.height - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, img.width - 1);
  const y1 = Math.min(y0 + 1, img.height - 1);
  const fx = x - x0;
  const fy = y - y0;
  for (let c = 0; c < 3; c++) {
    const px = (xx: number, yy: number): number => {
      const byte = (img.data[(yy * img.width + xx) * 4 + c] ?? 0) / 255;
      return decodeSrgb ? srgbToLinear(byte) : byte;
    };
    const top = px(x0, y0) * (1 - fx) + px(x1, y0) * fx;
    const bottom = px(x0, y1) * (1 - fx) + px(x1, y1) * fx;
    out[c] = top * (1 - fy) + bottom * fy;
  }
}

/** Box-downsamples by whole factors so neither side exceeds textureMax. */
function downsample(img: Image): Image {
  const fx = Math.max(1, Math.ceil(img.width / CS2_BAKE.textureMax));
  const fy = Math.max(1, Math.ceil(img.height / CS2_BAKE.textureMax));
  const width = Math.floor(img.width / fx);
  const height = Math.floor(img.height / fy);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let dy = 0; dy < fy; dy++)
          for (let dx = 0; dx < fx; dx++) sum += img.data[((y * fy + dy) * img.width + x * fx + dx) * 4 + c] ?? 0;
        data[(y * width + x) * 4 + c] = Math.round(sum / (fx * fy));
      }
  return { width, height, data };
}

// ---------- materials ----------

function hexRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

async function bakeTexture(gltf: Gltf, material: GltfMaterial, folder: string): Promise<MeshTexture> {
  const vmat = material.extras?.vmat;
  const overlay = Boolean(vmat?.IntParams?.F_OVERLAY);
  const mod2x = overlay && vmat?.ShaderName === CS2_BAKE.decalModulateShader;
  // Overlays are drawn transparent in the web game even without alphaMode BLEND.
  const blend = !mod2x && (material.alphaMode === 'BLEND' || overlay);
  const alphaTest = material.alphaMode === 'MASK';
  const flags =
    (overlay ? MATERIAL_FLAGS.overlay : 0) |
    (blend ? MATERIAL_FLAGS.blend : 0) |
    (alphaTest ? MATERIAL_FLAGS.alphaTest : 0) |
    (mod2x ? MATERIAL_FLAGS.decalMod2x : 0) |
    (material.doubleSided ? MATERIAL_FLAGS.doubleSided : 0);
  const name = material.name ?? 'unnamed';
  const factor = material.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
  const texIndex = material.pbrMetallicRoughness?.baseColorTexture?.index;
  const imageIndex = texIndex === undefined ? undefined : gltf.textures[texIndex]?.source;
  const uri = imageIndex === undefined ? undefined : gltf.images[imageIndex]?.uri;
  const img: Image = uri
    ? downsample(await decodeWebp(join(folder, uri.replace(/\.png$/, '.webp'))))
    : { width: 1, height: 1, data: Uint8Array.from([255, 255, 255, 255]) };
  const count = img.width * img.height;
  const rgb = new Uint8Array(count * 3);
  const alpha = blend || alphaTest ? new Uint8Array(count) : null;
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) {
      const linear = srgbToLinear((img.data[i * 4 + c] ?? 0) / 255) * (factor[c] ?? 1);
      rgb[i * 3 + c] = Math.round(Math.min(1, linearToSrgb(linear)) * 255);
    }
    if (alpha) alpha[i] = Math.round((img.data[i * 4 + 3] ?? 255) * (factor[3] ?? 1));
  }
  return {
    name,
    width: img.width,
    height: img.height,
    rgb,
    alpha,
    flags,
    alphaCutoff: alphaTest ? (material.alphaCutoff ?? 0.5) : 0,
    opacity: 1,
  };
}

/** Web: primitives without a vmat get a flat translucent grey, double-sided. */
function missingTexture(): MeshTexture {
  const m = CS2_BAKE.missingMaterial;
  return {
    name: m.name,
    width: 1,
    height: 1,
    rgb: Uint8Array.from(hexRgb(m.color)),
    alpha: Uint8Array.from([255]),
    flags: MATERIAL_FLAGS.missing | MATERIAL_FLAGS.blend | MATERIAL_FLAGS.doubleSided,
    alphaCutoff: 0,
    opacity: m.opacity,
  };
}

// ---------- bake ----------

/** Exporter metres (y, z, x axes) to game units: three's rotation.y = π/2, then scale 1 / metresPerUnit. */
function toGame(x: number, y: number, z: number, scale: number): [number, number, number] {
  return [z * scale, y * scale, -x * scale];
}

function transformPoint(m: Mat4, x: number, y: number, z: number): [number, number, number] {
  return [
    at4(m, 0) * x + at4(m, 4) * y + at4(m, 8) * z + at4(m, 12),
    at4(m, 1) * x + at4(m, 5) * y + at4(m, 9) * z + at4(m, 13),
    at4(m, 2) * x + at4(m, 6) * y + at4(m, 10) * z + at4(m, 14),
  ];
}

function transformDirection(m: Mat4, x: number, y: number, z: number): [number, number, number] {
  return [
    at4(m, 0) * x + at4(m, 4) * y + at4(m, 8) * z,
    at4(m, 1) * x + at4(m, 5) * y + at4(m, 9) * z,
    at4(m, 2) * x + at4(m, 6) * y + at4(m, 10) * z,
  ];
}

/** Interleaved per-vertex layout used while baking one primitive. */
const VERT = { pos: 0, uv0: 3, uv1: 5, normal: 7, stride: 10 } as const;

/**
 * Splits every edge longer than maxTexels in lightmap space at its midpoint, until none is.
 * The decision depends only on the edge, so neighbours split shared edges alike (no T-junctions).
 * Appends new vertices to `verts` and returns the new index list, keeping winding.
 */
function subdivide(verts: number[], tris: readonly number[], maxTexels: number, width: number, height: number): number[] {
  const midpoints = new Map<string, number>();
  const at = (v: number, k: number): number => verts[v * VERT.stride + k] ?? 0;
  const split = (a: number, b: number): number | null => {
    const du = (at(a, VERT.uv1) - at(b, VERT.uv1)) * width;
    const dv = (at(a, VERT.uv1 + 1) - at(b, VERT.uv1 + 1)) * height;
    if (Math.hypot(du, dv) <= maxTexels) return null;
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    const cached = midpoints.get(key);
    if (cached !== undefined) return cached;
    const index = verts.length / VERT.stride;
    for (let k = 0; k < VERT.stride; k++) verts.push((at(a, k) + at(b, k)) / 2);
    midpoints.set(key, index);
    return index;
  };
  const out: number[] = [];
  const stack: number[] = [...tris];
  while (stack.length >= 3) {
    const c = stack.pop() ?? 0;
    const b = stack.pop() ?? 0;
    const a = stack.pop() ?? 0;
    const ab = split(a, b);
    const bc = split(b, c);
    const ca = split(c, a);
    if (ab !== null && bc !== null && ca !== null) stack.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    else if (ab !== null && bc !== null) stack.push(ab, b, bc, a, ab, bc, a, bc, c);
    else if (bc !== null && ca !== null) stack.push(bc, c, ca, b, bc, ca, b, ca, a);
    else if (ca !== null && ab !== null) stack.push(ca, a, ab, c, ca, ab, c, ab, b);
    else if (ab !== null) stack.push(a, ab, c, ab, b, c);
    else if (bc !== null) stack.push(a, b, bc, a, bc, c);
    else if (ca !== null) stack.push(a, b, ca, ca, b, c);
    else out.push(a, b, c);
  }
  return out;
}

async function main(): Promise<void> {
  const dir = CS2_BAKE.dir;
  const folder = join(dir, CS2_BAKE.quality);
  const { gltf, bin } = parseGlb(await readFile(join(dir, CS2_BAKE.glb)));
  const rawCollision: unknown = JSON.parse(await readFile(join(dir, CS2_BAKE.collision), 'utf8'));
  if (!isCs2Collision(rawCollision)) throw new Error('Malformed collision.json.');
  const map = decodeCs2Collision(rawCollision);
  const world = new World();
  world.solids.push(...map.solids);
  const [lightmap, sunShadow] = await Promise.all([
    decodeWebp(join(folder, CS2_BAKE.lightmap)),
    decodeWebp(join(folder, CS2_BAKE.sunShadow)),
  ]);

  const textures = await Promise.all(gltf.materials.map((m) => bakeTexture(gltf, m, folder)));
  let missingIndex = -1;
  const sun = map.sun;
  const sunLength = Math.hypot(...sun.direction);
  const sunDir = sun.direction.map((c) => c / sunLength);
  const sunColor = sun.color.map((c) => srgbToLinear(c) * sun.brightness);
  const scale = 1 / CS2_BAKE.metresPerUnit;

  const positions: number[] = [];
  const uvs: number[] = [];
  const light: number[] = [];
  const indices: number[] = [];
  const triangleMaterials: number[] = [];
  const stats = { primitives: 0, baked: 0, props: 0, sunlitProps: 0, startSolidProps: 0, decals: 0 };
  const lm: [number, number, number] = [0, 0, 0];
  const sh: [number, number, number] = [0, 0, 0];

  for (const { node, matrix } of meshNodes(gltf)) {
    const mesh = node.mesh === undefined ? undefined : gltf.meshes[node.mesh];
    for (const primitive of mesh?.primitives ?? []) {
      if ((primitive.mode ?? 4) !== 4) continue; // triangles only
      stats.primitives++;
      const attr = primitive.attributes;
      if (attr.POSITION === undefined) continue;
      const pos = readAccessor(gltf, bin, attr.POSITION).data;
      const count = pos.length / 3;
      const nrm = attr.NORMAL === undefined ? new Float64Array(count * 3) : readAccessor(gltf, bin, attr.NORMAL).data;
      const uv0 = attr.TEXCOORD_0 === undefined ? new Float64Array(count * 2) : readAccessor(gltf, bin, attr.TEXCOORD_0).data;
      const uv1 = attr.TEXCOORD_1 === undefined ? null : readAccessor(gltf, bin, attr.TEXCOORD_1).data;
      const idx =
        primitive.indices === undefined ? Float64Array.from({ length: count }, (_, i) => i) : readAccessor(gltf, bin, primitive.indices).data;

      let materialIndex = primitive.material;
      const material = materialIndex === undefined ? undefined : gltf.materials[materialIndex];
      if (materialIndex === undefined || !material?.extras?.vmat) {
        if (missingIndex < 0) {
          missingIndex = textures.length;
          textures.push(missingTexture());
        }
        materialIndex = missingIndex;
      }
      const texture = textures[materialIndex];
      if (!texture) throw new Error(`Material ${materialIndex} missing.`);
      const mod2x = (texture.flags & MATERIAL_FLAGS.decalMod2x) !== 0;

      // Overlay pushback in exporter-local metres, before the node transform.
      if (texture.flags & MATERIAL_FLAGS.overlay) {
        for (let i = 0; i < pos.length; i++) pos[i] = (pos[i] ?? 0) - (nrm[i] ?? 0) * CS2_BAKE.overlayOffsetMetres;
      }

      // Props: one sun visibility test from the mesh's bounding-box centre.
      let sunlit = false;
      if (!uv1 && !mod2x) {
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < count; i++)
          for (let c = 0; c < 3; c++) {
            const value = pos[i * 3 + c] ?? 0;
            min[c] = Math.min(min[c] ?? 0, value);
            max[c] = Math.max(max[c] ?? 0, value);
          }
        const centre = transformPoint(matrix, ...([0, 1, 2].map((c) => ((min[c] ?? 0) + (max[c] ?? 0)) / 2) as [number, number, number]));
        const [fx, fy, fz] = toGame(...centre, scale);
        const reach = CS2_BAKE.sunTraceDistance;
        const from = vec3(fx, fy, fz);
        const to = vec3(fx + (sun.direction[0] ?? 0) * reach, fy + (sun.direction[1] ?? 0) * reach, fz + (sun.direction[2] ?? 0) * reach);
        const zero = vec3(0, 0, 0);
        const trace = world.trace(from, to, zero, zero);
        sunlit = trace.fraction === 1;
        if (trace.startSolid) stats.startSolidProps++;
        stats.props++;
        if (sunlit) stats.sunlitProps++;
      } else if (uv1) stats.baked++;
      if (mod2x) stats.decals++;

      // Primitives share vertex buffers; keep only the vertices this one references.
      const remap = new Map<number, number>();
      for (const i of idx) if (!remap.has(i)) remap.set(i, remap.size);
      const verts: number[] = [];
      for (const i of remap.keys()) {
        const p = transformPoint(matrix, pos[i * 3] ?? 0, pos[i * 3 + 1] ?? 0, pos[i * 3 + 2] ?? 0);
        const n = toGame(...transformDirection(matrix, nrm[i * 3] ?? 0, nrm[i * 3 + 1] ?? 0, nrm[i * 3 + 2] ?? 0), 1);
        verts.push(...toGame(...p, scale), uv0[i * 2] ?? 0, uv0[i * 2 + 1] ?? 0, uv1?.[i * 2] ?? 0, uv1?.[i * 2 + 1] ?? 0, ...n);
      }
      const local = Array.from(idx, (i) => remap.get(i) ?? 0);
      // Per-vertex light needs vertices about as dense as the lightmap's detail.
      const tris = uv1 && !mod2x ? subdivide(verts, local, CS2_BAKE.lightmapEdgeTexels, lightmap.width, lightmap.height) : local;

      const base = positions.length / 3;
      for (let i = 0; i < verts.length / VERT.stride; i++) {
        const at = (k: number): number => verts[i * VERT.stride + k] ?? 0;
        positions.push(at(VERT.pos), at(VERT.pos + 1), at(VERT.pos + 2));
        uvs.push(at(VERT.uv0), at(VERT.uv0 + 1));
        if (mod2x) {
          light.push(1, 1, 1);
          continue;
        }
        const n = [at(VERT.normal), at(VERT.normal + 1), at(VERT.normal + 2)] as const;
        const nLength = Math.hypot(...n) || 1;
        const nDotL = Math.max(0, (n[0] * (sunDir[0] ?? 0) + n[1] * (sunDir[1] ?? 0) + n[2] * (sunDir[2] ?? 0)) / nLength);
        if (uv1) {
          // Baked: irradiance * lightmapScale + sun * N.L * baked sun shadow + ambient floor.
          sampleBilinear(lightmap, at(VERT.uv1), at(VERT.uv1 + 1), lm, true);
          sampleBilinear(sunShadow, at(VERT.uv1), at(VERT.uv1 + 1), sh, false);
          for (let c = 0; c < 3; c++) {
            light.push(lm[c] * map.lightmapScale + (sunColor[c] ?? 0) * nDotL * sh[0] + CS2_BAKE.ambientFloor);
          }
        } else {
          // Props: constant bounce light, sun on or off for the whole mesh.
          for (let c = 0; c < 3; c++) {
            light.push((sunlit ? (sunColor[c] ?? 0) * nDotL : 0) + CS2_BAKE.ambientFloor + CS2_BAKE.propIrradiance);
          }
        }
      }
      for (let t = 0; t + 2 < tris.length; t += 3) {
        indices.push(base + (tris[t] ?? 0), base + (tris[t + 1] ?? 0), base + (tris[t + 2] ?? 0));
        triangleMaterials.push(materialIndex);
      }
    }
  }

  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const c = i % 3;
    min[c] = Math.min(min[c], positions[i] ?? 0);
    max[c] = Math.max(max[c], positions[i] ?? 0);
  }
  const baked: TexturedMesh = {
    positions: Float32Array.from(positions),
    uvs: Float32Array.from(uvs),
    light: Float32Array.from(light),
    indices: Uint32Array.from(indices),
    triangleMaterials: Uint16Array.from(triangleMaterials),
    textures,
    bounds: { min, max },
  };
  const out = join(dir, MAP_MESH_FILE.name);
  const bytes = encodeMapMesh(baked);
  await writeFile(out, bytes);
  console.log(
    `${out}: ${bytes.byteLength} bytes, ${positions.length / 3} vertices, ${indices.length / 3} triangles, ${textures.length} materials`,
  );
  console.log(`primitives ${stats.primitives}: baked ${stats.baked}, props ${stats.props} (sunlit ${stats.sunlitProps}, trace starts in solid ${stats.startSolidProps}), mod2x decals ${stats.decals}`);
  console.log(`bounds min ${min.map((v) => v.toFixed(1)).join(' ')} max ${max.map((v) => v.toFixed(1)).join(' ')}`);
}

await main();
