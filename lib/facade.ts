import { centroid, dist } from "./geometry";
import { applyH, homography, invert3, unitQuad } from "./homography";
import type { Raster } from "./raster";
import type { Point } from "./types";
import { clamp } from "./utils";

export type Quad = [Point, Point, Point, Point];

function copy(p: Point): Point {
  return { x: p.x, y: p.y };
}

function clampPoint(p: Point): Point {
  return { x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) };
}

function bboxQuad(points: Point[], pad: number): Quad {
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const hx = Math.max(0.04, (maxX - minX) / 2) * (1 + pad);
  const hy = Math.max(0.04, (maxY - minY) / 2) * (1 + pad);
  return [
    clampPoint({ x: cx - hx, y: cy - hy }),
    clampPoint({ x: cx + hx, y: cy - hy }),
    clampPoint({ x: cx + hx, y: cy + hy }),
    clampPoint({ x: cx - hx, y: cy + hy }),
  ];
}

function cross(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
}

function quadOk(quad: Quad): boolean {
  const area = Math.abs(
    quad.reduce((sum, p, i) => {
      const n = quad[(i + 1) % 4];
      return sum + p.x * n.y - n.x * p.y;
    }, 0) / 2,
  );
  if (area < 0.02) return false;
  const signs = [0, 1, 2, 3].map((i) => cross(quad[i], quad[(i + 1) % 4], quad[(i + 2) % 4]));
  return signs.every((s) => s > 0.0005) || signs.every((s) => s < -0.0005);
}

function extremeQuad(points: Point[]): Quad {
  let tl = points[0];
  let tr = points[0];
  let br = points[0];
  let bl = points[0];
  for (const p of points) {
    if (p.x + p.y < tl.x + tl.y) tl = p;
    if (p.x - p.y > tr.x - tr.y) tr = p;
    if (p.x + p.y > br.x + br.y) br = p;
    if (p.x - p.y < bl.x - bl.y) bl = p;
  }
  const c = centroid(points);
  const grow = (p: Point): Point => clampPoint({ x: c.x + (p.x - c.x) * 1.04, y: c.y + (p.y - c.y) * 1.04 });
  return [grow(tl), grow(tr), grow(br), grow(bl)].map(copy) as Quad;
}

/** Photo-space quad (TL, TR, BR, BL) around the mapped house. */
export function facadeQuad(surfaces: { points: Point[] }[]): Quad {
  const points = surfaces.flatMap((surface) => surface.points).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (points.length < 3) return unitQuad();
  const extreme = extremeQuad(points);
  if (quadOk(extreme)) return extreme;
  return bboxQuad(points, 0.04);
}

export function rectifiedSize(quad: Quad, photoW: number, photoH: number, maxEdge = 960): { width: number; height: number } {
  const px = (p: Point) => ({ x: p.x * photoW, y: p.y * photoH });
  const [tl, tr, br, bl] = quad.map(px);
  const width = Math.max(1, (dist(tl, tr) + dist(bl, br)) / 2);
  const height = Math.max(1, (dist(tl, bl) + dist(tr, br)) / 2);
  const scale = maxEdge / Math.max(width, height);
  return {
    width: Math.max(32, Math.round(width * scale)),
    height: Math.max(32, Math.round(height * scale)),
  };
}

function sampleBilinear(src: Raster, x: number, y: number): [number, number, number, number] {
  if (x < 0 || y < 0 || x > src.width - 1 || y > src.height - 1) return [0, 0, 0, 0];
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(src.width - 1, x0 + 1);
  const y1 = Math.min(src.height - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;
  const at = (px: number, py: number) => {
    const i = (py * src.width + px) * 4;
    return [src.data[i], src.data[i + 1], src.data[i + 2], src.data[i + 3] || 255] as [number, number, number, number];
  };
  const a = at(x0, y0);
  const b = at(x1, y0);
  const c = at(x0, y1);
  const d = at(x1, y1);
  const mix = (i: number) => (a[i] * (1 - tx) + b[i] * tx) * (1 - ty) + (c[i] * (1 - tx) + d[i] * tx) * ty;
  return [mix(0), mix(1), mix(2), mix(3)];
}

/** Warp the photo so `quad` becomes a straight rectangle. */
export function rectifyPhoto(src: Raster, quad: Quad, maxEdge = 960): Raster {
  const size = rectifiedSize(quad, src.width, src.height, maxEdge);
  const H = homography(quad, unitQuad());
  const inv = H ? invert3(H) : null;
  if (!inv) {
    return { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
  }
  const data = new Uint8ClampedArray(size.width * size.height * 4);
  for (let y = 0; y < size.height; y++) {
    const v = (y + 0.5) / size.height;
    for (let x = 0; x < size.width; x++) {
      const u = (x + 0.5) / size.width;
      const p = applyH(inv, { x: u, y: v });
      const [r, g, b, a] = sampleBilinear(src, p.x * (src.width - 1), p.y * (src.height - 1));
      const o = (y * size.width + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = a || 255;
    }
  }
  return { width: size.width, height: size.height, data };
}
