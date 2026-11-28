import { pointInPolygon, simplifyPath } from "./geometry";
import {
  closeMask,
  components,
  dilate,
  erode,
  floodFromSeeds,
  rectPoints,
  silhouette,
} from "./mask";
import { downscale, lumaOf, sobel, type Raster } from "./raster";
import type { Point, SurfaceKind } from "./types";

export type SurfaceDraft = {
  kind: SurfaceKind;
  name: string;
  points: Point[];
  score: number;
};

type Rect = { x: number; y: number; w: number; h: number; score: number };

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

function integral(src: Float32Array, w: number, h: number): Float64Array {
  const ii = new Float64Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let row = 0;
    for (let x = 1; x <= w; x++) {
      row += src[(y - 1) * w + (x - 1)];
      ii[y * (w + 1) + x] = ii[(y - 1) * (w + 1) + x] + row;
    }
  }
  return ii;
}

function rectSum(ii: Float64Array, stride: number, x: number, y: number, w: number, h: number): number {
  const x2 = x + w;
  const y2 = y + h;
  return ii[y2 * stride + x2] - ii[y * stride + x2] - ii[y2 * stride + x] + ii[y * stride + x];
}

function findGarage(
  luma: Float32Array,
  edge: Float32Array,
  w: number,
  h: number,
  wallLuma: number,
): Rect | null {
  const stride = w + 1;
  const lumaII = integral(luma, w, h);
  const edgeII = integral(edge, w, h);
  const dark = new Float32Array(w * h);
  for (let i = 0; i < dark.length; i++) {
    if (luma[i] < wallLuma * 0.5) dark[i] = 1;
  }
  const darkII = integral(dark, w, h);
  let best: Rect | null = null;
  const yStart = Math.floor(h * 0.42);
  const yEnd = Math.floor(h * 0.9);
  for (let y = yStart; y < yEnd; y += 4) {
    for (let x = 2; x < w * 0.78; x += 4) {
      for (let bh = Math.floor(h * 0.1); bh <= Math.floor(h * 0.28); bh += 4) {
        if (y + bh >= h - 1) break;
        for (let bw = Math.floor(w * 0.12); bw <= Math.floor(w * 0.36); bw += 4) {
          if (x + bw >= w - 1) break;
          const aspect = bw / bh;
          if (aspect < 1.15 || aspect > 3.1) continue;
          const outerE = rectSum(edgeII, stride, x, y, bw, bh);
          const innerE = rectSum(edgeII, stride, x + 2, y + 2, bw - 4, bh - 4);
          const border = Math.max(0, outerE - innerE);
          const perim = 2 * (bw + bh);
          const borderMean = border / perim;
          const area = Math.max(1, (bw - 6) * (bh - 6));
          const interiorL = rectSum(lumaII, stride, x + 3, y + 3, bw - 6, bh - 6) / area;
          const interiorE = rectSum(edgeII, stride, x + 3, y + 3, bw - 6, bh - 6) / area;
          const darkFrac = rectSum(darkII, stride, x + 3, y + 3, bw - 6, bh - 6) / area;
          if (darkFrac > 0.14) continue;
          if (Math.abs(interiorL - wallLuma) > 38) continue;
          if (borderMean < 18) continue;
          if (interiorE < 4 || interiorE > 40) continue;
          const score = borderMean * 1.4 + interiorE * 0.8 + (bw * bh) / (w * h) * 80;
          if (!best || score > best.score) best = { x, y, w: bw, h: bh, score };
        }
      }
    }
  }
  return best;
}

function insideRect(cx: number, cy: number, rect: Rect, pad = 2): boolean {
  return cx >= rect.x - pad && cy >= rect.y - pad && cx <= rect.x + rect.w + pad && cy <= rect.y + rect.h + pad;
}

function regularizeWindows(rects: Rect[], h: number): Rect[] {
  const rows: Rect[][] = [];
  const sorted = rects.slice().sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  for (const rect of sorted) {
    const cy = rect.y + rect.h / 2;
    const row = rows.find((group) => Math.abs(group[0].y + group[0].h / 2 - cy) < h * 0.055);
    if (row) row.push(rect);
    else rows.push([rect]);
  }
  const out: Rect[] = [];
  for (const row of rows) {
    if (row.length < 2) {
      out.push(...row);
      continue;
    }
    const height = median(row.map((rect) => rect.h));
    const cy = median(row.map((rect) => rect.y + rect.h / 2));
    const widths = row.map((rect) => rect.w);
    const width = median(widths);
    const similar = widths.every((value) => Math.abs(value - width) / width < 0.35);
    for (const rect of row) {
      const w = similar ? width : rect.w;
      const x = rect.x + rect.w / 2 - w / 2;
      out.push({ ...rect, x, y: cy - height / 2, w, h: height });
    }
  }
  return out;
}

function pushUnique(drafts: SurfaceDraft[], draft: SurfaceDraft) {
  const dup = drafts.some((other) => {
    if (other.kind !== draft.kind) return false;
    const ac = {
      x: draft.points.reduce((s, p) => s + p.x, 0) / draft.points.length,
      y: draft.points.reduce((s, p) => s + p.y, 0) / draft.points.length,
    };
    const bc = {
      x: other.points.reduce((s, p) => s + p.x, 0) / other.points.length,
      y: other.points.reduce((s, p) => s + p.y, 0) / other.points.length,
    };
    return Math.hypot(ac.x - bc.x, ac.y - bc.y) < 0.03;
  });
  if (!dup) drafts.push(draft);
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))));
  return sorted[index];
}

function mergeRects(rects: Rect[]): Rect[] {
  const list = rects.map((rect) => ({ ...rect }));
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < list.length; i++) {
      let merged = false;
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const ax2 = a.x + a.w;
        const ay2 = a.y + a.h;
        const bx2 = b.x + b.w;
        const by2 = b.y + b.h;
        const gapX = Math.max(0, Math.max(a.x, b.x) - Math.min(ax2, bx2));
        const gapY = Math.max(0, Math.max(a.y, b.y) - Math.min(ay2, by2));
        const overlapX = Math.min(ax2, bx2) - Math.max(a.x, b.x);
        const overlapY = Math.min(ay2, by2) - Math.max(a.y, b.y);
        const minH = Math.min(a.h, b.h);
        const minW = Math.min(a.w, b.w);
        const horizontal = gapX <= minH * 0.38 && overlapY >= minH * 0.5;
        const vertical = gapY <= minW * 0.38 && overlapX >= minW * 0.5;
        if (!(horizontal || vertical)) continue;
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        list[i] = {
          x,
          y,
          w: Math.max(ax2, bx2) - x,
          h: Math.max(ay2, by2) - y,
          score: a.score + b.score,
        };
        list.splice(j, 1);
        merged = true;
        changed = true;
        break;
      }
      if (merged) break;
    }
  }
  return list;
}

function skylineRoof(
  roof: Uint8Array,
  sky: Uint8Array,
  w: number,
  h: number,
): { points: Point[]; covered: Uint8Array } | null {
  const covered = new Uint8Array(w * h);
  const top: Point[] = [];
  const bottom: Point[] = [];
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h && sky[y * w + x]) y++;
    if (y >= h || !roof[y * w + x]) continue;
    const y0 = y;
    while (y < h && roof[y * w + x]) {
      covered[y * w + x] = 1;
      y++;
    }
    if (y - y0 < 2) continue;
    top.push({ x, y: y0 });
    bottom.push({ x, y: y - 1 });
  }
  if (top.length < 8) return null;
  const smooth = (points: Point[]) => {
    const ys = points.map((point) => point.y);
    const radius = 5;
    return points.map((point, index) => {
      const window: number[] = [];
      for (let k = -radius; k <= radius; k++) {
        const j = index + k;
        if (j >= 0 && j < ys.length) window.push(ys[j]);
      }
      window.sort((a, b) => a - b);
      return { x: point.x, y: window[window.length >> 1] };
    });
  };
  const smoothTop = smooth(top);
  const smoothBottom = smooth(bottom);
  top.length = 0;
  bottom.length = 0;
  top.push(...smoothTop);
  bottom.push(...smoothBottom);
  const step = Math.max(1, Math.floor(top.length / 22));
  const reducedTop = top.filter((_, index) => index % step === 0 || index === top.length - 1);
  const reducedBottom = bottom.filter((_, index) => index % step === 0 || index === bottom.length - 1);
  const simple = simplifyPath([...reducedTop, ...reducedBottom.reverse()], 1.7);
  if (simple.length < 4) return null;
  return {
    points: simple.map((point) => ({ x: point.x / w, y: point.y / h })),
    covered,
  };
}

/**
 * Detect facade planes from a house photo.
 * Offline: sky/roof color, row-relative openings, and a rectangle search for the garage.
 */
export function detectSurfaces(source: Raster): SurfaceDraft[] {
  const img = downscale(source, 360);
  const w = img.width;
  const h = img.height;
  const n = w * h;
  const luma = lumaOf(img);
  const edge = sobel(luma, w, h);
  const data = img.data;

  const skyColor = new Uint8Array(n);
  const grass = new Uint8Array(n);
  const lowChroma: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const L = luma[i];
      if (b > r + 35 && b > g + 18 && y < h * 0.62 && L > 18 && L < 150) skyColor[i] = 1;
      if (y > h * 0.55 && g > r + 4 && g >= b && chroma > 8 && L < 170) grass[i] = 1;
      if (chroma < 46 && !(b > r + 8 && y < h * 0.5)) lowChroma.push(L);
    }
  }
  const skySeeds: number[] = [];
  for (let x = 0; x < w; x++) if (skyColor[x]) skySeeds.push(x);
  const sky = floodFromSeeds(skyColor, skySeeds, w, h);
  const central: number[] = [];
  for (let y = Math.floor(h * 0.2); y < Math.floor(h * 0.72); y++) {
    for (let x = Math.floor(w * 0.26); x < Math.floor(w * 0.74); x++) {
      const i = y * w + x;
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (chroma < 70 && !(b > r + 40 && b > g + 18)) central.push(luma[i]);
    }
  }
  const wallLuma = central.length > 20 ? percentile(central, 0.7) : percentile(lowChroma, 0.72);

  const roofColor = new Uint8Array(n);
  const siding = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (sky[i] || grass[i]) continue;
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const L = luma[i];
    if (chroma < 70 && L > wallLuma - 24 && L < wallLuma + 48) siding[i] = 1;
    if (chroma < 44 && L > 12 && L < wallLuma - 30) roofColor[i] = 1;
  }
  const roofSeeds: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!roofColor[i]) continue;
      if (sky[i - w] || sky[i - 1] || sky[i + 1] || sky[i + w]) roofSeeds.push(i);
    }
  }
  const roof = floodFromSeeds(roofColor, roofSeeds, w, h);
  const drafts: SurfaceDraft[] = [];

  const roofShape = skylineRoof(roof, sky, w, h);
  if (roofShape && roofShape.points.length <= 40) {
    drafts.push({ kind: "roof", name: "Roof", score: 0.8, points: roofShape.points });
  }

  const dark = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (sky[i] || grass[i] || roof[i]) continue;
      const L = luma[i];
      if (L + 16 < wallLuma && L < wallLuma * 0.66) dark[i] = 1;
    }
  }
  const closed = erode(dilate(dark, w, h, 4), w, h, 2);
  const comps = components(closed, w, h, Math.max(12, Math.floor(n * 0.00045)));
  let openingRects: Rect[] = [];
  for (const comp of comps) {
    const bw = comp.maxX - comp.minX + 1;
    const bh = comp.maxY - comp.minY + 1;
    const rectness = comp.area / (bw * bh);
    if (rectness < 0.38) continue;
    const aspect = bw / Math.max(1, bh);
    if (aspect > 3.2 || aspect < 0.22) continue;
    if (bw < w * 0.03 || bh < h * 0.045) continue;
    if (bw > w * 0.34 || bh > h * 0.42) continue;
    if (comp.minX < w * 0.015 || comp.maxX > w * 0.985) continue;
    if (comp.minY > h * 0.8) continue;
    openingRects.push({ x: comp.minX, y: comp.minY, w: bw, h: bh, score: rectness * comp.area });
  }
  openingRects = mergeRects(openingRects);

  const garage = findGarage(luma, edge, w, h, wallLuma);
  if (garage && garage.score > 28) {
    drafts.push({
      kind: "garage",
      name: "Garage door",
      score: garage.score,
      points: rectPoints(garage.x, garage.y, garage.w, garage.h, w, h),
    });
    openingRects = openingRects.filter((rect) => !insideRect(rect.x + rect.w / 2, rect.y + rect.h / 2, garage, 1));
  }

  let door: Rect | null = null;
  const windows: Rect[] = [];
  for (const rect of openingRects) {
    const aspect = rect.w / Math.max(1, rect.h);
    const cy = rect.y + rect.h / 2;
    const cx = (rect.x + rect.w / 2) / w;
    const doorLike =
      aspect < 0.92 &&
      rect.h > rect.w * 1.08 &&
      cy > h * 0.46 &&
      cx > 0.34 &&
      cx < 0.7 &&
      rect.h > h * 0.08 &&
      rect.w < w * 0.22;
    if (doorLike) {
      const centerBias = 1 - Math.abs((rect.x + rect.w / 2) / w - 0.5);
      const score = rect.score * Math.max(0.25, centerBias);
      if (!door || score > door.score) door = { ...rect, score };
      continue;
    }
    if (aspect < 2.5) windows.push(rect);
  }

  if (!door) {
    const warm = new Uint8Array(n);
    for (let y = Math.floor(h * 0.36); y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (sky[i] || grass[i]) continue;
        const r = data[i * 4];
        const g = data[i * 4 + 1];
        const b = data[i * 4 + 2];
        if (r > 105 && r > b + 26 && r + 18 > g) warm[i] = 1;
      }
    }
    const warmComps = components(closeMask(warm, w, h, 2), w, h, Math.floor(n * 0.001));
    for (const comp of warmComps) {
      const bw = comp.maxX - comp.minX + 1;
      const bh = comp.maxY - comp.minY + 1;
      const aspect = bw / Math.max(1, bh);
      const rectness = comp.area / (bw * bh);
      if (rectness < 0.35 || aspect > 1.15 || bh < h * 0.06 || bw > w * 0.28) continue;
      const score = bh * rectness * (1 - Math.abs(comp.cx / w - 0.5));
      if (!door || score > door.score) door = { x: comp.minX, y: comp.minY, w: bw, h: bh, score };
    }
  }

  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!siding[i]) continue;
    xs.push(i % w);
    ys.push((i / w) | 0);
  }
  if (xs.length > n * 0.03) {
    xs.sort((a, b) => a - b);
    ys.sort((a, b) => a - b);
    let minX = xs[Math.floor(xs.length * 0.015)];
    let maxX = xs[Math.floor(xs.length * 0.985)];
    const minY = ys[Math.floor(ys.length * 0.01)];
    let maxY = ys[Math.floor(ys.length * 0.97)];
    if (garage) {
      minX = Math.min(minX, garage.x);
      maxX = Math.max(maxX, garage.x + garage.w);
      maxY = Math.min(maxY, garage.y + garage.h + Math.round(h * 0.015));
    }
    drafts.unshift({
      kind: "wall",
      name: "Facade",
      score: xs.length / n,
      points: rectPoints(minX, minY, Math.max(2, maxX - minX), Math.max(2, maxY - minY), w, h),
    });
  } else {
    drafts.unshift({
      kind: "wall",
      name: "Facade",
      score: 0.2,
      points: [
        { x: 0.08, y: 0.12 },
        { x: 0.92, y: 0.12 },
        { x: 0.92, y: 0.9 },
        { x: 0.08, y: 0.9 },
      ],
    });
  }

  const wall = drafts[0];
  const blockers = [door, garage].filter((rect): rect is Rect => Boolean(rect));
  const openWindows = windows.filter((rect) => {
    return !blockers.some((blocker) => {
      const x1 = Math.max(rect.x, blocker.x);
      const y1 = Math.max(rect.y, blocker.y);
      const x2 = Math.min(rect.x + rect.w, blocker.x + blocker.w);
      const y2 = Math.min(rect.y + rect.h, blocker.y + blocker.h);
      const area = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
      return area / Math.max(1, rect.w * rect.h) > 0.45;
    });
  });
  const neat = regularizeWindows(openWindows, h)
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .slice(0, 14);
  neat.forEach((rect, index) => {
    pushUnique(drafts, {
      kind: "window",
      name: `Window ${index + 1}`,
      score: rect.score,
      points: rectPoints(rect.x, rect.y, rect.w, rect.h, w, h),
    });
  });
  if (door) {
    pushUnique(drafts, {
      kind: "door",
      name: "Front door",
      score: door.score,
      points: rectPoints(door.x, door.y, door.w, door.h, w, h),
    });
  }
  drafts.push({ ...wall, kind: "trim", name: "Trim", score: 0.4, points: wall.points.map((point) => ({ ...point })) });
  return drafts;
}

function colorDist(data: Uint8ClampedArray | Uint8Array, i: number, r: number, g: number, b: number): number {
  const dr = data[i * 4] - r;
  const dg = data[i * 4 + 1] - g;
  const db = data[i * 4 + 2] - b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/** Tap-to-segment. Returns a polygon in normalized photo space, or null. */
export function segmentAtPoint(source: Raster, nx: number, ny: number): Point[] | null {
  const detected = detectSurfaces(source);
  const hit = [...detected]
    .reverse()
    .find(
      (surface) =>
        surface.kind !== "wall" &&
        surface.kind !== "trim" &&
        surface.kind !== "roof" &&
        pointInPolygon({ x: nx, y: ny }, surface.points),
    );
  if (hit) return hit.points.map((p) => ({ ...p }));

  const img = downscale(source, 360);
  const w = img.width;
  const h = img.height;
  const x = Math.max(0, Math.min(w - 1, Math.round(nx * (w - 1))));
  const y = Math.max(0, Math.min(h - 1, Math.round(ny * (h - 1))));
  const seed = (y * w + x) * 4;
  const sr = img.data[seed];
  const sg = img.data[seed + 1];
  const sb = img.data[seed + 2];
  const luma = lumaOf(img);
  const edge = sobel(luma, w, h);
  const roi = Math.round(Math.min(w, h) * 0.2);
  const mask = new Uint8Array(w * h);
  const darkTap = luma[y * w + x] < 90;
  for (let yy = Math.max(0, y - roi); yy <= Math.min(h - 1, y + roi); yy++) {
    for (let xx = Math.max(0, x - roi); xx <= Math.min(w - 1, x + roi); xx++) {
      const i = yy * w + xx;
      const near = darkTap ? luma[i] < luma[y * w + x] + 38 : colorDist(img.data, i, sr, sg, sb) < 36;
      if (near && edge[i] < 90) mask[i] = 1;
    }
  }
  const closed = closeMask(mask, w, h, 2);
  const labels = new Int32Array(w * h);
  const stack = [y * w + x];
  if (!closed[y * w + x]) {
    // Grow once more with a looser edge gate so a tap on trim still catches the pane.
    for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++) {
      for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) {
        if (closed[yy * w + xx]) stack[0] = yy * w + xx;
      }
    }
  }
  if (!closed[stack[0]]) return null;
  const region = new Uint8Array(w * h);
  let area = 0;
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  while (stack.length) {
    const p = stack.pop()!;
    if (labels[p] || !closed[p]) continue;
    labels[p] = 1;
    region[p] = 1;
    area++;
    const px = p % w;
    const py = (p / w) | 0;
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
    if (px > 0) stack.push(p - 1);
    if (px + 1 < w) stack.push(p + 1);
    if (py > 0) stack.push(p - w);
    if (py + 1 < h) stack.push(p + w);
  }
  if (area < 12) return null;
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const rectness = area / (bw * bh);
  if (rectness > 0.55 && bw > 4 && bh > 4) {
    return rectPoints(minX, minY, bw, bh, w, h);
  }
  const poly = silhouette(region, w, h, 1.8);
  if (poly.length < 3) return rectPoints(minX, minY, bw, bh, w, h);
  return poly.map((p) => ({ x: p.x / w, y: p.y / h }));
}
