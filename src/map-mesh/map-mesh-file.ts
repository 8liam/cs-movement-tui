// Binary layout of terminal-mesh.bin:
// [magic u32][version u32][header bytes u32][JSON header, space padded][body].
// Body sections start on 4-byte boundaries; header offsets count from body start.
import { MAP_MESH_FILE } from './map-mesh.config';
import type { MeshFileHeader, MeshSection, MeshTexture, MeshTextureHeader, TexturedMesh, Vec3Tuple } from './map-mesh.types';

const pad = (n: number): number => Math.ceil(n / MAP_MESH_FILE.align) * MAP_MESH_FILE.align;

export function encodeMapMesh(mesh: TexturedMesh): Uint8Array {
  const parts: Uint8Array[] = [];
  let cursor = 0;
  const add = (view: ArrayBufferView): MeshSection => {
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    const section = { offset: cursor, length: bytes.byteLength };
    parts.push(bytes);
    const padded = pad(bytes.byteLength);
    if (padded > bytes.byteLength) parts.push(new Uint8Array(padded - bytes.byteLength));
    cursor += padded;
    return section;
  };
  const header: MeshFileHeader = {
    vertexCount: mesh.positions.length / 3,
    triangleCount: mesh.indices.length / 3,
    bounds: mesh.bounds,
    positions: add(mesh.positions),
    uvs: add(mesh.uvs),
    light: add(mesh.light),
    indices: add(mesh.indices),
    triangleMaterials: add(mesh.triangleMaterials),
    textures: mesh.textures.map((t) => ({
      name: t.name,
      width: t.width,
      height: t.height,
      flags: t.flags,
      alphaCutoff: t.alphaCutoff,
      opacity: t.opacity,
      rgb: add(t.rgb),
      alpha: t.alpha ? add(t.alpha) : null,
    })),
  };
  const json = new TextEncoder().encode(JSON.stringify(header));
  const jsonBytes = pad(json.byteLength);
  const out = new Uint8Array(MAP_MESH_FILE.preambleBytes + jsonBytes + cursor);
  const preamble = new DataView(out.buffer);
  preamble.setUint32(0, MAP_MESH_FILE.magic, true);
  preamble.setUint32(4, MAP_MESH_FILE.version, true);
  preamble.setUint32(8, jsonBytes, true);
  out.fill(0x20, MAP_MESH_FILE.preambleBytes, MAP_MESH_FILE.preambleBytes + jsonBytes);
  out.set(json, MAP_MESH_FILE.preambleBytes);
  let at = MAP_MESH_FILE.preambleBytes + jsonBytes;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

export function decodeMapMesh(file: Uint8Array): TexturedMesh {
  if (file.byteLength < MAP_MESH_FILE.preambleBytes) throw new Error('Map mesh file is truncated.');
  const preamble = new DataView(file.buffer, file.byteOffset, MAP_MESH_FILE.preambleBytes);
  if (preamble.getUint32(0, true) !== MAP_MESH_FILE.magic) throw new Error('Not a terminal map mesh file.');
  const version = preamble.getUint32(4, true);
  if (version !== MAP_MESH_FILE.version) {
    throw new Error(`Map mesh version ${version}, expected ${MAP_MESH_FILE.version}. Re-run scripts/bake-cs2-mesh.ts.`);
  }
  const jsonBytes = preamble.getUint32(8, true);
  const bodyStart = MAP_MESH_FILE.preambleBytes + jsonBytes;
  const raw: unknown = JSON.parse(new TextDecoder().decode(file.subarray(MAP_MESH_FILE.preambleBytes, bodyStart)));
  if (!isHeader(raw)) throw new Error('Malformed map mesh header.');
  // Copy the body (Buffer.slice would share memory) so sections are 4-byte aligned for typed-array views.
  const body = new Uint8Array(file.subarray(bodyStart)).buffer;
  const view = <T>(s: MeshSection, make: (b: ArrayBuffer, o: number, n: number) => T, size: number): T => {
    if (s.offset % MAP_MESH_FILE.align !== 0 || s.offset + s.length > body.byteLength || s.length % size !== 0) {
      throw new Error('Map mesh section out of range.');
    }
    return make(body, s.offset, s.length / size);
  };
  const f32 = (s: MeshSection): Float32Array => view(s, (b, o, n) => new Float32Array(b, o, n), 4);
  const u8 = (s: MeshSection): Uint8Array => view(s, (b, o, n) => new Uint8Array(b, o, n), 1);
  const mesh: TexturedMesh = {
    positions: f32(raw.positions),
    uvs: f32(raw.uvs),
    light: f32(raw.light),
    indices: view(raw.indices, (b, o, n) => new Uint32Array(b, o, n), 4),
    triangleMaterials: view(raw.triangleMaterials, (b, o, n) => new Uint16Array(b, o, n), 2),
    textures: raw.textures.map(
      (t): MeshTexture => ({
        name: t.name,
        width: t.width,
        height: t.height,
        flags: t.flags,
        alphaCutoff: t.alphaCutoff,
        opacity: t.opacity,
        rgb: u8(t.rgb),
        alpha: t.alpha ? u8(t.alpha) : null,
      }),
    ),
    bounds: raw.bounds,
  };
  checkCounts(mesh, raw);
  return mesh;
}

function checkCounts(mesh: TexturedMesh, header: MeshFileHeader): void {
  const v = header.vertexCount;
  const t = header.triangleCount;
  const ok =
    mesh.positions.length === v * 3 &&
    mesh.uvs.length === v * 2 &&
    mesh.light.length === v * 3 &&
    mesh.indices.length === t * 3 &&
    mesh.triangleMaterials.length === t &&
    mesh.indices.every((i) => i < v) &&
    mesh.triangleMaterials.every((m) => m < mesh.textures.length) &&
    mesh.textures.every((x) => x.rgb.length === x.width * x.height * 3 && (!x.alpha || x.alpha.length === x.width * x.height));
  if (!ok) throw new Error('Map mesh sections disagree with the header counts.');
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isSection = (v: unknown): v is MeshSection =>
  isRecord(v) && isNum(v.offset) && isNum(v.length) && v.offset >= 0 && v.length >= 0;
const isTriple = (v: unknown): v is Vec3Tuple => Array.isArray(v) && v.length === 3 && v.every(isNum);
const isTextureHeader = (v: unknown): v is MeshTextureHeader =>
  isRecord(v) &&
  typeof v.name === 'string' &&
  isNum(v.width) &&
  isNum(v.height) &&
  isNum(v.flags) &&
  isNum(v.alphaCutoff) &&
  isNum(v.opacity) &&
  isSection(v.rgb) &&
  (v.alpha === null || isSection(v.alpha));

function isHeader(v: unknown): v is MeshFileHeader {
  return (
    isRecord(v) &&
    isNum(v.vertexCount) &&
    isNum(v.triangleCount) &&
    isRecord(v.bounds) &&
    isTriple(v.bounds.min) &&
    isTriple(v.bounds.max) &&
    isSection(v.positions) &&
    isSection(v.uvs) &&
    isSection(v.light) &&
    isSection(v.indices) &&
    isSection(v.triangleMaterials) &&
    Array.isArray(v.textures) &&
    v.textures.every(isTextureHeader)
  );
}
