// Textured path: chunk culling, near clipping, perspective-correct UV and light, three passes.
import { MAP_MESH_DISPLAY, MATERIAL_FLAGS } from '../map-mesh/map-mesh.config';
import { RENDER_CAMERA, RENDER_RASTER } from './render.config';
import { shadeLinear } from './texel-shader';
import { CHUNK_RANGE_STRIDE, TEXTURED_PASS, VERTEX_STRIDE, type TexturedPass, type TexturedWorld } from './textured-world';
import type { ViewState } from './view-state';

const NEAR = RENDER_CAMERA.near;
const BYTE_MAX = 255;
const OVERLAY_BIAS = 1 + MAP_MESH_DISPLAY.overlayDepthBias;
/** Floats per vertex in the clip scratch: view x, y, z, u, v, light r, g, b. */
const CLIP_STRIDE = 8;
const CLIP_MAX_VERTS = 4;

/** How a triangle's pixels combine with the framebuffer. Opaque writes depth; the others do not. */
const PIXEL_MODE = { opaque: 0, blend: 1, mod2x: 2 } as const;
type PixelMode = (typeof PIXEL_MODE)[keyof typeof PIXEL_MODE];

function pixelModeOf(flags: number, translucent: boolean): PixelMode {
  if (flags & MATERIAL_FLAGS.decalMod2x) return PIXEL_MODE.mod2x;
  return translucent ? PIXEL_MODE.blend : PIXEL_MODE.opaque;
}

export class TexturedRasterizer {
  private width = 0;
  private height = 0;
  private color = new Uint32Array(0);
  private invZ = new Float32Array(0);
  private visibleCount = 0;

  /** One triangle (3 vertices), then up to 4 after near clipping. */
  private readonly tri = new Float64Array(3 * CLIP_STRIDE);
  private readonly clip = new Float64Array(CLIP_MAX_VERTS * CLIP_STRIDE);

  // Current material.
  private texOffset = 0;
  private texW = 1;
  private texH = 1;
  /** w - 1 for power-of-two sizes, else -1 (modulo wrap). */
  private texMaskW = 0;
  private texMaskH = 0;
  private alphaCutoff = 0;
  private opacity = 1;
  private mode: PixelMode = PIXEL_MODE.opaque;
  private alphaTest = false;
  private depthBias = 1;

  constructor(private readonly view: ViewState) {}

  bind(width: number, height: number, color: Uint32Array, invZ: Float32Array): void {
    this.width = width;
    this.height = height;
    this.color = color;
    this.invZ = invZ;
  }

  /** Culls chunks, sorts the visible ones near to far, and moves their vertices to view space. */
  beginFrame(world: TexturedWorld, cullDistance: number): void {
    const { chunkBounds, chunkRanges, vertexData, viewX, viewY, viewZ, visible, visibleKey } = world;
    const { camX, camY, camZ, rx, rz, ux, uy, uz, fx, fy, fz } = this.view;
    let count = 0;
    for (let c = 0; c < world.chunkCount; c++) {
      const b = c * 6;
      const minX = chunkBounds[b] ?? 0, minY = chunkBounds[b + 1] ?? 0, minZ = chunkBounds[b + 2] ?? 0;
      const maxX = chunkBounds[b + 3] ?? 0, maxY = chunkBounds[b + 4] ?? 0, maxZ = chunkBounds[b + 5] ?? 0;
      if (!this.view.boxVisible(minX, minY, minZ, maxX, maxY, maxZ, cullDistance)) continue;
      // Insertion by distance to the box centre: near chunks first fill depth and save shading.
      const dx = (minX + maxX) / 2 - camX;
      const dy = (minY + maxY) / 2 - camY;
      const dz = (minZ + maxZ) / 2 - camZ;
      const key = dx * dx + dy * dy + dz * dz;
      let at = count++;
      while (at > 0 && (visibleKey[at - 1] ?? 0) > key) {
        visible[at] = visible[at - 1] ?? 0;
        visibleKey[at] = visibleKey[at - 1] ?? 0;
        at--;
      }
      visible[at] = c;
      visibleKey[at] = key;
      const r = c * CHUNK_RANGE_STRIDE;
      const vEnd = chunkRanges[r + 1] ?? 0;
      for (let v = chunkRanges[r] ?? 0; v < vEnd; v++) {
        const o = v * VERTEX_STRIDE;
        const px = (vertexData[o] ?? 0) - camX;
        const py = (vertexData[o + 1] ?? 0) - camY;
        const pz = (vertexData[o + 2] ?? 0) - camZ;
        viewX[v] = px * rx + pz * rz;
        viewY[v] = px * ux + py * uy + pz * uz;
        viewZ[v] = px * fx + py * fy + pz * fz;
      }
    }
    this.visibleCount = count;
  }

  /** Draws one pass over the chunks found by beginFrame. */
  drawPass(world: TexturedWorld, pass: TexturedPass): void {
    const { chunkRanges, indices, triMaterial, triPlane, vertexData, viewX, viewY, viewZ, visible, materials } = world;
    const { camX, camY, camZ } = this.view;
    const tri = this.tri;
    const translucent = pass !== TEXTURED_PASS.opaque;
    let material = -1;
    for (let k = 0; k < this.visibleCount; k++) {
      const r = (visible[k] ?? 0) * CHUNK_RANGE_STRIDE;
      const tEnd = chunkRanges[r + 3 + pass] ?? 0;
      for (let t = chunkRanges[r + 2 + pass] ?? 0; t < tEnd; t++) {
        const p = t * 4;
        // World-space backface cull: the camera must be on the CCW-front side of the plane.
        if ((triPlane[p] ?? 0) * camX + (triPlane[p + 1] ?? 0) * camY + (triPlane[p + 2] ?? 0) * camZ <= (triPlane[p + 3] ?? 0)) continue;
        const i0 = indices[t * 3] ?? 0;
        const i1 = indices[t * 3 + 1] ?? 0;
        const i2 = indices[t * 3 + 2] ?? 0;
        const z0 = viewZ[i0] ?? 0;
        const z1 = viewZ[i1] ?? 0;
        const z2 = viewZ[i2] ?? 0;
        if (z0 < NEAR && z1 < NEAR && z2 < NEAR) continue;
        const m = triMaterial[t] ?? 0;
        if (m !== material) {
          material = m;
          this.useMaterial(world, m, translucent);
        }
        for (let j = 0; j < 3; j++) {
          const i = j === 0 ? i0 : j === 1 ? i1 : i2;
          const o = j * CLIP_STRIDE;
          const s = i * VERTEX_STRIDE;
          tri[o] = viewX[i] ?? 0;
          tri[o + 1] = viewY[i] ?? 0;
          tri[o + 2] = viewZ[i] ?? 0;
          tri[o + 3] = vertexData[s + 3] ?? 0;
          tri[o + 4] = vertexData[s + 4] ?? 0;
          tri[o + 5] = vertexData[s + 5] ?? 0;
          tri[o + 6] = vertexData[s + 6] ?? 0;
          tri[o + 7] = vertexData[s + 7] ?? 0;
        }
        if (z0 >= NEAR && z1 >= NEAR && z2 >= NEAR) this.fill(tri, 0, CLIP_STRIDE, 2 * CLIP_STRIDE, materials.linear, materials.srgb, materials.alpha);
        else this.clipAndFill(materials.linear, materials.srgb, materials.alpha);
      }
    }
  }

  private useMaterial(world: TexturedWorld, m: number, translucent: boolean): void {
    const mats = world.materials;
    const w = mats.width[m] ?? 1;
    const h = mats.height[m] ?? 1;
    const flags = mats.flags[m] ?? 0;
    this.texOffset = mats.offset[m] ?? 0;
    this.texW = w;
    this.texH = h;
    this.texMaskW = (w & (w - 1)) === 0 ? w - 1 : -1;
    this.texMaskH = (h & (h - 1)) === 0 ? h - 1 : -1;
    this.alphaCutoff = mats.alphaCutoff[m] ?? 0;
    this.opacity = mats.opacity[m] ?? 1;
    this.mode = pixelModeOf(flags, translucent);
    this.alphaTest = (flags & MATERIAL_FLAGS.alphaTest) !== 0;
    this.depthBias = flags & MATERIAL_FLAGS.overlay ? OVERLAY_BIAS : 1;
  }

  /** Sutherland–Hodgman against z = NEAR on this.tri, then a fan into fill. */
  private clipAndFill(linear: Float32Array, srgb: Uint8Array, alpha: Uint8Array): void {
    const tri = this.tri;
    const out = this.clip;
    let n = 0;
    for (let e = 0; e < 3; e++) {
      const a = e * CLIP_STRIDE;
      const b = ((e + 1) % 3) * CLIP_STRIDE;
      const az = tri[a + 2] ?? 0;
      const bz = tri[b + 2] ?? 0;
      const aIn = az >= NEAR;
      if (aIn) {
        for (let j = 0; j < CLIP_STRIDE; j++) out[n * CLIP_STRIDE + j] = tri[a + j] ?? 0;
        n++;
      }
      if (aIn !== bz >= NEAR) {
        const s = (NEAR - az) / (bz - az);
        for (let j = 0; j < CLIP_STRIDE; j++) {
          const av = tri[a + j] ?? 0;
          out[n * CLIP_STRIDE + j] = av + ((tri[b + j] ?? 0) - av) * s;
        }
        out[n * CLIP_STRIDE + 2] = NEAR;
        n++;
      }
    }
    for (let k = 1; k < n - 1; k++) this.fill(out, 0, k * CLIP_STRIDE, (k + 1) * CLIP_STRIDE, linear, srgb, alpha);
  }

  /** Projects and fills one triangle whose vertices sit at o0, o1, o2 in buf, all past the near plane. */
  private fill(buf: Float64Array, o0: number, o1: number, o2: number, linear: Float32Array, srgb: Uint8Array, alphaBuf: Uint8Array): void {
    const { focal, halfW, halfH } = this.view;
    const iz0 = 1 / (buf[o0 + 2] ?? 1);
    let iz1 = 1 / (buf[o1 + 2] ?? 1);
    let iz2 = 1 / (buf[o2 + 2] ?? 1);
    const sx0 = halfW + (buf[o0] ?? 0) * focal * iz0;
    const sy0 = halfH - (buf[o0 + 1] ?? 0) * focal * iz0;
    let sx1 = halfW + (buf[o1] ?? 0) * focal * iz1;
    let sy1 = halfH - (buf[o1 + 1] ?? 0) * focal * iz1;
    let sx2 = halfW + (buf[o2] ?? 0) * focal * iz2;
    let sy2 = halfH - (buf[o2 + 1] ?? 0) * focal * iz2;
    let area = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
    if (area < 0) {
      let tmp = sx1; sx1 = sx2; sx2 = tmp;
      tmp = sy1; sy1 = sy2; sy2 = tmp;
      tmp = iz1; iz1 = iz2; iz2 = tmp;
      tmp = o1; o1 = o2; o2 = tmp;
      area = -area;
    }
    if (area < RENDER_RASTER.minArea) return;
    const width = this.width;
    const minX = Math.max(0, Math.ceil(Math.min(sx0, sx1, sx2) - 0.5));
    const maxX = Math.min(width - 1, Math.floor(Math.max(sx0, sx1, sx2) - 0.5));
    const minY = Math.max(0, Math.ceil(Math.min(sy0, sy1, sy2) - 0.5));
    const maxY = Math.min(this.height - 1, Math.floor(Math.max(sy0, sy1, sy2) - 0.5));
    if (minX > maxX || minY > maxY) return;

    // Attributes over z, affine in screen space: u, v, light r, g, b.
    const u0 = (buf[o0 + 3] ?? 0) * iz0, u1 = (buf[o1 + 3] ?? 0) * iz1, u2 = (buf[o2 + 3] ?? 0) * iz2;
    const v0 = (buf[o0 + 4] ?? 0) * iz0, v1 = (buf[o1 + 4] ?? 0) * iz1, v2 = (buf[o2 + 4] ?? 0) * iz2;
    const r0 = (buf[o0 + 5] ?? 0) * iz0, r1 = (buf[o1 + 5] ?? 0) * iz1, r2 = (buf[o2 + 5] ?? 0) * iz2;
    const g0 = (buf[o0 + 6] ?? 0) * iz0, g1 = (buf[o1 + 6] ?? 0) * iz1, g2 = (buf[o2 + 6] ?? 0) * iz2;
    const b0 = (buf[o0 + 7] ?? 0) * iz0, b1 = (buf[o1 + 7] ?? 0) * iz1, b2 = (buf[o2 + 7] ?? 0) * iz2;

    // Edge functions, positive inside: e0 opposite v0 (v1→v2), e1 (v2→v0), e2 (v0→v1).
    const ea0 = sy1 - sy2, eb0 = sx2 - sx1;
    const ea1 = sy2 - sy0, eb1 = sx0 - sx2;
    const ea2 = sy0 - sy1, eb2 = sx1 - sx0;
    const inv = 1 / area;
    const dIz = (ea0 * iz0 + ea1 * iz1 + ea2 * iz2) * inv;
    const dU = (ea0 * u0 + ea1 * u1 + ea2 * u2) * inv;
    const dV = (ea0 * v0 + ea1 * v1 + ea2 * v2) * inv;
    const dR = (ea0 * r0 + ea1 * r1 + ea2 * r2) * inv;
    const dG = (ea0 * g0 + ea1 * g1 + ea2 * g2) * inv;
    const dB = (ea0 * b0 + ea1 * b1 + ea2 * b2) * inv;
    const px = minX + 0.5;
    let py = minY + 0.5;
    let w0Row = ea0 * (px - sx1) + eb0 * (py - sy1);
    let w1Row = ea1 * (px - sx2) + eb1 * (py - sy2);
    let w2Row = ea2 * (px - sx0) + eb2 * (py - sy0);

    const invZ = this.invZ;
    const colorBuf = this.color;
    const eps = -RENDER_RASTER.edgeSlack * area;
    const { texOffset, texW, texH, texMaskW, texMaskH, alphaCutoff, opacity, mode, alphaTest, depthBias } = this;
    // Opaque and alpha-only-tested pixels skip the alpha read unless they need it.
    const readAlpha = mode === PIXEL_MODE.blend || alphaTest;
    for (let y = minY; y <= maxY; y++, py += 1) {
      let xl = minX;
      let xr = maxX;
      let empty = false;
      for (let e = 0; e < 3 && !empty; e++) {
        const a = e === 0 ? ea0 : e === 1 ? ea1 : ea2;
        const w = e === 0 ? w0Row : e === 1 ? w1Row : w2Row;
        if (a > 0) {
          if (w < eps) {
            const s = minX + Math.ceil((eps - w) / a);
            if (s > xl) xl = s;
          }
        } else if (a < 0) {
          const s = minX + Math.floor((w - eps) / -a);
          if (s < xr) xr = s;
        } else if (w < eps) {
          empty = true;
        }
      }
      if (!empty && xl <= xr) {
        // Barycentric weights (unnormalised) at the span start give each attribute's start value.
        const k = xl - minX;
        const w0 = w0Row + ea0 * k;
        const w1 = w1Row + ea1 * k;
        const w2 = w2Row + ea2 * k;
        let iz = (w0 * iz0 + w1 * iz1 + w2 * iz2) * inv;
        let uq = (w0 * u0 + w1 * u1 + w2 * u2) * inv;
        let vq = (w0 * v0 + w1 * v1 + w2 * v2) * inv;
        let rq = (w0 * r0 + w1 * r1 + w2 * r2) * inv;
        let gq = (w0 * g0 + w1 * g1 + w2 * g2) * inv;
        let bq = (w0 * b0 + w1 * b1 + w2 * b2) * inv;
        const end = y * width + xr;
        for (let i = y * width + xl; i <= end; i++, iz += dIz, uq += dU, vq += dV, rq += dR, gq += dG, bq += dB) {
          const dst = invZ[i] ?? 0;
          if (mode === PIXEL_MODE.opaque ? iz <= dst : iz * depthBias < dst) continue;
          const z = 1 / iz;
          const fu = Math.floor(uq * z * texW);
          const fv = Math.floor(vq * z * texH);
          let tx: number;
          let ty: number;
          if (texMaskW >= 0) tx = fu & texMaskW;
          else {
            tx = fu % texW;
            if (tx < 0) tx += texW;
          }
          if (texMaskH >= 0) ty = fv & texMaskH;
          else {
            ty = fv % texH;
            if (ty < 0) ty += texH;
          }
          const texel = texOffset + ty * texW + tx;
          const t3 = texel * 3;
          if (mode === PIXEL_MODE.mod2x) {
            // Source mod2x: dst · 2 · tex, byte-truncated like the reference's Uint8Array store.
            const c = colorBuf[i] ?? 0;
            const r = Math.min(BYTE_MAX, (((c >> 16) & 0xff) * 2 * (srgb[t3] ?? 0)) / BYTE_MAX) | 0;
            const g = Math.min(BYTE_MAX, (((c >> 8) & 0xff) * 2 * (srgb[t3 + 1] ?? 0)) / BYTE_MAX) | 0;
            const b = Math.min(BYTE_MAX, ((c & 0xff) * 2 * (srgb[t3 + 2] ?? 0)) / BYTE_MAX) | 0;
            colorBuf[i] = (r << 16) | (g << 8) | b;
            continue;
          }
          let alpha = 1;
          if (readAlpha) {
            alpha = ((alphaBuf[texel] ?? BYTE_MAX) / BYTE_MAX) * opacity;
            if (alphaTest && alpha < alphaCutoff) continue;
          }
          const shaded = shadeLinear(linear[t3] ?? 0, linear[t3 + 1] ?? 0, linear[t3 + 2] ?? 0, rq * z, gq * z, bq * z);
          if (mode === PIXEL_MODE.blend) {
            const c = colorBuf[i] ?? 0;
            const ia = 1 - alpha;
            const r = Math.round(((c >> 16) & 0xff) * ia + ((shaded >> 16) & 0xff) * alpha);
            const g = Math.round(((c >> 8) & 0xff) * ia + ((shaded >> 8) & 0xff) * alpha);
            const b = Math.round((c & 0xff) * ia + (shaded & 0xff) * alpha);
            colorBuf[i] = (r << 16) | (g << 8) | b;
          } else {
            colorBuf[i] = shaded;
            invZ[i] = iz;
          }
        }
      }
      w0Row += eb0;
      w1Row += eb1;
      w2Row += eb2;
    }
  }
}
