import { withBase } from "./base-path";
import type { ProjectData } from "./types";

export const livePlayback = {
  playing: false,
  loop: true,
  startedAt: 0,
  elapsedBase: 0,
};

export function publishLive(data: ProjectData) {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel("lumen-output");
  channel.postMessage({
    projectId: data.id,
    data,
    playback: { ...livePlayback },
  });
  channel.close();
}

type PresentationCtor = new (urls: string[]) => { start: () => Promise<unknown> };

export async function openExternal(projectId: string): Promise<"presentation" | "window" | "unavailable"> {
  const url = new URL(`${withBase("/output/")}?project=${encodeURIComponent(projectId)}`, window.location.origin).href;
  const screens = (window as unknown as { getScreenDetails?: () => Promise<{ screens: Array<{ isCurrent?: boolean; availLeft: number; availTop: number; availWidth: number; availHeight: number }> }> }).getScreenDetails;
  if (screens) {
    try {
      const details = await screens();
      const other = details.screens.find((screen) => !screen.isCurrent);
      if (other) {
        window.open(
          url,
          "lumen-output",
          `left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`,
        );
        return "window";
      }
    } catch {
      // permission denied or no extra screen
    }
  }
  const PresentationRequest = (window as unknown as { PresentationRequest?: PresentationCtor }).PresentationRequest;
  if (PresentationRequest) {
    try {
      const request = new PresentationRequest([url]);
      await request.start();
      return "presentation";
    } catch {
      // The user dismissed the picker, or this browser has no receiver.
    }
  }
  const popup = window.open(url, "lumen-output", "popup,width=1280,height=720");
  return popup ? "window" : "unavailable";
}
