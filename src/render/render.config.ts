// Tunables for the software renderer.

export const RENDER_LIGHT = {
  /** Unit-ish vector towards the sun (normalised at use). Y up. */
  sunDirection: { x: -0.35, y: 0.85, z: 0.4 },
  ambient: 0.45,
  diffuse: 0.55,
  /** |normal.y| above this is a floor or ceiling, otherwise a wall. */
  floorThreshold: 0.7,
  /** Brightness multipliers per surface class, so the three read apart at low res. */
  floor: 1.0,
  wall: 0.8,
  ceiling: 0.55,
} as const;

export const RENDER_GEOMETRY = {
  /** Plane test slack when clipping brush faces, in units. */
  clipEpsilon: 0.01,
  /** Faces with less area than this (square units) are dropped. */
  minFaceArea: 0.01,
  /** How far face sample points move outward and towards the centroid for the buried test. */
  buriedNormalNudge: 0.05,
  buriedInsetNudge: 0.05,
  /** Slack on the other brush's planes for the buried test. */
  buriedEpsilon: 0.02,
  /** Cell size of the brush lookup grid used for the buried test. */
  brushGridCell: 256,
  /** Edge of a cubic chunk for frustum culling, in units. */
  chunkSize: 384,
  /** Margin added around a brush AABB when sizing the initial face quad. */
  quadMargin: 16,
  /** Normal dot product above which two planes of one brush count as duplicates. */
  duplicatePlaneDot: 0.99999,
  /** |normal.x| below this builds the face basis from +X, else from +Y. */
  basisAxisThreshold: 0.9,
} as const;

export const RENDER_CAMERA = {
  /** Near plane, view units. */
  near: 1,
  /** Aspect of the CS fov value (4:3), for Hor+. */
  fovAspect: 3 / 4,
} as const;

export const RENDER_RASTER = {
  /** Edge-function slack as a fraction of triangle area, so shared edges leave no gaps. */
  edgeSlack: 1e-7,
  /** Screen-space doubled area below which a triangle is skipped. */
  minArea: 1e-9,
} as const;

export const RENDER_POST = {
  /** Multiplier on pixels at a polygon edge. 1 disables the outline. */
  edgeDarken: 0.72,
  /**
   * Inverse depth is affine across a plane in screen space, so a second difference above this
   * fraction of the pixel's inverse depth marks a crease or silhouette.
   */
  edgeCurvature: 0.02,
} as const;

/** Upper bounds for per-frame scratch, so render() never allocates. */
export const RENDER_LIMITS = {
  /** Dynamic boxes drawn per frame; extras are skipped. */
  maxBoxes: 256,
} as const;

/** What a PreparedWorld holds; the renderer picks its draw path by this. */
export const PREPARED_WORLD_KIND = {
  brush: 'brush',
  textured: 'textured',
} as const;

/** Baked textured mesh path (prepareTexturedWorld). */
export const RENDER_TEXTURED = {
  /** Edge of a cubic chunk for frustum culling, in units. */
  chunkSize: 256,
  /** Most fog mixed in at full fog distance, 0..1. The map has a sky, so fog stays light. 0 disables it. */
  fogStrength: 0.3,
  /** Brush-style outline darkening. Off: texture detail would trip it on every pixel. */
  outline: false,
  /** Also skip backface culling on blended and alpha-tested materials (ladders, fences, gates). */
  doubleSidedAlpha: false,
  /** Triangles whose doubled area is below this (square units) are dropped at prepare. */
  minDoubledArea: 1e-6,
  /** Buckets in the linear-to-sRGB-byte lookup. */
  srgbBuckets: 4096,
  /** Bisection steps when locating each sRGB byte threshold. */
  srgbBisectSteps: 80,
} as const;
