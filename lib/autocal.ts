import { applyH, calibrationFromHomography, homography } from "./homography";
import { components } from "./mask";
import { downscale, lumaOf, sobel, type Raster } from "./raster";
import type { Calibration, Point } from "./types";

export const MARKER_LAYOUT = [
  { color: "red", x: 0.16, y: 0.18 },
  { color: "green", x: 0.84, y: 0.18 },
  { color: "blue", x: 0.16, y: 0.82 },
  { color: "yellow", x: 0.84, y: 0.82 },
] as const;

export type MarkerColor = (typeof MARKER_LAYOUT)[number]["color"];

export type MarkerHit = { color: MarkerColor; x: number; y: number; area: number };

type Keypoint = { x: number; y: number; d: Float32Array };

function patch(luma: Float32Array, w: number, h: number, x: number, y: number): Float32Array | null {
  if (x < 3 || y < 3 || x >= w - 3 || y >= h - 3) return null;
  const d = new Float32Array(49);
  let k = 0;
  let mean = 0;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const v = luma[(y + dy) * w + (x + dx)];
      d[k++] = v;
      mean += v;
    }
  }
  mean /= 49;
  let energy = 0;
  for (let i = 0; i < 49; i++) {
    d[i] -= mean;
    energy += d[i] * d[i];
  }
  energy = Math.sqrt(energy) || 1;
  for (let i = 0; i < 49; i++) d[i] /= energy;
  return d;
}

function keypoints(raster: Raster, limit: number): Keypoint[] {
  const img = downscale(raster, 160);
  const luma = lumaOf(img);
  const mag = sobel(luma, img.width, img.height);
  const cols = 8;
  const rows = 6;
  const cellW = img.width / cols;
  const cellH = img.height / rows;
  const found: Keypoint[] = [];
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let best = -1;
      let bestV = 12;
      const x0 = Math.floor(cx * cellW);
      const y0 = Math.floor(cy * cellH);
      const x1 = Math.floor((cx + 1) * cellW);
      const y1 = Math.floor((cy + 1) * cellH);
      for (let y = y0 + 3; y < y1 - 3; y++) {
        for (let x = x0 + 3; x < x1 - 3; x++) {
          const v = mag[y * img.width + x];
          if (v > bestV) {
            bestV = v;
            best = y * img.width + x;
          }
        }
      }
      if (best < 0) continue;
      const x = best % img.width;
      const y = (best / img.width) | 0;
      const d = patch(luma, img.width, img.height, x, y);
      if (!d) continue;
      found.push({ x: x / img.width, y: y / img.height, d });
    }
  }
  return found.slice(0, limit);
}

function ssd(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return s;
}

/** Homography mapping shot-normalized coordinates into the reference photo. */
export function alignShotToReference(reference: Raster, shot: Raster): { H: number[]; inliers: number } | null {
  const a = keypoints(reference, 48);
  const b = keypoints(shot, 48);
  if (a.length < 8 || b.length < 8) return null;
  const pairs: Array<{ a: Point; b: Point }> = [];
  for (let i = 0; i < a.length; i++) {
    let best = Infinity;
    let second = Infinity;
    let bi = -1;
    for (let j = 0; j < b.length; j++) {
      const d = ssd(a[i].d, b[j].d);
      if (d < best) {
        second = best;
        best = d;
        bi = j;
      } else if (d < second) second = d;
    }
    if (bi < 0 || best > second * 0.72) continue;
    let mutual = 0;
    let back = Infinity;
    for (let k = 0; k < a.length; k++) {
      const d = ssd(b[bi].d, a[k].d);
      if (d < back) {
        back = d;
        mutual = k;
      }
    }
    if (mutual !== i) continue;
    pairs.push({ a: { x: b[bi].x, y: b[bi].y }, b: { x: a[i].x, y: a[i].y } });
  }
  if (pairs.length < 6) return null;

  let bestH: number[] | null = null;
  let bestInliers: number[] = [];
  for (let t = 0; t < 200; t++) {
    const pick = new Set<number>();
    while (pick.size < 4) pick.add(Math.floor(Math.random() * pairs.length));
    const sample = [...pick].map((index) => pairs[index]);
    const H = homography(
      sample.map((pair) => pair.a),
      sample.map((pair) => pair.b),
    );
    if (!H) continue;
    const inliers: number[] = [];
    for (let i = 0; i < pairs.length; i++) {
      const p = applyH(H, pairs[i].a);
      if (Math.hypot(p.x - pairs[i].b.x, p.y - pairs[i].b.y) < 0.035) inliers.push(i);
    }
    if (inliers.length > bestInliers.length) {
      bestInliers = inliers;
      bestH = H;
    }
  }
  if (!bestH || bestInliers.length < 6) return null;
  const refined = homography(
    bestInliers.map((index) => pairs[index].a),
    bestInliers.map((index) => pairs[index].b),
  );
  return { H: refined ?? bestH, inliers: bestInliers.length };
}

function classify(r: number, g: number, b: number): MarkerColor | null {
  if (r > 150 && g > 140 && b < 120 && r + g > b * 2.6) return "yellow";
  if (r > 140 && r > g * 1.55 && r > b * 1.45) return "red";
  if (g > 110 && g > r * 1.25 && g > b * 1.05 && g + 10 > r) return "green";
  if (b > 120 && b > r * 1.3 && b > g * 1.15) return "blue";
  return null;
}

export function detectMarkers(source: Raster): MarkerHit[] {
  const img = downscale(source, 240);
  const w = img.width;
  const h = img.height;
  const masks: Record<MarkerColor, Uint8Array> = {
    red: new Uint8Array(w * h),
    green: new Uint8Array(w * h),
    blue: new Uint8Array(w * h),
    yellow: new Uint8Array(w * h),
  };
  for (let i = 0; i < w * h; i++) {
    const color = classify(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
    if (color) masks[color][i] = 1;
  }
  const hits: MarkerHit[] = [];
  (Object.keys(masks) as MarkerColor[]).forEach((color) => {
    const comps = components(masks[color], w, h, 8).sort((a, b) => b.area - a.area);
    const best = comps[0];
    if (!best) return;
    hits.push({ color, x: best.cx / w, y: best.cy / h, area: best.area });
  });
  return hits;
}

export type AutoCalResult = {
  calibration: Calibration;
  inliers: number;
  matchedFrame: boolean;
};

/**
 * Photograph the projected color markers and recover a homography into the
 * original house photo. Falls back to "same framing" when feature match is weak.
 */
export function calibrateFromMarkerPhoto(
  reference: Raster,
  shot: Raster,
  base: Calibration,
): AutoCalResult | null {
  const hits = detectMarkers(shot);
  if (hits.length < 4) return null;
  const alignment = alignShotToReference(reference, shot);
  const matchedFrame = Boolean(alignment && alignment.inliers >= 8);
  const HshotToRef = alignment?.H;
  const src: Point[] = [];
  const dst: Point[] = [];
  for (const marker of MARKER_LAYOUT) {
    const hit = hits.find((item) => item.color === marker.color);
    if (!hit) return null;
    const photoPoint = HshotToRef && matchedFrame ? applyH(HshotToRef, hit) : { x: hit.x, y: hit.y };
    if (!Number.isFinite(photoPoint.x) || !Number.isFinite(photoPoint.y)) return null;
    src.push(photoPoint);
    dst.push({ x: marker.x, y: marker.y });
  }
  const H = homography(src, dst);
  if (!H) return null;
  const calibration = calibrationFromHomography(H, base.mesh);
  if (!calibration) return null;
  return { calibration, inliers: alignment?.inliers ?? 0, matchedFrame };
}
