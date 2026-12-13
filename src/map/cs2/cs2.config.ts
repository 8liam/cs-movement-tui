/** `?map=` values that opt out of the default CS2 map. */
export const MAP_QUERY = { vmf: 'vmf', legacy: 'legacy' } as const;

export const CS2_MAP = {
  baseUrl: '/maps/jukecity-cs2',
  collisionFile: 'collision.json',
  renderFile: 'map.glb',
  lightmapFile: 'lightmap.webp',
  sunShadowFile: 'sun-shadows.webp',
  qualityStorageKey: 'hns-movement-sandbox.cs2-quality.v1',
  defaultQuality: 'medium',
  exposure: 1.2,
  /** Readability floor so unlit interiors do not crush to black. */
  ambientFloor: 0.12,
  metresPerUnit: 0.0254,
  /** Normal offset the pinned exporter bakes into overlay meshes, in metres. */
  overlayOffsetMetres: 0.3937007784843445,
  decalModulateShader: 'csgo_decalmodulate.vfx',
  sky: 0xa9c6e0,
  overlayDepthBias: -1,
  matte: { metalness: 0, roughness: 1 },
  /** For surfaces whose material is not in the map package (a chain-link fence). */
  missingMaterial: { color: 0x55585c, opacity: 0.45 },
  /** Props have no lightmap UVs: constant bounce light (median map irradiance). */
  propIrradiance: 0.6,
  sunTraceDistance: 8192,
  missingAssets: 'CS2 map assets not found. Run: node scripts/cs2-import.mjs <workDir>',
} as const;
