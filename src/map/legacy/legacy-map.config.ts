// Legacy jukecity map: palette and fixed values from the web game's MapBuilder.ts and textures.ts.

/** Player spawn, south courtyard (MapBuilder SPAWN). */
export const LEGACY_SPAWN = { x: 220, y: 8, z: 430 } as const;

/** Mid stop of the web game's sky backdrop gradient (#8ba9c4). */
export const LEGACY_SKY = 0x8ba9c4;

/**
 * One colour per web-game material, reduced from its procedural texture:
 * checker = mean of both cells, noise/stucco/flat-roof/wood = base colour,
 * brick = 82% brick + 18% mortar (#2b2725), hazard stripes = the dominant yellow
 * (a 50/50 yellow/black mean reads as mud).
 */
export const LEGACY_PALETTE = {
  ground: 0x8a8072, // checker #8f8577 / #847a6d
  court: 0x9c907a, // checker #a2957f / #968a75
  wall: 0xa8a08f, // stucco
  brick: 0x79513f, // brick #8a5a45 with mortar
  roof: 0x9a8f7c, // flat roof
  roofLight: 0xb7b9bb, // light flat roof
  metal: 0x7c8894, // noise
  ramp: 0x2c8484, // checker #2e8b8b / #297d7d
  hazard: 0xd8b021, // stripes #d8b021 / #2a2a2a
  crate: 0xa07a4a, // noise
  dumpster: 0x4a6b4c, // noise
  wood: 0x5b4330, // wood planks
  foliage: 0x4c6b3a, // noise
} as const;

export type LegacyMaterial = keyof typeof LEGACY_PALETTE;

/** Ladder volume size (MapBuilder.ladder). */
export const LADDER = { depth: 40, width: 48 } as const;

/** Surf ramp defaults (MapBuilder.ramp). */
export const RAMP = { thickness: 16, sink: 32 } as const;
