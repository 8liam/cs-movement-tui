// Per-frame camera basis and projection shared by the brush and textured paths.
import { RENDER_CAMERA } from './render.config';
import type { ViewCamera } from './render.types';

const DEG2RAD = Math.PI / 180;

export class ViewState {
  camX = 0;
  camY = 0;
  camZ = 0;
  /** Right (rx, 0, rz), up and forward unit vectors in world space. */
  rx = 0;
  rz = 0;
  ux = 0;
  uy = 0;
  uz = 0;
  fx = 0;
  fy = 0;
  fz = 0;
  /** Pixels per unit at view depth 1. */
  focal = 1;
  halfW = 0;
  halfH = 0;

  setup(camera: ViewCamera, width: number, height: number): void {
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
    this.halfW = width / 2;
    this.halfH = height / 2;
    this.focal = this.halfH / Math.tan(vfov / 2);
  }

  /** False when the AABB is wholly outside one of the five frustum planes (or past cullDistance). */
  boxVisible(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, cullDistance: number): boolean {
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
          nx = fx; ny = fy; nz = fz; offset = RENDER_CAMERA.near;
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
}
