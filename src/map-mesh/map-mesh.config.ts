// Constants for the baked CS2 terminal mesh: file layout, material flags and the
// web game's lighting values (../src-game/src/map/cs2/cs2.config.ts).

export const MAP_MESH_FILE = {
  /** Baked mesh, next to collision.json in maps/jukecity-cs2/. */
  name: 'terminal-mesh.bin',
  /** "TMSH" as a little-endian uint32. */
  magic: 0x48534d54,
  version: 1,
  /** Bytes before the JSON header: magic, version, header length. */
  preambleBytes: 12,
  /** Every section starts on this boundary so typed arrays can view it. */
  align: 4,
} as const;

/** Bit flags per material, stored in MeshMaterial.flags. */
export const MATERIAL_FLAGS = {
  /** F_OVERLAY: sits on another surface. Draw after opaque, depth test with bias, no depth write. */
  overlay: 1,
  /** Alpha blended: out = mix(dst, shaded, alpha * opacity). */
  blend: 2,
  /** Alpha tested: discard texels with alpha below alphaCutoff. */
  alphaTest: 4,
  /** Source mod2x decal: out = dst * 2 * texel. Unlit, alpha ignored. */
  decalMod2x: 8,
  /** Draw both faces. Otherwise cull faces that are clockwise on screen (glTF front is CCW). */
  doubleSided: 16,
  /** Surface whose material is missing from the map package (a chain-link fence). */
  missing: 32,
} as const;

/** Display constants copied from the web game's CS2_MAP. */
export const MAP_MESH_DISPLAY = {
  /** Linear multiplier before NeutralToneMapping, as renderer.toneMappingExposure. */
  exposure: 1.2,
  /** Clear colour, sRGB. */
  sky: 0xa9c6e0,
  /** Hidden-surface bias for overlays, in normalised depth (web: polygonOffset -1). */
  overlayDepthBias: 1e-3,
} as const;

/** NeutralToneMapping constants from three.js r170 tonemapping_pars_fragment. */
export const NEUTRAL_TONE_MAP = {
  startCompression: 0.76,
  desaturation: 0.15,
  toeLimit: 0.08,
  toeScale: 6.25,
  toeOffset: 0.04,
} as const;

/** Bake inputs, copied from the web game's CS2_MAP and Cs2Map.ts. Used by scripts/bake-cs2-mesh.ts. */
export const CS2_BAKE = {
  dir: 'maps/jukecity-cs2',
  glb: 'map.glb',
  collision: 'collision.json',
  /** Texture tier folder; the GLB's `<name>.png` images map to `<quality>/<name>.webp`. */
  quality: 'low',
  lightmap: 'lightmap.webp',
  sunShadow: 'sun-shadows.webp',
  /** Largest stored texture side; bigger textures are box-downsampled by a whole factor. */
  textureMax: 64,
  /** Longest triangle edge in lightmap texels before it is split, so per-vertex light keeps shadow detail. */
  lightmapEdgeTexels: 8,
  metresPerUnit: 0.0254,
  /** Normal offset the pinned exporter bakes into overlay meshes, in metres. */
  overlayOffsetMetres: 0.3937007784843445,
  decalModulateShader: 'csgo_decalmodulate.vfx',
  /** Readability floor so unlit interiors do not crush to black. */
  ambientFloor: 0.12,
  /** Props have no lightmap UVs: constant bounce light (median map irradiance). */
  propIrradiance: 0.6,
  sunTraceDistance: 8192,
  /** Surfaces whose material is not in the map package. */
  missingMaterial: { name: 'missing', color: 0x55585c, opacity: 0.45 },
} as const;

/** scripts/preview-map-mesh.ts: one frame from spawn, printed as ANSI half-blocks. */
export const MAP_MESH_PREVIEW = {
  width: 160,
  height: 90,
  /** Eye height above the spawn origin, in units. */
  eyeHeight: 64,
  yawsDeg: [0, 90],
  /** The web game's default fov setting; vfov = 2·atan(tan(fov/2)·fovAspect). */
  fovDeg: 68,
  fovAspect: 3 / 4,
  near: 1,
  halfBlock: '▀',
} as const;
