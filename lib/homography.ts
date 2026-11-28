import { centroid } from "./geometry";
import type { Calibration, MeshWarp, Point } from "./types";

export function unitQuad(): [Point, Point, Point, Point] {
  return [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
}

export function copyQuad(quad: readonly Point[]): [Point, Point, Point, Point] {
  return [
    { x: quad[0].x, y: quad[0].y },
    { x: quad[1].x, y: quad[1].y },
    { x: quad[2].x, y: quad[2].y },
    { x: quad[3].x, y: quad[3].y },
  ];
}

export function emptyMesh(cols = 3, rows = 3): MeshWarp {
  return {
    cols,
    rows,
    offsets: Array.from({ length: cols * rows }, () => ({ x: 0, y: 0 })),
  };
}

export function defaultCalibration(): Calibration {
  return { src: unitQuad(), dst: unitQuad(), mesh: emptyMesh() };
}

export function cloneCalibration(cal: Calibration): Calibration {
  return {
    src: copyQuad(cal.src),
    dst: copyQuad(cal.dst),
    mesh: {
      cols: cal.mesh.cols,
      rows: cal.mesh.rows,
      offsets: cal.mesh.offsets.map((p) => ({ x: p.x, y: p.y })),
    },
  };
}

function mul3(a: number[], b: number[]): number[] {
  const c = new Array<number>(9).fill(0);
  for (let r = 0; r < 3; r++) {
    for (let col = 0; col < 3; col++) {
      c[r * 3 + col] =
        a[r * 3] * b[col] + a[r * 3 + 1] * b[3 + col] + a[r * 3 + 2] * b[6 + col];
    }
  }
  return c;
}

export function invert3(m: number[]): number[] | null {
  const a = m[0];
  const b = m[1];
  const c = m[2];
  const d = m[3];
  const e = m[4];
  const f = m[5];
  const g = m[6];
  const h = m[7];
  const i = m[8];
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  return [
    A * inv,
    (c * h - b * i) * inv,
    (b * f - c * e) * inv,
    B * inv,
    (a * i - c * g) * inv,
    (c * d - a * f) * inv,
    C * inv,
    (b * g - a * h) * inv,
    (a * e - b * d) * inv,
  ];
}

function solveLinear(A: Float64Array, b: Float64Array, n: number): Float64Array | null {
  const M = A.slice();
  const x = b.slice();
  for (let col = 0; col < n; col++) {
    let pivot = col;
    let max = Math.abs(M[col * n + col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r * n + col]);
      if (v > max) {
        max = v;
        pivot = r;
      }
    }
    if (max < 1e-10) return null;
    if (pivot !== col) {
      for (let c = col; c < n; c++) {
        const tmp = M[col * n + c];
        M[col * n + c] = M[pivot * n + c];
        M[pivot * n + c] = tmp;
      }
      const tb = x[col];
      x[col] = x[pivot];
      x[pivot] = tb;
    }
    const div = M[col * n + col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r * n + col] / div;
      if (factor === 0) continue;
      for (let c = col; c < n; c++) M[r * n + c] -= factor * M[col * n + c];
      x[r] -= factor * x[col];
    }
  }
  const sol = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let sum = x[r];
    for (let c = r + 1; c < n; c++) sum -= M[r * n + c] * sol[c];
    const div = M[r * n + r];
    if (Math.abs(div) < 1e-12) return null;
    sol[r] = sum / div;
  }
  return sol;
}

function normalizePoints(pts: Point[]): { pts: Point[]; T: number[] } {
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;
  let mean = 0;
  for (const p of pts) mean += Math.hypot(p.x - cx, p.y - cy);
  mean /= pts.length;
  const s = mean < 1e-8 ? 1 : Math.SQRT2 / mean;
  return {
    pts: pts.map((p) => ({ x: (p.x - cx) * s, y: (p.y - cy) * s })),
    T: [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1],
  };
}

/** Direct linear transform. Maps src points onto dst points. Returns null if degenerate. */
export function homography(src: Point[], dst: Point[]): number[] | null {
  if (src.length < 4 || src.length !== dst.length) return null;
  const ns = normalizePoints(src);
  const nd = normalizePoints(dst);
  const ata = new Float64Array(64);
  const atb = new Float64Array(8);
  for (let i = 0; i < ns.pts.length; i++) {
    const x = ns.pts[i].x;
    const y = ns.pts[i].y;
    const u = nd.pts[i].x;
    const v = nd.pts[i].y;
    const rows = [
      [x, y, 1, 0, 0, 0, -u * x, -u * y],
      [0, 0, 0, x, y, 1, -v * x, -v * y],
    ];
    const bs = [u, v];
    for (let r = 0; r < 2; r++) {
      const row = rows[r];
      const b = bs[r];
      for (let j = 0; j < 8; j++) {
        atb[j] += row[j] * b;
        for (let k = 0; k < 8; k++) ata[j * 8 + k] += row[j] * row[k];
      }
    }
  }
  const h8 = solveLinear(ata, atb, 8);
  if (!h8) return null;
  const Hn = [h8[0], h8[1], h8[2], h8[3], h8[4], h8[5], h8[6], h8[7], 1];
  const TdInv = invert3(nd.T);
  if (!TdInv) return null;
  const H = mul3(TdInv, mul3(Hn, ns.T));
  if (!H.every((v) => Number.isFinite(v))) return null;
  if (Math.abs(H[8]) > 1e-8) {
    for (let i = 0; i < 9; i++) H[i] /= H[8];
  }
  return H;
}

export function applyH(H: number[], p: Point): Point {
  const x = H[0] * p.x + H[1] * p.y + H[2];
  const y = H[3] * p.x + H[4] * p.y + H[5];
  const w = H[6] * p.x + H[7] * p.y + H[8];
  if (Math.abs(w) < 1e-8) return { x: p.x, y: p.y };
  return { x: x / w, y: y / w };
}

export function sampleMesh(mesh: MeshWarp, x: number, y: number): Point {
  const { cols, rows, offsets } = mesh;
  if (cols < 2 || rows < 2 || offsets.length !== cols * rows) return { x: 0, y: 0 };
  const gx = Math.max(0, Math.min(0.9999, x)) * (cols - 1);
  const gy = Math.max(0, Math.min(0.9999, y)) * (rows - 1);
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = Math.min(cols - 1, x0 + 1);
  const y1 = Math.min(rows - 1, y0 + 1);
  const tx = gx - x0;
  const ty = gy - y0;
  const o00 = offsets[y0 * cols + x0];
  const o10 = offsets[y0 * cols + x1];
  const o01 = offsets[y1 * cols + x0];
  const o11 = offsets[y1 * cols + x1];
  const ax = o00.x + (o10.x - o00.x) * tx;
  const bx = o01.x + (o11.x - o01.x) * tx;
  const ay = o00.y + (o10.y - o00.y) * tx;
  const by = o01.y + (o11.y - o01.y) * tx;
  return { x: ax + (bx - ax) * ty, y: ay + (by - ay) * ty };
}

export function meshActive(mesh: MeshWarp): boolean {
  return mesh.offsets.some((o) => Math.abs(o.x) > 0.0008 || Math.abs(o.y) > 0.0008);
}

let cachedKey = "";
let cachedH: number[] | null = null;

function calibrationH(cal: Calibration): number[] | null {
  const key = JSON.stringify([cal.src, cal.dst]);
  if (key === cachedKey) return cachedH;
  cachedKey = key;
  cachedH = homography(cal.src, cal.dst);
  return cachedH;
}

/** Map a photo-space point (0–1) into projector space (0–1). */
export function mapPoint(p: Point, cal: Calibration): Point {
  const H = calibrationH(cal);
  const q = H ? applyH(H, p) : { x: p.x, y: p.y };
  if (!meshActive(cal.mesh)) return q;
  const off = sampleMesh(cal.mesh, p.x, p.y);
  return { x: q.x + off.x, y: q.y + off.y };
}

export function mapPoints(points: Point[], cal: Calibration): Point[] {
  return points.map((p) => mapPoint(p, cal));
}

export function translateCalibration(cal: Calibration, dx: number, dy: number): Calibration {
  return {
    src: copyQuad(cal.src),
    dst: cal.dst.map((p) => ({ x: p.x + dx, y: p.y + dy })) as Calibration["dst"],
    mesh: {
      cols: cal.mesh.cols,
      rows: cal.mesh.rows,
      offsets: cal.mesh.offsets.map((p) => ({ ...p })),
    },
  };
}

export function scaleCalibration(cal: Calibration, factor: number): Calibration {
  const c = centroid(cal.dst);
  return {
    src: copyQuad(cal.src),
    dst: cal.dst.map((p) => ({
      x: c.x + (p.x - c.x) * factor,
      y: c.y + (p.y - c.y) * factor,
    })) as Calibration["dst"],
    mesh: {
      cols: cal.mesh.cols,
      rows: cal.mesh.rows,
      offsets: cal.mesh.offsets.map((p) => ({ ...p })),
    },
  };
}

export function rotateCalibration(cal: Calibration, radians: number): Calibration {
  const c = centroid(cal.dst);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    src: copyQuad(cal.src),
    dst: cal.dst.map((p) => {
      const x = p.x - c.x;
      const y = p.y - c.y;
      return { x: c.x + x * cos - y * sin, y: c.y + x * sin + y * cos };
    }) as Calibration["dst"],
    mesh: {
      cols: cal.mesh.cols,
      rows: cal.mesh.rows,
      offsets: cal.mesh.offsets.map((p) => ({ ...p })),
    },
  };
}

export function setCorner(cal: Calibration, index: number, point: Point): Calibration {
  const dst = copyQuad(cal.dst);
  const i = Math.max(0, Math.min(3, index));
  dst[i] = { x: point.x, y: point.y };
  return {
    src: copyQuad(cal.src),
    dst,
    mesh: {
      cols: cal.mesh.cols,
      rows: cal.mesh.rows,
      offsets: cal.mesh.offsets.map((p) => ({ ...p })),
    },
  };
}

export function nudgeMeshPoint(cal: Calibration, index: number, dx: number, dy: number): Calibration {
  return {
    src: copyQuad(cal.src),
    dst: copyQuad(cal.dst),
    mesh: {
      cols: cal.mesh.cols,
      rows: cal.mesh.rows,
      offsets: cal.mesh.offsets.map((p, i) => (i === index ? { x: p.x + dx, y: p.y + dy } : { ...p })),
    },
  };
}

export function resetMesh(cal: Calibration): Calibration {
  return { src: copyQuad(cal.src), dst: copyQuad(cal.dst), mesh: emptyMesh(cal.mesh.cols, cal.mesh.rows) };
}

export function calibrationIsDefault(cal: Calibration): boolean {
  const moved = cal.dst.some((p, i) => Math.hypot(p.x - cal.src[i].x, p.y - cal.src[i].y) > 0.004);
  return !moved && !meshActive(cal.mesh);
}

/**
 * Rebuild dst so the four photo corners land where `H` (photo → projector) sends them.
 * Surface polygons are not part of this — they stay in photo space.
 */
export function calibrationFromHomography(H: number[], mesh: MeshWarp = emptyMesh()): Calibration | null {
  const src = unitQuad();
  const dst = src.map((p) => applyH(H, p));
  if (dst.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
  if (dst.some((p) => Math.abs(p.x) > 2.5 || Math.abs(p.y) > 2.5)) return null;
  return { src, dst: copyQuad(dst), mesh };
}
