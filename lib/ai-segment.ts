import type { SurfaceDraft } from "./segment";
import type { SurfaceKind } from "./types";

type RawMask = { data: Uint8Array | Uint8ClampedArray; width: number; height: number };
type SegItem = { label?: string; mask?: RawMask };

const KINDS: Record<string, SurfaceKind | "skip"> = {
  windowpane: "window",
  window: "window",
  door: "door",
  "screen door": "door",
  house: "wall",
  building: "wall",
  wall: "wall",
  skyscraper: "wall",
  roof: "roof",
  awning: "roof",
};

let segmenterPromise: Promise<(input: string) => Promise<SegItem[]>> | null = null;

async function loadSegmenter(onStatus: (message: string) => void) {
  if (!segmenterPromise) {
    onStatus("Downloading the segmentation model. It stays on this phone after the first time.");
    segmenterPromise = (async () => {
      const importer = new Function("url", "return import(url)") as (url: string) => Promise<{
        pipeline: (task: string, model: string, options?: { dtype?: string; device?: string }) => Promise<(input: string) => Promise<SegItem[]>>;
        env: { allowLocalModels: boolean; useBrowserCache: boolean };
      }>;
      const mod = await importer("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1");
      mod.env.allowLocalModels = false;
      mod.env.useBrowserCache = true;
      return mod.pipeline("image-segmentation", "Xenova/segformer-b0-finetuned-ade-512-512", {
        dtype: "q8",
        device: "wasm",
      });
    })().catch((error) => {
      segmenterPromise = null;
      throw error;
    });
  }
  return segmenterPromise;
}

function draftsFromMask(mask: RawMask, kind: SurfaceKind, name: string): SurfaceDraft | null {
  const { width, height, data } = mask;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let area = 0;
  const bytes = data.length > width * height ? 4 : 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = bytes === 1 ? data[y * width + x] : data[(y * width + x) * 4];
      if (value < 128) continue;
      area++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (area < width * height * 0.002 || maxX <= minX || maxY <= minY) return null;
  const rectness = area / ((maxX - minX + 1) * (maxY - minY + 1));
  if (kind !== "wall" && kind !== "roof" && rectness < 0.25) return null;
  return {
    kind,
    name,
    score: area,
    points: [
      { x: minX / width, y: minY / height },
      { x: (maxX + 1) / width, y: minY / height },
      { x: (maxX + 1) / width, y: (maxY + 1) / height },
      { x: minX / width, y: (maxY + 1) / height },
    ],
  };
}

/** Semantic segmentation. Downloads once, then runs offline from the browser cache. */
export async function segmentWithModel(blob: Blob, onStatus: (message: string) => void): Promise<SurfaceDraft[]> {
  const segmenter = await loadSegmenter(onStatus);
  onStatus("Reading walls, windows, and the door…");
  const url = URL.createObjectURL(blob);
  try {
    const output = await segmenter(url);
    const drafts: SurfaceDraft[] = [];
    const counts: Partial<Record<SurfaceKind, number>> = {};
    for (const item of output) {
      const label = (item.label || "").toLowerCase();
      const kind = KINDS[label];
      if (!kind || kind === "skip" || !item.mask) continue;
      counts[kind] = (counts[kind] ?? 0) + 1;
      const name =
        kind === "window"
          ? `Window ${counts[kind]}`
          : kind === "door"
            ? "Front door"
            : kind === "roof"
              ? "Roof"
              : kind === "wall"
                ? "Facade"
                : label;
      const draft = draftsFromMask(item.mask, kind, name);
      if (draft) drafts.push(draft);
    }
    if (drafts.length === 0) throw new Error("The model didn't find a facade in that photo");
    return drafts;
  } finally {
    URL.revokeObjectURL(url);
  }
}
