"use client";

import { useEffect, useState } from "react";
import { GlView } from "@/components/gl-view";
import { loadProject } from "@/lib/idb";
import { paintSurfaces, samplePlayback } from "@/lib/playback";
import type { ProjectData } from "@/lib/types";

type LivePlayback = { playing: boolean; loop: boolean; startedAt: number; elapsedBase: number };
type Live = { projectId: string; data: ProjectData; playback?: LivePlayback };

export function OutputStage() {
  const [live, setLive] = useState<Live | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [media, setMedia] = useState<{ id: string; url: string; mime: string }[]>([]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const projectId = params.get("project");
    let cancelled = false;
    const urls: string[] = [];
    async function load(id: string) {
      const record = await loadProject(id);
      if (!record || cancelled) return;
      const photo = URL.createObjectURL(record.photo);
      urls.push(photo);
      const sources = record.media.map((asset) => {
        const url = URL.createObjectURL(asset.blob);
        urls.push(url);
        return { id: asset.id, url, mime: asset.mime };
      });
      setPhotoUrl(photo);
      setMedia(sources);
      setLive({ projectId: id, data: record.data });
    }
    let loadedId = "";
    const ensure = (id: string) => {
      if (loadedId === id) return;
      loadedId = id;
      load(id).catch(() => undefined);
    };
    if (projectId) ensure(projectId);
    const channel = new BroadcastChannel("lumen-output");
    channel.onmessage = (event: MessageEvent<Live>) => {
      if (!event.data?.data) return;
      if (projectId && event.data.projectId !== projectId) return;
      setLive(event.data);
      ensure(event.data.projectId);
    };
    let wake: WakeLockSentinel | null = null;
    navigator.wakeLock?.request("screen").then((lock) => {
      wake = lock;
    }).catch(() => undefined);
    const clock = window.setInterval(() => setNow(Date.now()), 200);
    return () => {
      cancelled = true;
      channel.close();
      window.clearInterval(clock);
      urls.forEach((url) => URL.revokeObjectURL(url));
      wake?.release().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  if (!live) {
    return (
      <main className="grid h-dvh place-items-center bg-black px-6 text-center text-zinc-400">
        <p>Waiting for the Lumen controller. Start a show from the phone, or open this page with a project.</p>
      </main>
    );
  }

  const playback = live.playback;
  const elapsed = playback
    ? playback.playing
      ? playback.elapsedBase + Math.max(0, now - playback.startedAt) / 1000
      : playback.elapsedBase
    : 0;
  const sample = samplePlayback(live.data.scenes, elapsed, playback?.loop ?? true);
  return (
    <main className="h-dvh bg-black">
      <GlView
        className="h-dvh"
        photoUrl={photoUrl}
        media={media}
        frame={{
          surfaces: paintSurfaces(live.data, sample),
          backdrop: live.data.backdrop,
          calibration: live.data.calibration,
          referenceOpacity: 0,
          showGrid: false,
          showOutlines: false,
          showMarkers: false,
          audio: 0,
        }}
      />
      <span className="sr-only">Projector output</span>
    </main>
  );
}
