import { type DraftElement, isLine } from './draft.js';

export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function boundsOf(el: DraftElement): Bounds {
  if (isLine(el)) {
    const x = Math.min(el.x1, el.x2);
    const y = Math.min(el.y1, el.y2);
    return { x, y, w: Math.abs(el.x2 - el.x1), h: Math.abs(el.y2 - el.y1) };
  }
  return { x: el.x, y: el.y, w: el.w, h: el.h };
}

export function centerOf(b: Bounds): Point {
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

export function unionBounds(all: readonly Bounds[]): Bounds | null {
  if (all.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of all) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function intersects(a: Bounds, b: Bounds): boolean {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

/** True when `inner` lies inside `outer`, give or take `slack` on every side. */
export function contains(outer: Bounds, inner: Bounds, slack = 0): boolean {
  return (
    inner.x >= outer.x - slack &&
    inner.y >= outer.y - slack &&
    inner.x + inner.w <= outer.x + outer.w + slack &&
    inner.y + inner.h <= outer.y + outer.h + slack
  );
}

export function normalize(a: Point, b: Point): Bounds {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Whether a point picks an element. An unfilled shape is picked only on its border,
 * so that things drawn inside a frame stay reachable; `tolerance` is in sheet units.
 */
export function hitTest(el: DraftElement, p: Point, tolerance: number): boolean {
  if (isLine(el)) {
    return distanceToSegment(p, { x: el.x1, y: el.y1 }, { x: el.x2, y: el.y2 }) <= tolerance + el.strokeWidth / 2;
  }
  const b = boundsOf(el);
  const inside = p.x >= b.x - tolerance && p.x <= b.x + b.w + tolerance && p.y >= b.y - tolerance && p.y <= b.y + b.h + tolerance;
  if (!inside) return false;
  if (el.type === 'text' || el.type === 'instruction') return true;

  const filled = el.fill !== 'none';
  if (el.type === 'rect') {
    if (filled) return true;
    const deep =
      p.x > b.x + tolerance && p.x < b.x + b.w - tolerance && p.y > b.y + tolerance && p.y < b.y + b.h - tolerance;
    return !deep;
  }
  // Ellipse: compare against the unit circle.
  const rx = b.w / 2;
  const ry = b.h / 2;
  if (rx === 0 || ry === 0) return true;
  const c = centerOf(b);
  const outer = ((p.x - c.x) / (rx + tolerance)) ** 2 + ((p.y - c.y) / (ry + tolerance)) ** 2;
  if (outer > 1) return false;
  if (filled) return true;
  const innerRx = rx - tolerance;
  const innerRy = ry - tolerance;
  if (innerRx <= 0 || innerRy <= 0) return true;
  return ((p.x - c.x) / innerRx) ** 2 + ((p.y - c.y) / innerRy) ** 2 >= 1;
}

/** Where the line from the middle of `b` towards `toward` crosses the border of `b`. */
export function borderPoint(b: Bounds, toward: Point): Point {
  const c = centerOf(b);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const scaleX = dx === 0 ? Infinity : b.w / 2 / Math.abs(dx);
  const scaleY = dy === 0 ? Infinity : b.h / 2 / Math.abs(dy);
  const scale = Math.min(scaleX, scaleY);
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}

/** The same for an ellipse inscribed in `b`. */
export function ellipseBorderPoint(b: Bounds, toward: Point): Point {
  const c = centerOf(b);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  const rx = b.w / 2;
  const ry = b.h / 2;
  if ((dx === 0 && dy === 0) || rx === 0 || ry === 0) return c;
  const scale = 1 / Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2);
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}

/** The point on an element that an instruction's pointer ends at. */
export function anchorOn(el: DraftElement, from: Point): Point {
  if (isLine(el)) return { x: (el.x1 + el.x2) / 2, y: (el.y1 + el.y2) / 2 };
  const b = boundsOf(el);
  return el.type === 'ellipse' ? ellipseBorderPoint(b, from) : borderPoint(b, from);
}

/** The three corners of an arrowhead whose tip is at `to`. */
export function arrowHead(from: Point, to: Point, size: number): [Point, Point, Point] {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const spread = Math.PI / 7;
  return [
    to,
    { x: to.x - size * Math.cos(angle - spread), y: to.y - size * Math.sin(angle - spread) },
    { x: to.x - size * Math.cos(angle + spread), y: to.y - size * Math.sin(angle + spread) },
  ];
}

/** The smallest element whose box holds the point: what an instruction dropped there is about. */
export function elementAt(elements: readonly DraftElement[], p: Point, tolerance: number): DraftElement | null {
  let best: DraftElement | null = null;
  let bestArea = Infinity;
  for (const el of elements) {
    if (el.type === 'instruction') continue;
    const b = boundsOf(el);
    const picked = isLine(el)
      ? hitTest(el, p, tolerance)
      : p.x >= b.x - tolerance && p.x <= b.x + b.w + tolerance && p.y >= b.y - tolerance && p.y <= b.y + b.h + tolerance;
    if (!picked) continue;
    const area = isLine(el) ? 0 : b.w * b.h;
    if (area <= bestArea) {
      best = el;
      bestArea = area;
    }
  }
  return best;
}

export function translate<T extends DraftElement>(el: T, dx: number, dy: number): T {
  if (isLine(el)) return { ...el, x1: el.x1 + dx, y1: el.y1 + dy, x2: el.x2 + dx, y2: el.y2 + dy };
  return { ...el, x: el.x + dx, y: el.y + dy };
}
