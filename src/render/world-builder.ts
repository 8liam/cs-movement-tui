// Turns convex brushes into chunked, flat-shaded triangles for the rasterizer.
import type { Brush } from '@unsurf/cs-movement';
import { PREPARED_WORLD_KIND, RENDER_GEOMETRY } from './render.config';
import type { PaintedBrush, PreparedWorld } from './render.types';
import { shadeRgb } from './shading';

/** Renderer-owned world. Arrays are flat; triangles and vertices are grouped by chunk. */
export class InternalWorld implements PreparedWorld {
  readonly kind = PREPARED_WORLD_KIND.brush;
  constructor(
    /** xyz per vertex. */
    readonly positions: Float32Array,
    /** Three global vertex indices per triangle. */
    readonly indices: Uint32Array,
    /** Shaded 0xrrggbb per triangle. */
    readonly triColor: Uint32Array,
    /** Plane (nx, ny, nz, dist) per triangle, for world-space backface culling. */
    readonly triPlane: Float32Array,
    /** Per chunk: [vertexStart, vertexEnd, triStart, triEnd]. */
    readonly chunkRanges: Uint32Array,
    /** Per chunk: minX, minY, minZ, maxX, maxY, maxZ. */
    readonly chunkBounds: Float32Array,
    readonly chunkCount: number,
    readonly triangleCount: number,
    /** Scratch view-space coordinates, one per vertex, reused every frame. */
    readonly viewX: Float32Array = new Float32Array(positions.length / 3),
    readonly viewY: Float32Array = new Float32Array(positions.length / 3),
    readonly viewZ: Float32Array = new Float32Array(positions.length / 3),
  ) {}
}

interface Face {
  /** Flat xyz. */
  readonly points: number[];
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly dist: number;
  readonly color: number;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
}

function clipPolygon(points: number[], nx: number, ny: number, nz: number, dist: number, eps: number): number[] {
  const out: number[] = [];
  const count = points.length / 3;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const ax = points[i * 3] ?? 0;
    const ay = points[i * 3 + 1] ?? 0;
    const az = points[i * 3 + 2] ?? 0;
    const bx = points[j * 3] ?? 0;
    const by = points[j * 3 + 1] ?? 0;
    const bz = points[j * 3 + 2] ?? 0;
    const da = ax * nx + ay * ny + az * nz - dist;
    const db = bx * nx + by * ny + bz * nz - dist;
    const aIn = da <= eps;
    const bIn = db <= eps;
    if (aIn) out.push(ax, ay, az);
    if (aIn !== bIn) {
      const t = da / (da - db);
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t);
    }
  }
  return out;
}

function polygonArea(points: number[]): number {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  const count = points.length / 3;
  const x0 = points[0] ?? 0;
  const y0 = points[1] ?? 0;
  const z0 = points[2] ?? 0;
  for (let i = 1; i < count - 1; i++) {
    const ax = (points[i * 3] ?? 0) - x0;
    const ay = (points[i * 3 + 1] ?? 0) - y0;
    const az = (points[i * 3 + 2] ?? 0) - z0;
    const bx = (points[i * 3 + 3] ?? 0) - x0;
    const by = (points[i * 3 + 4] ?? 0) - y0;
    const bz = (points[i * 3 + 5] ?? 0) - z0;
    sx += ay * bz - az * by;
    sy += az * bx - ax * bz;
    sz += ax * by - ay * bx;
  }
  return Math.hypot(sx, sy, sz) / 2;
}

/** Face polygons of one brush, one per distinct plane. */
function brushFaces(brush: Brush, color: number): Face[] {
  const faces: Face[] = [];
  const planes = brush.planes;
  const cx = (brush.min.x + brush.max.x) / 2;
  const cy = (brush.min.y + brush.max.y) / 2;
  const cz = (brush.min.z + brush.max.z) / 2;
  const radius =
    Math.hypot(brush.max.x - brush.min.x, brush.max.y - brush.min.y, brush.max.z - brush.min.z) / 2 + RENDER_GEOMETRY.quadMargin;
  outer: for (let i = 0; i < planes.length; i++) {
    const plane = planes[i];
    if (!plane) continue;
    const { x: nx, y: ny, z: nz } = plane.normal;
    const dist = plane.dist;
    for (let k = 0; k < i; k++) {
      const other = planes[k];
      if (!other) continue;
      const dot = other.normal.x * nx + other.normal.y * ny + other.normal.z * nz;
      if (dot > RENDER_GEOMETRY.duplicatePlaneDot && Math.abs(other.dist - dist) < RENDER_GEOMETRY.clipEpsilon) continue outer;
    }
    // Quad on the plane around the brush centre, big enough to cover the brush.
    const off = cx * nx + cy * ny + cz * nz - dist;
    const px = cx - nx * off;
    const py = cy - ny * off;
    const pz = cz - nz * off;
    const ax = Math.abs(nx) < RENDER_GEOMETRY.basisAxisThreshold ? 1 : 0;
    const ay = ax === 1 ? 0 : 1;
    // u = normalize(n × axis), v = n × u
    let ux = ny * 0 - nz * ay;
    let uy = nz * ax - nx * 0;
    let uz = nx * ay - ny * ax;
    const ul = Math.hypot(ux, uy, uz);
    ux /= ul;
    uy /= ul;
    uz /= ul;
    const vx = ny * uz - nz * uy;
    const vy = nz * ux - nx * uz;
    const vz = nx * uy - ny * ux;
    const r = radius;
    let points: number[] = [
      px + (ux + vx) * r, py + (uy + vy) * r, pz + (uz + vz) * r,
      px + (ux - vx) * r, py + (uy - vy) * r, pz + (uz - vz) * r,
      px + (-ux - vx) * r, py + (-uy - vy) * r, pz + (-uz - vz) * r,
      px + (-ux + vx) * r, py + (-uy + vy) * r, pz + (-uz + vz) * r,
    ];
    for (let j = 0; j < planes.length && points.length >= 9; j++) {
      if (j === i) continue;
      const clip = planes[j];
      if (!clip) continue;
      points = clipPolygon(points, clip.normal.x, clip.normal.y, clip.normal.z, clip.dist, RENDER_GEOMETRY.clipEpsilon);
    }
    if (points.length < 9 || polygonArea(points) < RENDER_GEOMETRY.minFaceArea) continue;
    let fx = 0;
    let fy = 0;
    let fz = 0;
    const count = points.length / 3;
    for (let p = 0; p < count; p++) {
      fx += points[p * 3] ?? 0;
      fy += points[p * 3 + 1] ?? 0;
      fz += points[p * 3 + 2] ?? 0;
    }
    faces.push({ points, nx, ny, nz, dist, color: shadeRgb(color, nx, ny, nz), cx: fx / count, cy: fy / count, cz: fz / count });
  }
  return faces;
}

/** Uniform grid over brush AABBs, for neighbour lookups. */
class BrushGrid {
  private readonly cells = new Map<string, number[]>();
  constructor(
    private readonly brushes: readonly PaintedBrush[],
    private readonly cell: number,
  ) {
    brushes.forEach((painted, index) => {
      const b = painted.brush;
      this.forCells(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, (key) => {
        const list = this.cells.get(key);
        if (list) list.push(index);
        else this.cells.set(key, [index]);
      });
    });
  }

  private forCells(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, visit: (key: string) => void): void {
    const c = this.cell;
    for (let x = Math.floor(x0 / c); x <= Math.floor(x1 / c); x++)
      for (let y = Math.floor(y0 / c); y <= Math.floor(y1 / c); y++)
        for (let z = Math.floor(z0 / c); z <= Math.floor(z1 / c); z++) visit(`${x},${y},${z}`);
  }

  /** Brush indices whose cells hold point (x, y, z). */
  at(x: number, y: number, z: number): readonly number[] {
    const c = this.cell;
    return this.cells.get(`${Math.floor(x / c)},${Math.floor(y / c)},${Math.floor(z / c)}`) ?? [];
  }

  brush(index: number): Brush | undefined {
    return this.brushes[index]?.brush;
  }
}

function pointInBrush(brush: Brush, x: number, y: number, z: number, eps: number): boolean {
  if (x < brush.min.x - eps || y < brush.min.y - eps || z < brush.min.z - eps) return false;
  if (x > brush.max.x + eps || y > brush.max.y + eps || z > brush.max.z + eps) return false;
  for (const plane of brush.planes) {
    if (plane.normal.x * x + plane.normal.y * y + plane.normal.z * z - plane.dist > eps) return false;
  }
  return true;
}

/** True when the face, pushed slightly outward, lies wholly inside one other brush. */
function isBuried(face: Face, owner: number, grid: BrushGrid): boolean {
  const { points, nx, ny, nz } = face;
  const out = RENDER_GEOMETRY.buriedNormalNudge;
  const inset = RENDER_GEOMETRY.buriedInsetNudge;
  const eps = RENDER_GEOMETRY.buriedEpsilon;
  const count = points.length / 3;
  const samples: number[] = [];
  for (let p = 0; p < count; p++) {
    const x = points[p * 3] ?? 0;
    const y = points[p * 3 + 1] ?? 0;
    const z = points[p * 3 + 2] ?? 0;
    const dx = face.cx - x;
    const dy = face.cy - y;
    const dz = face.cz - z;
    const dl = Math.hypot(dx, dy, dz) || 1;
    samples.push(x + nx * out + (dx / dl) * inset, y + ny * out + (dy / dl) * inset, z + nz * out + (dz / dl) * inset);
  }
  // The samples' mean is inside any convex brush that holds them all, so its grid cell lists that brush.
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (let p = 0; p < count; p++) {
    mx += samples[p * 3] ?? 0;
    my += samples[p * 3 + 1] ?? 0;
    mz += samples[p * 3 + 2] ?? 0;
  }
  const candidates = grid.at(mx / count, my / count, mz / count);
  for (const index of candidates) {
    if (index === owner) continue;
    const brush = grid.brush(index);
    if (!brush) continue;
    let inside = true;
    for (let p = 0; p < count && inside; p++) {
      inside = pointInBrush(brush, samples[p * 3] ?? 0, samples[p * 3 + 1] ?? 0, samples[p * 3 + 2] ?? 0, eps);
    }
    if (inside) return true;
  }
  return false;
}

export function buildWorld(brushes: readonly PaintedBrush[]): InternalWorld {
  const grid = new BrushGrid(brushes, RENDER_GEOMETRY.brushGridCell);
  const size = RENDER_GEOMETRY.chunkSize;
  const chunks = new Map<string, Face[]>();
  brushes.forEach((painted, index) => {
    for (const face of brushFaces(painted.brush, painted.color)) {
      if (isBuried(face, index, grid)) continue;
      const key = `${Math.floor(face.cx / size)},${Math.floor(face.cy / size)},${Math.floor(face.cz / size)}`;
      const list = chunks.get(key);
      if (list) list.push(face);
      else chunks.set(key, [face]);
    }
  });

  let vertexCount = 0;
  let triCount = 0;
  for (const faces of chunks.values()) {
    for (const face of faces) {
      const n = face.points.length / 3;
      vertexCount += n;
      triCount += n - 2;
    }
  }

  const positions = new Float32Array(vertexCount * 3);
  const indices = new Uint32Array(triCount * 3);
  const triColor = new Uint32Array(triCount);
  const triPlane = new Float32Array(triCount * 4);
  const chunkCount = chunks.size;
  const chunkRanges = new Uint32Array(chunkCount * 4);
  const chunkBounds = new Float32Array(chunkCount * 6);

  let v = 0;
  let t = 0;
  let c = 0;
  for (const faces of chunks.values()) {
    const vStart = v;
    const tStart = t;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (const face of faces) {
      const base = v;
      const n = face.points.length / 3;
      for (let p = 0; p < n; p++) {
        const x = face.points[p * 3] ?? 0;
        const y = face.points[p * 3 + 1] ?? 0;
        const z = face.points[p * 3 + 2] ?? 0;
        positions[v * 3] = x;
        positions[v * 3 + 1] = y;
        positions[v * 3 + 2] = z;
        v++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;
      }
      for (let p = 1; p < n - 1; p++) {
        indices[t * 3] = base;
        indices[t * 3 + 1] = base + p;
        indices[t * 3 + 2] = base + p + 1;
        triColor[t] = face.color;
        triPlane[t * 4] = face.nx;
        triPlane[t * 4 + 1] = face.ny;
        triPlane[t * 4 + 2] = face.nz;
        triPlane[t * 4 + 3] = face.dist;
        t++;
      }
    }
    chunkRanges.set([vStart, v, tStart, t], c * 4);
    chunkBounds.set([minX, minY, minZ, maxX, maxY, maxZ], c * 6);
    c++;
  }

  return new InternalWorld(positions, indices, triColor, triPlane, chunkRanges, chunkBounds, chunkCount, triCount);
}
