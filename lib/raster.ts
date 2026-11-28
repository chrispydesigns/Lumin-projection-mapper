export type Raster = {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
};

export function lumaOf(src: Raster): Float32Array {
  const n = src.width * src.height;
  const out = new Float32Array(n);
  const data = src.data;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out[i] = 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
  }
  return out;
}

/** Box-filter downscale. Returns the same raster when it is already small enough. */
export function downscale(src: Raster, maxWidth: number): Raster {
  if (src.width <= maxWidth) return src;
  const w = Math.max(1, Math.round(maxWidth));
  const h = Math.max(1, Math.round((src.height * w) / src.width));
  const data = new Uint8ClampedArray(w * h * 4);
  const xScale = src.width / w;
  const yScale = src.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * yScale);
    const y1 = Math.min(src.height, Math.max(y0 + 1, Math.floor((y + 1) * yScale)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * xScale);
      const x1 = Math.min(src.width, Math.max(x0 + 1, Math.floor((x + 1) * xScale)));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * src.width + xx) * 4;
          r += src.data[i];
          g += src.data[i + 1];
          b += src.data[i + 2];
          a += src.data[i + 3];
          count++;
        }
      }
      const o = (y * w + x) * 4;
      const c = count || 1;
      data[o] = r / c;
      data[o + 1] = g / c;
      data[o + 2] = b / c;
      data[o + 3] = a / c;
    }
  }
  return { width: w, height: h, data };
}

export function sobel(luma: Float32Array, w: number, h: number): Float32Array {
  const mag = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx =
        -luma[i - w - 1] + luma[i - w + 1] +
        -2 * luma[i - 1] + 2 * luma[i + 1] +
        -luma[i + w - 1] + luma[i + w + 1];
      const gy =
        -luma[i - w - 1] - 2 * luma[i - w] - luma[i - w + 1] +
        luma[i + w - 1] + 2 * luma[i + w] + luma[i + w + 1];
      mag[i] = Math.hypot(gx, gy);
    }
  }
  return mag;
}
