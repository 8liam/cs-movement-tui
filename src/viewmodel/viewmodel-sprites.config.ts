// Hand-authored vector art for the terminal viewmodel, in sprite units
// (1 unit = LAYOUT's sprite size) with the grip at the origin, x right and
// y down. Original shapes: a gloved right hand on a karambit-style knife
// (claw blade, finger ring), a flashbang and a decoy, plus the off hand that
// pulls the pin. Parts draw in list order; later parts sit in front.

import type { PALETTE } from './terminal-viewmodel.config';

type PaletteKey = keyof typeof PALETTE;
/** A palette colour, or the team's sleeve/cuff. */
export type PartColor = PaletteKey | 'sleeve' | 'cuff';

export type ShapeSpec =
  | { readonly kind: 'poly'; readonly pts: readonly (readonly [number, number])[] }
  | { readonly kind: 'ellipse'; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number }
  | { readonly kind: 'ring'; readonly cx: number; readonly cy: number; readonly r: number; readonly inner: number }
  | { readonly kind: 'rect'; readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number; readonly r: number }
  /** A thick segment, `w0` wide at `p0` tapering to `w1` at `p1`, cut to the stretch [from, to] of its length. */
  | {
      readonly kind: 'band';
      readonly p0: readonly [number, number];
      readonly p1: readonly [number, number];
      readonly w0: number;
      readonly w1: number;
      readonly from: number;
      readonly to: number;
    }
  /** Region between two arcs (degrees, y down so 90 is straight down), closed by a tip point. */
  | {
      readonly kind: 'crescent';
      readonly outer: { readonly cx: number; readonly cy: number; readonly r: number };
      readonly inner: { readonly cx: number; readonly cy: number; readonly r: number };
      readonly from: number;
      readonly to: number;
      readonly tip: readonly [number, number];
    };

export interface PartSpec {
  readonly shape: ShapeSpec;
  readonly color: PartColor;
  /** Light gradient strength, 0 flat. */
  readonly shade: number;
}

export interface ItemSpec {
  readonly parts: readonly PartSpec[];
  readonly pin: readonly PartSpec[];
  readonly pivot: readonly [number, number];
}

/** Forearm line from the wrist to the (off-screen) elbow. */
const WRIST = [0.1, 0.08] as const;
const ELBOW = [0.95, 1.3] as const;

/** Right forearm, drawn behind everything and swung about the elbow. */
export const ARM_SPEC: readonly PartSpec[] = [
  { shape: { kind: 'band', p0: WRIST, p1: ELBOW, w0: 0.21, w1: 0.34, from: 0.16, to: 1 }, color: 'sleeve', shade: 1 },
  { shape: { kind: 'band', p0: WRIST, p1: ELBOW, w0: 0.21, w1: 0.34, from: 0.16, to: 0.24 }, color: 'cuff', shade: 1 },
  { shape: { kind: 'band', p0: WRIST, p1: ELBOW, w0: 0.2, w1: 0.34, from: 0, to: 0.17 }, color: 'glove', shade: 1 },
];

/** Back of the gloved hand, behind the item. */
export const HAND_BACK_SPEC: readonly PartSpec[] = [
  { shape: { kind: 'ellipse', cx: 0.05, cy: 0.02, rx: 0.15, ry: 0.13 }, color: 'glove', shade: 1 },
];

/** Fingers wrapped round the grip and the thumb over the top, in front of the item. */
export const FINGERS_SPEC: readonly PartSpec[] = [
  { shape: { kind: 'ellipse', cx: -0.06, cy: -0.075, rx: 0.07, ry: 0.042 }, color: 'gloveKnuckle', shade: 0.8 },
  { shape: { kind: 'ellipse', cx: -0.07, cy: -0.01, rx: 0.072, ry: 0.043 }, color: 'gloveKnuckle', shade: 0.8 },
  { shape: { kind: 'ellipse', cx: -0.065, cy: 0.055, rx: 0.068, ry: 0.042 }, color: 'gloveKnuckle', shade: 0.8 },
  { shape: { kind: 'ellipse', cx: -0.05, cy: 0.115, rx: 0.058, ry: 0.038 }, color: 'gloveKnuckle', shade: 0.8 },
  {
    shape: {
      kind: 'poly',
      pts: [
        [0.12, -0.03],
        [0.07, -0.11],
        [-0.04, -0.13],
        [-0.07, -0.09],
        [0.03, -0.05],
      ],
    },
    color: 'glove',
    shade: 1,
  },
];

/** Karambit-style knife: finger ring above the fist, claw blade curling out below it. Spins about the ring. */
export const KNIFE_SPEC: ItemSpec = {
  pivot: [0, -0.24],
  parts: [
    {
      shape: {
        kind: 'crescent',
        outer: { cx: -0.19, cy: 0.0, r: 0.24 },
        inner: { cx: -0.22, cy: -0.03, r: 0.15 },
        from: -5,
        to: 205,
        tip: [-0.46, -0.15],
      },
      color: 'bladeSteel',
      shade: 1.2,
    },
    {
      shape: {
        kind: 'crescent',
        outer: { cx: -0.22, cy: -0.03, r: 0.178 },
        inner: { cx: -0.22, cy: -0.03, r: 0.15 },
        from: 10,
        to: 198,
        tip: [-0.42, -0.1],
      },
      color: 'bladeEdge',
      shade: 0.3,
    },
    {
      shape: {
        kind: 'crescent',
        outer: { cx: -0.19, cy: 0.0, r: 0.24 },
        inner: { cx: -0.19, cy: 0.0, r: 0.218 },
        from: 20,
        to: 160,
        tip: [-0.42, 0.1],
      },
      color: 'bladeSpine',
      shade: 0.5,
    },
    { shape: { kind: 'rect', x0: -0.05, y0: -0.19, x1: 0.05, y1: 0.16, r: 0.025 }, color: 'knifeHandle', shade: 1 },
    { shape: { kind: 'ring', cx: 0, cy: -0.24, r: 0.085, inner: 0.05 }, color: 'knifeRing', shade: 1.2 },
  ],
  pin: [],
};

const flashPin: readonly PartSpec[] = [
  { shape: { kind: 'ring', cx: -0.1, cy: -0.42, r: 0.06, inner: 0.036 }, color: 'pinRing', shade: 1 },
];

/** Flashbang: pale can with a dark cap and a blue band, spoon down the side. */
export const FLASH_SPEC: ItemSpec = {
  pivot: [0, -0.12],
  parts: [
    { shape: { kind: 'rect', x0: -0.09, y0: -0.33, x1: 0.09, y1: 0.13, r: 0.035 }, color: 'flashBody', shade: 1.2 },
    { shape: { kind: 'rect', x0: -0.09, y0: -0.22, x1: 0.09, y1: -0.17, r: 0 }, color: 'flashBand', shade: 1 },
    { shape: { kind: 'rect', x0: -0.06, y0: -0.4, x1: 0.06, y1: -0.32, r: 0.015 }, color: 'flashCap', shade: 1 },
    {
      shape: {
        kind: 'poly',
        pts: [
          [0.03, -0.41],
          [0.07, -0.41],
          [0.125, -0.3],
          [0.12, -0.02],
          [0.09, -0.02],
          [0.09, -0.3],
        ],
      },
      color: 'spoon',
      shade: 1,
    },
  ],
  pin: flashPin,
};

/** Decoy: squat olive can with a red band and a dark cap. */
export const DECOY_SPEC: ItemSpec = {
  pivot: [0, -0.08],
  parts: [
    { shape: { kind: 'rect', x0: -0.1, y0: -0.27, x1: 0.1, y1: 0.13, r: 0.05 }, color: 'decoyBody', shade: 1.2 },
    { shape: { kind: 'rect', x0: -0.1, y0: -0.05, x1: 0.1, y1: -0.01, r: 0 }, color: 'decoyBand', shade: 0.8 },
    { shape: { kind: 'rect', x0: -0.065, y0: -0.34, x1: 0.065, y1: -0.26, r: 0.02 }, color: 'decoyCap', shade: 1 },
    {
      shape: {
        kind: 'poly',
        pts: [
          [0.03, -0.35],
          [0.07, -0.35],
          [0.13, -0.25],
          [0.125, -0.02],
          [0.1, -0.02],
          [0.1, -0.25],
        ],
      },
      color: 'spoon',
      shade: 1,
    },
  ],
  pin: [{ shape: { kind: 'ring', cx: -0.1, cy: -0.36, r: 0.06, inner: 0.036 }, color: 'pinRing', shade: 1 }],
};

/** Off hand: a fist with its forearm reaching in from the bottom-left. Origin at the fist. */
export const LEFT_HAND_SPEC: readonly PartSpec[] = [
  { shape: { kind: 'band', p0: [0, 0.05], p1: [-0.55, 1.1], w0: 0.2, w1: 0.32, from: 0.15, to: 1 }, color: 'sleeve', shade: 1 },
  { shape: { kind: 'band', p0: [0, 0.05], p1: [-0.55, 1.1], w0: 0.2, w1: 0.32, from: 0.15, to: 0.22 }, color: 'cuff', shade: 1 },
  { shape: { kind: 'band', p0: [0, 0.05], p1: [-0.55, 1.1], w0: 0.19, w1: 0.32, from: 0, to: 0.16 }, color: 'glove', shade: 1 },
  { shape: { kind: 'ellipse', cx: 0, cy: 0, rx: 0.13, ry: 0.11 }, color: 'glove', shade: 1 },
  { shape: { kind: 'ellipse', cx: 0.08, cy: -0.06, rx: 0.06, ry: 0.04 }, color: 'gloveKnuckle', shade: 0.8 },
];

/** Where a detached pin's ring centre sits relative to the off hand's fist, hooked on the fingers. */
export const PIN_ON_LEFT_HAND = [0.1, -0.1] as const;
