// Reads the baked CS2 render mesh. No image decoding at runtime.
import { readFile } from 'node:fs/promises';
import { decodeMapMesh } from './map-mesh-file';
import type { TexturedMesh } from './map-mesh.types';

export async function loadMapMesh(path: string): Promise<TexturedMesh> {
  return decodeMapMesh(await readFile(path));
}
