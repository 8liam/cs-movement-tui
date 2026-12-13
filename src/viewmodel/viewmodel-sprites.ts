// Turns the authored sprite specs (viewmodel-sprites.config.ts) into
// polygons once, and resolves part colours for a team.

import { ellipse, roundedRect } from './pixel-raster';
import { DEG2RAD as DEG } from './viewmodel-motion.config';
import { LAYOUT, PALETTE, SLEEVE } from './terminal-viewmodel.config';
import {
  ARM_SPEC,
  DECOY_SPEC,
  FINGERS_SPEC,
  FLASH_SPEC,
  HAND_BACK_SPEC,
  KNIFE_SPEC,
  LEFT_HAND_SPEC,
  type ItemSpec,
  type PartColor,
  type PartSpec,
  type ShapeSpec,
} from './viewmodel-sprites.config';
import type { ItemKind, Team } from './Viewmodel.types';
import type { Contour, ItemSprite, SpritePart, Vec2 } from './terminal-viewmodel.types';

/** Degrees between arc points: twice as fine as a full circle's segments. */
const ARC_STEP_DEG = 360 / LAYOUT.circleSegments / 2;

function arc(cx: number, cy: number, r: number, fromDeg: number, toDeg: number): Vec2[] {
  const n = Math.max(2, Math.ceil(Math.abs(toDeg - fromDeg) / ARC_STEP_DEG));
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (fromDeg + ((toDeg - fromDeg) * i) / n) * DEG;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

function contours(shape: ShapeSpec): Contour[] {
  switch (shape.kind) {
    case 'poly':
      return [shape.pts.map(([x, y]) => ({ x, y }))];
    case 'ellipse':
      return [ellipse(shape.cx, shape.cy, shape.rx, shape.ry, LAYOUT.circleSegments)];
    case 'ring':
      return [
        ellipse(shape.cx, shape.cy, shape.r, shape.r, LAYOUT.circleSegments),
        ellipse(shape.cx, shape.cy, shape.inner, shape.inner, LAYOUT.circleSegments),
      ];
    case 'rect':
      return [roundedRect(shape.x0, shape.y0, shape.x1, shape.y1, shape.r)];
    case 'band': {
      const [x0, y0] = shape.p0;
      const [x1, y1] = shape.p1;
      const len = Math.hypot(x1 - x0, y1 - y0);
      const nx = -(y1 - y0) / len;
      const ny = (x1 - x0) / len;
      const at = (t: number, side: 1 | -1): Vec2 => {
        const w = (shape.w0 + (shape.w1 - shape.w0) * t) / 2;
        return { x: x0 + (x1 - x0) * t + nx * w * side, y: y0 + (y1 - y0) * t + ny * w * side };
      };
      return [[at(shape.from, 1), at(shape.to, 1), at(shape.to, -1), at(shape.from, -1)]];
    }
    case 'crescent': {
      const { outer, inner } = shape;
      const out = arc(outer.cx, outer.cy, outer.r, shape.from, shape.to);
      const back = arc(inner.cx, inner.cy, inner.r, shape.to, shape.from);
      return [[...out, { x: shape.tip[0], y: shape.tip[1] }, ...back]];
    }
  }
}

function colorOf(c: PartColor, team: Team): number {
  if (c === 'sleeve') return SLEEVE[team].sleeve;
  if (c === 'cuff') return SLEEVE[team].cuff;
  return PALETTE[c];
}

/** Parts with polygons built and colours resolved for one team. */
function parts(specs: readonly PartSpec[], team: Team): SpritePart[] {
  return specs.map((p) => ({ contours: contours(p.shape), color: colorOf(p.color, team), shade: p.shade }));
}

function item(spec: ItemSpec, team: Team): ItemSprite {
  return { parts: parts(spec.parts, team), pin: parts(spec.pin, team), pivot: { x: spec.pivot[0], y: spec.pivot[1] } };
}

/** Centre of a pin's ring (its first ring part), or the origin if it has none. */
export function pinAnchor(sprite: ItemSprite): Vec2 {
  const ring = sprite.pin[0]?.contours[0];
  if (!ring || ring.length === 0) return { x: 0, y: 0 };
  const sum = ring.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / ring.length, y: sum.y / ring.length };
}

export interface SpriteSet {
  readonly arm: readonly SpritePart[];
  readonly handBack: readonly SpritePart[];
  readonly fingers: readonly SpritePart[];
  readonly leftHand: readonly SpritePart[];
  readonly items: Readonly<Record<ItemKind, ItemSprite>>;
}

const ITEM_SPECS = { knife: KNIFE_SPEC, flashbang: FLASH_SPEC, decoy: DECOY_SPEC } as const satisfies Record<ItemKind, ItemSpec>;

export function buildSprites(team: Team): SpriteSet {
  return {
    arm: parts(ARM_SPEC, team),
    handBack: parts(HAND_BACK_SPEC, team),
    fingers: parts(FINGERS_SPEC, team),
    leftHand: parts(LEFT_HAND_SPEC, team),
    items: { knife: item(ITEM_SPECS.knife, team), flashbang: item(ITEM_SPECS.flashbang, team), decoy: item(ITEM_SPECS.decoy, team) },
  };
}
