// Turns the baked textured map mesh into chunked, pass-sorted triangles for the rasterizer.
import { MATERIAL_FLAGS } from '../map-mesh/map-mesh.config';
import type { TexturedMesh } from '../map-mesh/map-mesh.types';
import { SRGB_BYTE_TO_LINEAR } from '../map-mesh/shade-texel';
import { PREPARED_WORLD_KIND, RENDER_TEXTURED } from './render.config';
import type { PreparedWorld } from './render.types';

/** Draw order: opaque and alpha-tested, then overlays and decals, then blended. */
export const TEXTURED_PASS = { opaque: 0, overlay: 1, blend: 2 } as const;
export type TexturedPass = (typeof TEXTURED_PASS)[keyof typeof TEXTURED_PASS];
const PASS_COUNT = 3;

/** Floats per vertex in vertexData: x, y, z, u, v, light r, g, b. */
export const VERTEX_STRIDE = 8;
/** Per chunk in chunkRanges: vertexStart, vertexEnd, then a triangle start per pass and the end. */
export const CHUNK_RANGE_STRIDE = 2 + PASS_COUNT + 1;
const BOUNDS_STRIDE = 6;

export function passOf(flags: number): TexturedPass {
  if (flags & (MATERIAL_FLAGS.overlay | MATERIAL_FLAGS.decalMod2x)) return TEXTURED_PASS.overlay;
  if (flags & MATERIAL_FLAGS.blend) return TEXTURED_PASS.blend;
  return TEXTURED_PASS.opaque;
}

/** True when the material's triangles are drawn from both sides. */
function drawsBothSides(flags: number): boolean {
  if (flags & MATERIAL_FLAGS.doubleSided) return true;
  return RENDER_TEXTURED.doubleSidedAlpha && (flags & (MATERIAL_FLAGS.blend | MATERIAL_FLAGS.alphaTest)) !== 0;
}

/** Renderer-owned textured world. Arrays are flat; vertices and triangles are grouped by chunk. */
export class TexturedWorld implements PreparedWorld {
  readonly kind = PREPARED_WORLD_KIND.textured;
  /** Scratch view-space coordinates, one per vertex, reused every frame. */
  readonly viewX: Float32Array;
  readonly viewY: Float32Array;
  readonly viewZ: Float32Array;
  /** Scratch: indices of chunks visible this frame, and their sort keys. */
  readonly visible: Uint32Array;
  readonly visibleKey: Float32Array;

  constructor(
    /** VERTEX_STRIDE floats per vertex. */
    readonly vertexData: Float32Array,
    /** Three vertex indices per triangle. */
    readonly indices: Uint32Array,
    /** Material id per triangle. */
    readonly triMaterial: Uint16Array,
    /** Plane (nx, ny, nz, dist) per triangle, CCW front; (0, 0, 0, -1) on two-sided triangles so the cull never fires. */
    readonly triPlane: Float32Array,
    /** CHUNK_RANGE_STRIDE entries per chunk. */
    readonly chunkRanges: Uint32Array,
    /** minX, minY, minZ, maxX, maxY, maxZ per chunk. */
    readonly chunkBounds: Float32Array,
    readonly chunkCount: number,
    readonly triangleCount: number,
    readonly materials: TexturedMaterials,
  ) {
    const vertexCount = vertexData.length / VERTEX_STRIDE;
    this.viewX = new Float32Array(vertexCount);
    this.viewY = new Float32Array(vertexCount);
    this.viewZ = new Float32Array(vertexCount);
    this.visible = new Uint32Array(chunkCount);
    this.visibleKey = new Float32Array(chunkCount);
  }
}

/** All textures packed together, indexed by material id. */
export interface TexturedMaterials {
  /** Texel offset of each material in the packed arrays. */
  readonly offset: Uint32Array;
  readonly width: Uint16Array;
  readonly height: Uint16Array;
  readonly flags: Uint8Array;
  readonly alphaCutoff: Float64Array;
  readonly opacity: Float64Array;
  /** Linear albedo per texel and channel (SRGB_BYTE_TO_LINEAR of the sRGB byte). */
  readonly linear: Float32Array;
  /** sRGB bytes per texel and channel, for mod2x decals. */
  readonly srgb: Uint8Array;
  /** Alpha byte per texel, 255 where the material has none. */
  readonly alpha: Uint8Array;
}

function packMaterials(mesh: TexturedMesh): TexturedMaterials {
  const count = mesh.textures.length;
  const offset = new Uint32Array(count);
  let texels = 0;
  mesh.textures.forEach((tex, m) => {
    offset[m] = texels;
    texels += tex.width * tex.height;
  });
  const materials: TexturedMaterials = {
    offset,
    width: new Uint16Array(count),
    height: new Uint16Array(count),
    flags: new Uint8Array(count),
    alphaCutoff: new Float64Array(count),
    opacity: new Float64Array(count),
    linear: new Float32Array(texels * 3),
    srgb: new Uint8Array(texels * 3),
    alpha: new Uint8Array(texels).fill(255),
  };
  mesh.textures.forEach((tex, m) => {
    const base = offset[m] ?? 0;
    materials.width[m] = tex.width;
    materials.height[m] = tex.height;
    materials.flags[m] = tex.flags;
    materials.alphaCutoff[m] = tex.alphaCutoff;
    materials.opacity[m] = tex.opacity;
    materials.srgb.set(tex.rgb, base * 3);
    for (let i = 0; i < tex.rgb.length; i++) materials.linear[base * 3 + i] = SRGB_BYTE_TO_LINEAR[tex.rgb[i] ?? 0] ?? 0;
    if (tex.alpha) materials.alpha.set(tex.alpha, base);
  });
  return materials;
}

export function buildTexturedWorld(mesh: TexturedMesh): TexturedWorld {
  const { positions, uvs, light, indices: srcIndices, triangleMaterials } = mesh;
  const materials = packMaterials(mesh);
  const size = RENDER_TEXTURED.chunkSize;
  const p = (i: number, axis: number): number => positions[i * 3 + axis] ?? 0;

  // Bucket non-degenerate triangles by centroid chunk, then by pass.
  const chunks = new Map<string, number[][]>();
  const srcTriCount = srcIndices.length / 3;
  for (let t = 0; t < srcTriCount; t++) {
    const i0 = srcIndices[t * 3] ?? 0;
    const i1 = srcIndices[t * 3 + 1] ?? 0;
    const i2 = srcIndices[t * 3 + 2] ?? 0;
    const ex1 = p(i1, 0) - p(i0, 0), ey1 = p(i1, 1) - p(i0, 1), ez1 = p(i1, 2) - p(i0, 2);
    const ex2 = p(i2, 0) - p(i0, 0), ey2 = p(i2, 1) - p(i0, 1), ez2 = p(i2, 2) - p(i0, 2);
    const nx = ey1 * ez2 - ez1 * ey2;
    const ny = ez1 * ex2 - ex1 * ez2;
    const nz = ex1 * ey2 - ey1 * ex2;
    if (Math.hypot(nx, ny, nz) < RENDER_TEXTURED.minDoubledArea) continue;
    const material = triangleMaterials[t] ?? 0;
    if (material >= materials.flags.length) continue;
    const cx = (p(i0, 0) + p(i1, 0) + p(i2, 0)) / 3;
    const cy = (p(i0, 1) + p(i1, 1) + p(i2, 1)) / 3;
    const cz = (p(i0, 2) + p(i1, 2) + p(i2, 2)) / 3;
    const key = `${Math.floor(cx / size)},${Math.floor(cy / size)},${Math.floor(cz / size)}`;
    let passes = chunks.get(key);
    if (!passes) {
      passes = Array.from({ length: PASS_COUNT }, () => []);
      chunks.set(key, passes);
    }
    passes[passOf(materials.flags[material] ?? 0)]?.push(t);
  }

  // Each chunk gets its own copy of the vertices it uses, so a visible chunk transforms only those.
  let triCount = 0;
  for (const passes of chunks.values()) for (const list of passes) triCount += list.length;

  // Three vertices per triangle is the upper bound; trimmed after filling.
  const vertexData = new Float32Array(triCount * 3 * VERTEX_STRIDE);
  const indices = new Uint32Array(triCount * 3);
  const triMaterial = new Uint16Array(triCount);
  const triPlane = new Float32Array(triCount * 4);
  const chunkCount = chunks.size;
  const chunkRanges = new Uint32Array(chunkCount * CHUNK_RANGE_STRIDE);
  const chunkBounds = new Float32Array(chunkCount * BOUNDS_STRIDE);

  let v = 0;
  let t = 0;
  let c = 0;
  for (const passes of chunks.values()) {
    const vStart = v;
    const local = new Map<number, number>();
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const r = c * CHUNK_RANGE_STRIDE;
    chunkRanges[r] = vStart;
    passes.forEach((list, pass) => {
      chunkRanges[r + 2 + pass] = t;
      for (const src of list) {
        const material = triangleMaterials[src] ?? 0;
        for (let k = 0; k < 3; k++) {
          const i = srcIndices[src * 3 + k] ?? 0;
          let at = local.get(i);
          if (at === undefined) {
            at = v++;
            local.set(i, at);
            const o = at * VERTEX_STRIDE;
            const x = p(i, 0), y = p(i, 1), z = p(i, 2);
            vertexData[o] = x;
            vertexData[o + 1] = y;
            vertexData[o + 2] = z;
            vertexData[o + 3] = uvs[i * 2] ?? 0;
            vertexData[o + 4] = uvs[i * 2 + 1] ?? 0;
            vertexData[o + 5] = light[i * 3] ?? 0;
            vertexData[o + 6] = light[i * 3 + 1] ?? 0;
            vertexData[o + 7] = light[i * 3 + 2] ?? 0;
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (z < minZ) minZ = z;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
            if (z > maxZ) maxZ = z;
          }
          indices[t * 3 + k] = at;
        }
        triMaterial[t] = material;
        if (!drawsBothSides(materials.flags[material] ?? 0)) {
          const i0 = srcIndices[src * 3] ?? 0;
          const i1 = srcIndices[src * 3 + 1] ?? 0;
          const i2 = srcIndices[src * 3 + 2] ?? 0;
          const ex1 = p(i1, 0) - p(i0, 0), ey1 = p(i1, 1) - p(i0, 1), ez1 = p(i1, 2) - p(i0, 2);
          const ex2 = p(i2, 0) - p(i0, 0), ey2 = p(i2, 1) - p(i0, 1), ez2 = p(i2, 2) - p(i0, 2);
          const nx = ey1 * ez2 - ez1 * ey2;
          const ny = ez1 * ex2 - ex1 * ez2;
          const nz = ex1 * ey2 - ey1 * ex2;
          const len = Math.hypot(nx, ny, nz);
          triPlane[t * 4] = nx / len;
          triPlane[t * 4 + 1] = ny / len;
          triPlane[t * 4 + 2] = nz / len;
          triPlane[t * 4 + 3] = (nx * p(i0, 0) + ny * p(i0, 1) + nz * p(i0, 2)) / len;
        } else {
          // 0·cam > -1 always holds, so two-sided triangles pass the cull test.
          triPlane[t * 4 + 3] = -1;
        }
        t++;
      }
    });
    chunkRanges[r + 1] = v;
    chunkRanges[r + 2 + PASS_COUNT] = t;
    chunkBounds.set([minX, minY, minZ, maxX, maxY, maxZ], c * BOUNDS_STRIDE);
    c++;
  }

  return new TexturedWorld(
    vertexData.slice(0, v * VERTEX_STRIDE),
    indices,
    triMaterial,
    triPlane,
    chunkRanges,
    chunkBounds,
    chunkCount,
    triCount,
    materials,
  );
}
