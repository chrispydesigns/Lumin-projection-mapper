/**
 * Grok Imagine from the phone.
 *
 * A browser preflight against https://api.x.ai from the Pages origin returns
 * Access-Control-Allow-Origin: *, so image and video calls can run in the
 * app. Image bytes are requested as b64_json. A finished video is a temporary
 * URL; if that host omits CORS, the still stays fitted and the URL is returned
 * for Import scene.
 *
 * Models: grok-imagine-image-2.0 (edit), grok-imagine-video-1.5 (image-to-video).
 */

export const XAI_IMAGE_MODEL = "grok-imagine-image-2.0";
export const XAI_VIDEO_MODEL = "grok-imagine-video-1.5";

const KEY = "lumen.xai.apiKey";

const ASPECTS: { id: string; value: number }[] = [
  { id: "1:1", value: 1 },
  { id: "16:9", value: 16 / 9 },
  { id: "9:16", value: 9 / 16 },
  { id: "4:3", value: 4 / 3 },
  { id: "3:4", value: 3 / 4 },
  { id: "3:2", value: 3 / 2 },
  { id: "2:3", value: 2 / 3 },
  { id: "2:1", value: 2 },
  { id: "1:2", value: 1 / 2 },
  { id: "21:9", value: 21 / 9 },
  { id: "5:2", value: 5 / 2 },
];

export function closestAspect(width: number, height: number): string {
  const ratio = Math.max(1, width) / Math.max(1, height);
  return ASPECTS.reduce((best, item) =>
    Math.abs(Math.log(item.value / ratio)) < Math.abs(Math.log(best.value / ratio)) ? item : best,
  ).id;
}

export function readXaiKey(): string {
  try {
    return localStorage.getItem(KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function writeXaiKey(value: string): void {
  try {
    const next = value.trim();
    if (next) localStorage.setItem(KEY, next);
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode can block storage. The field still works for this visit.
  }
}

type Json = Record<string, unknown>;

function messageFrom(json: Json, status: number): string {
  const error = json.error;
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  if (typeof json.message === "string" && json.message.trim()) return json.message;
  return `xAI returned ${status}`;
}

async function xai(path: string, apiKey: string, init: { method?: string; body?: unknown; timeoutMs?: number }): Promise<Json> {
  const response = await fetch(`https://api.x.ai/v1${path}`, {
    method: init.method ?? "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(init.timeoutMs ?? 90_000),
  });
  const text = await response.text();
  let json: Json = {};
  if (text) {
    try {
      json = JSON.parse(text) as Json;
    } catch {
      json = { message: text.slice(0, 240) };
    }
  }
  if (!response.ok) throw new Error(messageFrom(json, response.status));
  return json;
}

export function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the house photo"));
    reader.readAsDataURL(blob);
  });
}

function b64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

async function blobFromImagePayload(json: Json): Promise<Blob> {
  const data = Array.isArray(json.data) ? json.data[0] : null;
  const item = data && typeof data === "object" ? (data as Json) : json;
  const b64 = typeof item.b64_json === "string" ? item.b64_json : typeof json.b64_json === "string" ? json.b64_json : "";
  if (b64) return b64ToBlob(b64, "image/jpeg");
  const url = typeof item.url === "string" ? item.url : typeof json.url === "string" ? json.url : "";
  if (!url) throw new Error("Grok Imagine returned no image");
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not download the image (${response.status})`);
    return await response.blob();
  } catch {
    throw new Error("Grok Imagine made an image, but the browser could not read the file URL. Try again, or import the picture.");
  }
}

/** Restyle the rectified house. The prompt is responsible for keeping the openings put. */
export async function editHouseImage(options: { apiKey: string; image: Blob; prompt: string; aspectRatio: string }): Promise<Blob> {
  const uri = await blobToDataUri(options.image);
  const json = await xai("/images/edits", options.apiKey, {
    timeoutMs: 120_000,
    body: {
      model: XAI_IMAGE_MODEL,
      prompt: options.prompt,
      image: { url: uri, type: "image_url" },
      response_format: "b64_json",
      aspect_ratio: options.aspectRatio,
      resolution: "1k",
      quality: "medium",
    },
  });
  return blobFromImagePayload(json);
}

export type ClipResult = { blob: Blob } | { url: string; blocked: true };

/** Five-second image-to-video. The still is the first frame so the mask still fits. */
export async function animateHouseClip(options: {
  apiKey: string;
  image: Blob;
  prompt: string;
  onStatus?: (message: string) => void;
}): Promise<ClipResult> {
  const uri = await blobToDataUri(options.image);
  const started = await xai("/videos/generations", options.apiKey, {
    timeoutMs: 60_000,
    body: {
      model: XAI_VIDEO_MODEL,
      prompt: options.prompt,
      image: { url: uri },
      duration: 5,
      resolution: "480p",
    },
  });
  const requestId = typeof started.request_id === "string" ? started.request_id : "";
  if (!requestId) throw new Error("Grok Imagine did not start a clip");
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    options.onStatus?.("Rendering a 5 second clip…");
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const result = await xai(`/videos/${requestId}`, options.apiKey, { method: "GET", timeoutMs: 30_000 });
    const status = typeof result.status === "string" ? result.status : "";
    if (status === "failed" || status === "expired") {
      throw new Error(messageFrom(result, 200));
    }
    if (status !== "done") continue;
    const video = result.video && typeof result.video === "object" ? (result.video as Json) : result;
    const url = typeof video.url === "string" ? video.url : "";
    if (!url) throw new Error("Grok Imagine finished the clip without a file");
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(String(response.status));
      return { blob: await response.blob() };
    } catch {
      return { url, blocked: true };
    }
  }
  throw new Error("The clip took too long. The still is still fitted.");
}
