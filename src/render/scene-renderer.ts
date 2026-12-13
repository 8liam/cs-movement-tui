// Software rasterizer: chunk frustum culling, near clipping, z-buffer, flat shading, fog.
import { RENDER_CAMERA, RENDER_LIMITS, RENDER_POST, RENDER_RASTER } from './render.config';
import type { DynamicBox, Framebuffer, PaintedBrush, PreparedWorld, RenderScene, SceneRenderer, ViewCamera } from './render.types';
import { shadeRgb } from './shading';
import { InternalWorld, buildWorld } from './world-builder';

const DEG2RAD = Math.PI / 180;
const NEAR = RENDER_CAMERA.near;

class SoftwareRenderer implements SceneRenderer {
  private width = 0;
  private height = 0;
  private fb: Framebuffer = { width: 0, height: 0, color: new Uint32Array(0), depth: new Float32Array(0) };
  /** 1/viewZ per pixel; 0 where nothing was drawn. */
  private invZ = new Float32Array(0);
  /** View-ray length per unit view depth at each pixel, for radial fog. */
  private rayScale = new Float32Array(0);
  private rayScaleFocal = -1;

  // Per-frame camera state.
  private camX = 0;
  private camY = 0;
  private camZ = 0;
  private rx = 0;
  private rz = 0;
  private ux = 0;
  private uy = 0;
  private uz = 0;
  private fx = 0;
  private fy = 0;
  private fz = 0;
  private focal = 1;
  private halfW = 0;
  private halfH = 0;

  /** Near-clip scratch: up to 4 view-space vertices (xyz) out of a clipped triangle. */
  private readonly clipOut = new Float32Array(12);

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.fb = { width: w, height: h, color: new Uint32Array(w * h), depth: new Float32Array(w * h).fill(Infinity) };
    this.invZ = new Float32Array(w * h);
    this.rayScale = new Float32Array(w * h);
    this.rayScaleFocal = -1;
  }

  prepareWorld(brushes: readonly PaintedBrush[]): PreparedWorld {
    return buildWorld(brushes);
  }

  render(camera: ViewCamera, scene: RenderScene): Framebuffer {
    const world = scene.world;
    if (!(world instanceof InternalWorld)) throw new Error("render: scene.world was not made by this renderer's prepareWorld.");
    this.setupCamera(camera);
    this.invZ.fill(0);
    this.drawWorld(world, scene);
    const boxCount = Math.min(scene.boxes.length, RENDER_LIMITS.maxBoxes);
    for (let i = 0; i < boxCount; i++) {
      const box = scene.boxes[i];
      if (box) this.drawBox(box);
    }
    this.postProcess(scene);
    return this.fb;
  }

  private setupCamera(camera: ViewCamera): void {
    const yaw = camera.yaw * DEG2RAD;
    const pitch = camera.pitch * DEG2RAD;
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    // three.js rotation order YXZ: R = Ry(yaw)·Rx(pitch), camera looks down its local -Z.
    this.rx = cy;
    this.rz = -sy;
    this.ux = sy * sp;
    this.uy = cp;
    this.uz = cy * sp;
    this.fx = -sy * cp;
    this.fy = sp;
    this.fz = -cy * cp;
    this.camX = camera.position.x;
    this.camY = camera.position.y;
    this.camZ = camera.position.z;
    // Hor+: the CS fov is horizontal at 4:3, so the vertical fov is fixed and width follows aspect.
    const vfov = 2 * Math.atan(Math.tan((camera.fov * DEG2RAD) / 2) * RENDER_CAMERA.fovAspect);
    this.halfW = this.width / 2;
    this.halfH = this.height / 2;
    this.focal = this.halfH / Math.tan(vfov / 2);
    if (this.focal !== this.rayScaleFocal) this.buildRayScale();
  }

  private buildRayScale(): void {
    const { width, height, focal } = this;
    for (let y = 0; y < height; y++) {
      const dy = (y + 0.5 - this.halfH) / focal;
      for (let x = 0; x < width; x++) {
        const dx = (x + 0.5 - this.halfW) / focal;
        this.rayScale[y * width + x] = Math.sqrt(1 + dx * dx + dy * dy);
      }
    }
    this.rayScaleFocal = focal;
  }

  /** False when the AABB is wholly outside one of the five frustum planes (or past full fog). */
  private boxVisible(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, cullDistance: number): boolean {
    const tx = this.halfW / this.focal;
    const ty = this.halfH / this.focal;
    const { rx, rz, ux, uy, uz, fx, fy, fz, camX, camY, camZ } = this;
    // Inward plane normals through the camera: near (offset by NEAR), left, right, bottom, top.
    for (let p = 0; p < 5; p++) {
      let nx: number;
      let ny: number;
      let nz: number;
      let offset = 0;
      switch (p) {
        case 0:
          nx = fx; ny = fy; nz = fz; offset = NEAR;
          break;
        case 1:
          nx = rx + fx * tx; ny = fy * tx; nz = rz + fz * tx;
          break;
        case 2:
          nx = -rx + fx * tx; ny = fy * tx; nz = -rz + fz * tx;
          break;
        case 3:
          nx = ux + fx * ty; ny = uy + fy * ty; nz = uz + fz * ty;
          break;
        default:
          nx = -ux + fx * ty; ny = -uy + fy * ty; nz = -uz + fz * ty;
      }
      const px = nx >= 0 ? maxX : minX;
      const py = ny >= 0 ? maxY : minY;
      const pz = nz >= 0 ? maxZ : minZ;
      if (nx * (px - camX) + ny * (py - camY) + nz * (pz - camZ) < offset) return false;
    }
    if (cullDistance < Infinity) {
      const dx = camX < minX ? minX - camX : camX > maxX ? camX - maxX : 0;
      const dy = camY < minY ? minY - camY : camY > maxY ? camY - maxY : 0;
      const dz = camZ < minZ ? minZ - camZ : camZ > maxZ ? camZ - maxZ : 0;
      if (dx * dx + dy * dy + dz * dz > cullDistance * cullDistance) return false;
    }
    return true;
  }

  private drawWorld(world: InternalWorld, scene: RenderScene): void {
    const { positions, indices, triColor, triPlane, chunkRanges, chunkBounds, viewX, viewY, viewZ } = world;
    const { camX, camY, camZ, rx, rz, ux, uy, uz, fx, fy, fz } = this;
    // Past full fog a pixel equals the fog colour; skipping it only matters when that differs from the sky.
    const cullDistance = scene.fog.color === scene.sky ? scene.fog.far : Infinity;
    for (let c = 0; c < world.chunkCount; c++) {
      const b = c * 6;
      if (
        !this.boxVisible(
          chunkBounds[b] ?? 0, chunkBounds[b + 1] ?? 0, chunkBounds[b + 2] ?? 0,
          chunkBounds[b + 3] ?? 0, chunkBounds[b + 4] ?? 0, chunkBounds[b + 5] ?? 0,
          cullDistance,
        )
      )
        continue;
      const r = c * 4;
      const vEnd = chunkRanges[r + 1] ?? 0;
      for (let v = chunkRanges[r] ?? 0; v < vEnd; v++) {
        const dx = (positions[v * 3] ?? 0) - camX;
        const dy = (positions[v * 3 + 1] ?? 0) - camY;
        const dz = (positions[v * 3 + 2] ?? 0) - camZ;
        viewX[v] = dx * rx + dz * rz;
        viewY[v] = dx * ux + dy * uy + dz * uz;
        viewZ[v] = dx * fx + dy * fy + dz * fz;
      }
      const tEnd = chunkRanges[r + 3] ?? 0;
      for (let t = chunkRanges[r + 2] ?? 0; t < tEnd; t++) {
        const p = t * 4;
        // World-space backface cull: the camera must be in front of the face's plane.
        if ((triPlane[p] ?? 0) * camX + (triPlane[p + 1] ?? 0) * camY + (triPlane[p + 2] ?? 0) * camZ <= (triPlane[p + 3] ?? 0)) continue;
        const i0 = indices[t * 3] ?? 0;
        const i1 = indices[t * 3 + 1] ?? 0;
        const i2 = indices[t * 3 + 2] ?? 0;
        this.drawView(
          viewX[i0] ?? 0, viewY[i0] ?? 0, viewZ[i0] ?? 0,
          viewX[i1] ?? 0, viewY[i1] ?? 0, viewZ[i1] ?? 0,
          viewX[i2] ?? 0, viewY[i2] ?? 0, viewZ[i2] ?? 0,
          triColor[t] ?? 0,
        );
      }
    }
  }

  private drawBox(box: DynamicBox): void {
    const { min, max } = box;
    const { camX, camY, camZ } = this;
    // Only faces whose outside the camera is on can be seen.
    if (camX > max.x) this.drawQuadWorld(max.x, min.y, min.z, max.x, max.y, min.z, max.x, max.y, max.z, max.x, min.y, max.z, shadeRgb(box.color, 1, 0, 0));
    if (camX < min.x) this.drawQuadWorld(min.x, min.y, min.z, min.x, max.y, min.z, min.x, max.y, max.z, min.x, min.y, max.z, shadeRgb(box.color, -1, 0, 0));
    if (camY > max.y) this.drawQuadWorld(min.x, max.y, min.z, max.x, max.y, min.z, max.x, max.y, max.z, min.x, max.y, max.z, shadeRgb(box.color, 0, 1, 0));
    if (camY < min.y) this.drawQuadWorld(min.x, min.y, min.z, max.x, min.y, min.z, max.x, min.y, max.z, min.x, min.y, max.z, shadeRgb(box.color, 0, -1, 0));
    if (camZ > max.z) this.drawQuadWorld(min.x, min.y, max.z, max.x, min.y, max.z, max.x, max.y, max.z, min.x, max.y, max.z, shadeRgb(box.color, 0, 0, 1));
    if (camZ < min.z) this.drawQuadWorld(min.x, min.y, min.z, max.x, min.y, min.z, max.x, max.y, min.z, min.x, max.y, min.z, shadeRgb(box.color, 0, 0, -1));
  }

  private drawQuadWorld(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    color: number,
  ): void {
    const { camX, camY, camZ, rx, rz, ux, uy, uz, fx, fy, fz } = this;
    ax -= camX; ay -= camY; az -= camZ;
    bx -= camX; by -= camY; bz -= camZ;
    cx -= camX; cy -= camY; cz -= camZ;
    dx -= camX; dy -= camY; dz -= camZ;
    const avx = ax * rx + az * rz, avy = ax * ux + ay * uy + az * uz, avz = ax * fx + ay * fy + az * fz;
    const bvx = bx * rx + bz * rz, bvy = bx * ux + by * uy + bz * uz, bvz = bx * fx + by * fy + bz * fz;
    const cvx = cx * rx + cz * rz, cvy = cx * ux + cy * uy + cz * uz, cvz = cx * fx + cy * fy + cz * fz;
    const dvx = dx * rx + dz * rz, dvy = dx * ux + dy * uy + dz * uz, dvz = dx * fx + dy * fy + dz * fz;
    this.drawView(avx, avy, avz, bvx, bvy, bvz, cvx, cvy, cvz, color);
    this.drawView(avx, avy, avz, cvx, cvy, cvz, dvx, dvy, dvz, color);
  }

  /** A view-space triangle (z forward): clipped to the near plane, then rasterized. */
  private drawView(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    color: number,
  ): void {
    const in0 = z0 >= NEAR;
    const in1 = z1 >= NEAR;
    const in2 = z2 >= NEAR;
    if (in0 && in1 && in2) {
      this.fillView(x0, y0, z0, x1, y1, z1, x2, y2, z2, color);
      return;
    }
    if (!in0 && !in1 && !in2) return;
    // Sutherland–Hodgman against z = NEAR; a triangle gives at most 4 vertices.
    const out = this.clipOut;
    let n = 0;
    for (let e = 0; e < 3; e++) {
      const ax = e === 0 ? x0 : e === 1 ? x1 : x2;
      const ay = e === 0 ? y0 : e === 1 ? y1 : y2;
      const az = e === 0 ? z0 : e === 1 ? z1 : z2;
      const bx = e === 0 ? x1 : e === 1 ? x2 : x0;
      const by = e === 0 ? y1 : e === 1 ? y2 : y0;
      const bz = e === 0 ? z1 : e === 1 ? z2 : z0;
      const aIn = az >= NEAR;
      if (aIn) {
        out[n * 3] = ax;
        out[n * 3 + 1] = ay;
        out[n * 3 + 2] = az;
        n++;
      }
      if (aIn !== bz >= NEAR) {
        const t = (NEAR - az) / (bz - az);
        out[n * 3] = ax + (bx - ax) * t;
        out[n * 3 + 1] = ay + (by - ay) * t;
        out[n * 3 + 2] = NEAR;
        n++;
      }
    }
    for (let k = 1; k < n - 1; k++) {
      this.fillView(
        out[0] ?? 0, out[1] ?? 0, out[2] ?? 0,
        out[k * 3] ?? 0, out[k * 3 + 1] ?? 0, out[k * 3 + 2] ?? 0,
        out[k * 3 + 3] ?? 0, out[k * 3 + 4] ?? 0, out[k * 3 + 5] ?? 0,
        color,
      );
    }
  }

  /** Projects and fills a triangle whose vertices are all in front of the near plane. */
  private fillView(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    color: number,
  ): void {
    const f = this.focal;
    const iz0 = 1 / z0;
    const iz1 = 1 / z1;
    const iz2 = 1 / z2;
    const sx0 = this.halfW + x0 * f * iz0;
    const sy0 = this.halfH - y0 * f * iz0;
    let sx1 = this.halfW + x1 * f * iz1;
    let sy1 = this.halfH - y1 * f * iz1;
    let sx2 = this.halfW + x2 * f * iz2;
    let sy2 = this.halfH - y2 * f * iz2;
    let jz1 = iz1;
    let jz2 = iz2;
    let area = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
    if (area < 0) {
      let tmp = sx1; sx1 = sx2; sx2 = tmp;
      tmp = sy1; sy1 = sy2; sy2 = tmp;
      tmp = jz1; jz1 = jz2; jz2 = tmp;
      area = -area;
    }
    if (area < RENDER_RASTER.minArea) return;
    const width = this.width;
    const minX = Math.max(0, Math.ceil(Math.min(sx0, sx1, sx2) - 0.5));
    const maxX = Math.min(width - 1, Math.floor(Math.max(sx0, sx1, sx2) - 0.5));
    const minY = Math.max(0, Math.ceil(Math.min(sy0, sy1, sy2) - 0.5));
    const maxY = Math.min(this.height - 1, Math.floor(Math.max(sy0, sy1, sy2) - 0.5));
    if (minX > maxX || minY > maxY) return;

    // Edge functions, positive inside: e0 opposite v0 (v1→v2), e1 (v2→v0), e2 (v0→v1).
    const a0 = sy1 - sy2, b0 = sx2 - sx1;
    const a1 = sy2 - sy0, b1 = sx0 - sx2;
    const a2 = sy0 - sy1, b2 = sx1 - sx0;
    // Signs: w = a·(px - vx) + b·(py - vy) with this orientation gives w ≥ 0 inside for area > 0.
    const inv = 1 / area;
    const dIzDx = (a0 * iz0 + a1 * jz1 + a2 * jz2) * inv;
    const dIzDy = (b0 * iz0 + b1 * jz1 + b2 * jz2) * inv;
    const px = minX + 0.5;
    let py = minY + 0.5;
    let w0Row = a0 * (px - sx1) + b0 * (py - sy1);
    let w1Row = a1 * (px - sx2) + b1 * (py - sy2);
    let w2Row = a2 * (px - sx0) + b2 * (py - sy0);
    let izRow = (w0Row * iz0 + w1Row * jz1 + w2Row * jz2) * inv;
    const invZ = this.invZ;
    const colorBuf = this.fb.color;
    const eps = -RENDER_RASTER.edgeSlack * area;
    for (let y = minY; y <= maxY; y++, py += 1) {
      // Span where all three edge functions are non-negative, solved per edge.
      let xl = minX;
      let xr = maxX;
      let empty = false;
      for (let e = 0; e < 3 && !empty; e++) {
        const a = e === 0 ? a0 : e === 1 ? a1 : a2;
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
        let iz = izRow + dIzDx * (xl - minX);
        let i = y * width + xl;
        const end = y * width + xr;
        for (; i <= end; i++, iz += dIzDx) {
          if (iz > (invZ[i] ?? 0)) {
            invZ[i] = iz;
            colorBuf[i] = color;
          }
        }
      }
      w0Row += b0;
      w1Row += b1;
      w2Row += b2;
      izRow += dIzDy;
    }
  }

  /** Sky, outline darkening, distance fog, and the linear depth buffer. */
  private postProcess(scene: RenderScene): void {
    const { width, height, invZ, rayScale } = this;
    const { color, depth } = this.fb;
    const sky = scene.sky;
    const fog = scene.fog;
    const fogR = (fog.color >> 16) & 0xff;
    const fogG = (fog.color >> 8) & 0xff;
    const fogB = fog.color & 0xff;
    const fogSpan = Math.max(1e-6, fog.far - fog.near);
    const darken = RENDER_POST.edgeDarken;
    const curve = RENDER_POST.edgeCurvature;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const i = row + x;
        const iz = invZ[i] ?? 0;
        if (iz <= 0) {
          color[i] = sky;
          depth[i] = Infinity;
          continue;
        }
        const z = 1 / iz;
        depth[i] = z;
        let c = color[i] ?? 0;
        let k = 1;
        // Outline: colour change to the right/below, or a break in the plane's affine 1/z.
        if (x + 1 < width && x > 0) {
          const l = invZ[i - 1] ?? 0;
          const r = invZ[i + 1] ?? 0;
          if ((color[i + 1] ?? 0) !== c || r <= 0 || Math.abs(l - 2 * iz + r) > curve * iz) k = darken;
        }
        if (k === 1 && y + 1 < height && y > 0) {
          const u = invZ[i - width] ?? 0;
          const d = invZ[i + width] ?? 0;
          if (d <= 0 || Math.abs(u - 2 * iz + d) > curve * iz) k = darken;
          else if ((color[i + width] ?? 0) !== c) k = darken;
        }
        let t = (z * (rayScale[i] ?? 1) - fog.near) / fogSpan;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        if (k === 1 && t === 0) continue;
        const s = k * (1 - t);
        const r = ((c >> 16) & 0xff) * s + fogR * t;
        const g = ((c >> 8) & 0xff) * s + fogG * t;
        const b = (c & 0xff) * s + fogB * t;
        c = ((r + 0.5) << 16) | ((g + 0.5) << 8) | (b + 0.5);
        color[i] = c;
      }
    }
  }
}

export function createSceneRenderer(): SceneRenderer {
  return new SoftwareRenderer();
}
