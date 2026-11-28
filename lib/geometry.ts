import type { Point } from "./types";

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpPoint(a: Point, b: Point, t: number): Point {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

export function centroid(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

export function signedArea(points: Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    area += points[i].x * points[j].y - points[j].x * points[i].y;
  }
  return area / 2;
}

export function pointInPolygon(p: Point, poly: Point[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const yi = poly[i].y;
    const yj = poly[j].y;
    const xi = poly[i].x;
    const xj = poly[j].x;
    const hit = yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi || 1e-12) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function bboxOf(points: Point[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function translatePoints(points: Point[], dx: number, dy: number): Point[] {
  return points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

/** Ramer–Douglas–Peucker. Epsilon is in the same units as the points. */
export function simplifyPath(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return points.map((p) => ({ ...p }));
  const keep = new Array(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop()!;
    let maxDist = 0;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const d = distToSegment(points[i], points[start], points[end]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (index !== -1 && maxDist > epsilon) {
      keep[index] = true;
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, i) => keep[i]).map((p) => ({ ...p }));
}

function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

function pointInTri(p: Point, a: Point, b: Point, c: Point): boolean {
  const d1 = cross(p.x - b.x, p.y - b.y, a.x - b.x, a.y - b.y);
  const d2 = cross(p.x - c.x, p.y - c.y, b.x - c.x, b.y - c.y);
  const d3 = cross(p.x - a.x, p.y - a.y, c.x - a.x, c.y - a.y);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/**
 * Ear-clip a simple polygon into triangle vertices (groups of 3).
 * Y is flipped internally so the clipper sees a y-up winding.
 */
export function triangulate(polygon: Point[]): Point[] {
  const pts = polygon.map((p) => ({ x: p.x, y: -p.y }));
  if (signedArea(pts) < 0) pts.reverse();
  const index = pts.map((_, i) => i);
  const tris: Point[] = [];
  let guard = 0;
  while (index.length > 3 && guard < 500) {
    guard++;
    let clipped = false;
    for (let i = 0; i < index.length; i++) {
      const i0 = index[(i + index.length - 1) % index.length];
      const i1 = index[i];
      const i2 = index[(i + 1) % index.length];
      const a = pts[i0];
      const b = pts[i1];
      const c = pts[i2];
      if (cross(b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y) <= 1e-12) continue;
      let contains = false;
      for (const j of index) {
        if (j === i0 || j === i1 || j === i2) continue;
        if (pointInTri(pts[j], a, b, c)) {
          contains = true;
          break;
        }
      }
      if (contains) continue;
      tris.push({ x: a.x, y: -a.y }, { x: b.x, y: -b.y }, { x: c.x, y: -c.y });
      index.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (index.length === 3) {
    const a = pts[index[0]];
    const b = pts[index[1]];
    const c = pts[index[2]];
    tris.push({ x: a.x, y: -a.y }, { x: b.x, y: -b.y }, { x: c.x, y: -c.y });
  }
  return tris;
}

export function subdivideClosed(points: Point[], maxEdge: number): Point[] {
  if (points.length < 2 || maxEdge <= 0) return points.map((p) => ({ ...p }));
  const out: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    out.push({ ...a });
    const d = dist(a, b);
    const n = Math.floor(d / maxEdge);
    for (let s = 1; s < n; s++) out.push(lerpPoint(a, b, s / n));
  }
  return out;
}
