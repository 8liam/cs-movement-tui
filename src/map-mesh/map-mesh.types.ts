// Baked CS2 render mesh for the software rasterizer. Written by
// scripts/bake-cs2-mesh.ts, read by load-map-mesh.ts.

export type Vec3Tuple = readonly [number, number, number];

/**
 * One material's colour texture, at most 64x64, row 0 at the top.
 * Sample with uv0 at (u * width, v * height) and repeat wrapping. No V flip (glTF convention).
 */
export interface MeshTexture {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  /** sRGB albedo, 3 bytes per texel, baseColorFactor already applied. */
  readonly rgb: Uint8Array;
  /** 1 byte per texel, only for materials with the blend or alphaTest flag. */
  readonly alpha: Uint8Array | null;
  /** Bit set of MATERIAL_FLAGS. */
  readonly flags: number;
  /** Alpha-test threshold, 0..1. Only meaningful with MATERIAL_FLAGS.alphaTest. */
  readonly alphaCutoff: number;
  /** Constant opacity, 0..1, multiplied into texel alpha for blended materials. */
  readonly opacity: number;
}

/**
 * Indexed triangle mesh in game space: Source units, Y up, the same frame as collision.json.
 *
 * Pixel colour, matching the web game's three.js output:
 * `srgbEncode(neutralToneMap(srgbDecode(texel) * light * exposure))`, see shade-texel.ts.
 */
export interface TexturedMesh {
  /** xyz per vertex, game units. */
  readonly positions: Float32Array;
  /** uv0 per vertex for the material texture. */
  readonly uvs: Float32Array;
  /**
   * Linear RGB irradiance per vertex, unclamped (sunlit surfaces exceed 1).
   * Baked from the lightmap for brushes, traced sun for props. 1 for mod2x decals.
   */
  readonly light: Float32Array;
  /** Three vertex indices per triangle. */
  readonly indices: Uint32Array;
  /** Index into `textures` per triangle. */
  readonly triangleMaterials: Uint16Array;
  /** One entry per material id. */
  readonly textures: readonly MeshTexture[];
  readonly bounds: { readonly min: Vec3Tuple; readonly max: Vec3Tuple };
}

/** Byte range of one section in the file body. */
export interface MeshSection {
  readonly offset: number;
  readonly length: number;
}

/** JSON header of terminal-mesh.bin; offsets count from the start of the body. */
export interface MeshFileHeader {
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly bounds: { readonly min: Vec3Tuple; readonly max: Vec3Tuple };
  readonly positions: MeshSection;
  readonly uvs: MeshSection;
  readonly light: MeshSection;
  readonly indices: MeshSection;
  readonly triangleMaterials: MeshSection;
  readonly textures: readonly MeshTextureHeader[];
}

export interface MeshTextureHeader {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly flags: number;
  readonly alphaCutoff: number;
  readonly opacity: number;
  readonly rgb: MeshSection;
  readonly alpha: MeshSection | null;
}
