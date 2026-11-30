import type { Raster } from "./raster";

export async function rasterFromBlob(blob: Blob): Promise<Raster> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not read that photo");
    ctx.drawImage(bitmap, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { width: image.width, height: image.height, data: image.data };
  } finally {
    bitmap.close();
  }
}

export function rasterToBlob(raster: Raster, type = "image/jpeg", quality = 0.86): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Could not encode the image"));
  ctx.putImageData(new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height), 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the image"))), type, quality);
  });
}

export function thumbFromBlob(blob: Blob): Promise<Blob> {
  return createImageBitmap(blob).then(
    (bitmap) =>
      new Promise((resolve, reject) => {
        const canvas = document.createElement("canvas");
        const width = 480;
        const height = Math.max(1, Math.round((bitmap.height / bitmap.width) * width));
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          bitmap.close();
          reject(new Error("Could not make a thumbnail"));
          return;
        }
        ctx.drawImage(bitmap, 0, 0, width, height);
        bitmap.close();
        canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("Could not make a thumbnail"))), "image/jpeg", 0.72);
      }),
  );
}
