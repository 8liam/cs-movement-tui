/** Degrees to radians. */
export const DEG = Math.PI / 180;

/** Horizontal (XZ) distance between two points, u. */
export const flatDist = (a: { readonly x: number; readonly z: number }, b: { readonly x: number; readonly z: number }): number =>
  Math.hypot(a.x - b.x, a.z - b.z);
