// Heuristic paint for CS2 collision brushes, which carry no material data.

export const CS2_PAINT = {
  /** Base colour per surface kind. */
  colors: {
    floor: 0x8c8576, // concrete street
    roof: 0x9a9184, // flat roofs and high slabs
    wall: 0xa38d74, // stucco/brick
    surf: 0x2c8484, // matches the legacy ramp teal
  },
  /** Faces with normal.y in this range are surf-steep; below min they count as sides. */
  surfNormalY: { min: 0.1, max: 0.7 },
  /** Extra half-size for the clip square when measuring face areas, in units. */
  clipMargin: 64,
  /** Pick world +y as the in-plane helper axis unless the face normal is this close to vertical. */
  helperAxisMaxY: 0.9,
  /** Slabs whose top is this far above spawn count as roofs. */
  roofAboveSpawn: 160,
  /** Height bands above spawn: each band brightens walls and floors a little. */
  band: { height: 128, step: 0.04, maxSteps: 5 },
  /** Per-brush brightness jitter, ± this fraction, from a stable hash of its bounds. */
  jitter: 0.08,
} as const;
