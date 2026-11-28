import { simplifyPath } from "./geometry";
import type { Point } from "./types";

export type Comp = {
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cx: number;
  cy: number;
};

export function dilate(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let on = 0;
      for (let dy = -radius; dy <= radius && !on; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          if (mask[yy * w + xx]) {
            on = 1;
            break;
          }
        }
      }
      out[y * w + x] = on;
    }
  }
  return out;
}

export function erode(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let on = 1;
      for (let dy = -radius; dy <= radius && on; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) {
          on = 0;
          break;
        }
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w || !mask[yy * w + xx]) {
            on = 0;
            break;
          }
        }
      }
      out[y * w + x] = on;
    }
  }
  return out;
}

export function closeMask(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  return erode(dilate(mask, w, h, radius), w, h, radius);
}

export function components(mask: Uint8Array, w: number, h: number, minArea = 1): Comp[] {
  const labels = new Int32Array(w * h);
  const out: Comp[] = [];
  const stack: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || labels[i]) continue;
    stack.push(i);
    labels[i] = 1;
    let area = 0;
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    let sumX = 0;
    let sumY = 0;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w;
      const y = (p / w) | 0;
      area++;
      sumX += x;
      sumY += y;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (x > 0 && mask[p - 1] && !labels[p - 1]) {
        labels[p - 1] = 1;
        stack.push(p - 1);
      }
      if (x + 1 < w && mask[p + 1] && !labels[p + 1]) {
        labels[p + 1] = 1;
        stack.push(p + 1);
      }
      if (y > 0 && mask[p - w] && !labels[p - w]) {
        labels[p - w] = 1;
        stack.push(p - w);
      }
      if (y + 1 < h && mask[p + w] && !labels[p + w]) {
        labels[p + w] = 1;
        stack.push(p + w);
      }
    }
    if (area >= minArea) {
      out.push({ area, minX, minY, maxX, maxY, cx: sumX / area, cy: sumY / area });
    }
  }
  return out;
}

export function rectPoints(x: number, y: number, bw: number, bh: number, w: number, h: number): Point[] {
  const x1 = Math.min(w, x + bw);
  const y1 = Math.min(h, y + bh);
  return [
    { x: x / w, y: y / h },
    { x: x1 / w, y: y / h },
    { x: x1 / w, y: y1 / h },
    { x: x / w, y: y1 / h },
  ];
}

/** Outer silhouette from the first and last hit in each column, then simplified. */
export function silhouette(mask: Uint8Array, w: number, h: number, epsilon: number): Point[] {
  const top: Point[] = [];
  const bottom: Point[] = [];
  for (let x = 0; x < w; x++) {
    let y0 = -1;
    let y1 = -1;
    for (let y = 0; y < h; y++) {
      if (mask[y * w + x]) {
        if (y0 < 0) y0 = y;
        y1 = y;
      }
    }
    if (y0 >= 0) {
      top.push({ x, y: y0 });
      bottom.push({ x, y: y1 });
    }
  }
  if (top.length < 4) return [];
  const step = Math.max(1, Math.floor(top.length / 48));
  const reducedTop = top.filter((_, i) => i % step === 0 || i === top.length - 1);
  const reducedBottom = bottom.filter((_, i) => i % step === 0 || i === bottom.length - 1);
  const raw = [...reducedTop, ...reducedBottom.reverse()];
  const simple = simplifyPath(raw, epsilon);
  if (simple.length > 24) return simplifyPath(raw, epsilon * 1.8);
  return simple;
}

export function normalizePoints(points: Point[], w: number, h: number): Point[] {
  return points.map((p) => ({ x: p.x / w, y: p.y / h }));
}

export function floodFromSeeds(allowed: Uint8Array, seeds: number[], w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const seen = new Uint8Array(w * h);
  const stack = seeds.slice();
  while (stack.length) {
    const p = stack.pop()!;
    if (p < 0 || p >= allowed.length || seen[p] || !allowed[p]) continue;
    seen[p] = 1;
    out[p] = 1;
    const x = p % w;
    const y = (p / w) | 0;
    if (x > 0) stack.push(p - 1);
    if (x + 1 < w) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y + 1 < h) stack.push(p + w);
  }
  return out;
}
