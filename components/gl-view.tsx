"use client";

import { useEffect, useRef } from "react";
import { ProjectorRenderer, type RenderFrame } from "@/lib/renderer";
import { cn } from "@/lib/utils";

type MediaSource = { id: string; url: string; mime: string };

export function GlView({
  frame,
  photoUrl,
  media,
  className,
}: {
  frame: Omit<RenderFrame, "photo" | "media" | "audio"> & { audio?: number };
  photoUrl: string | null;
  media: MediaSource[];
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<ProjectorRenderer | null>(null);
  const frameRef = useRef(frame);
  const photoRef = useRef<HTMLImageElement | null>(null);
  const mediaRef = useRef<Map<string, TexImageSource>>(new Map());
  const audioRef = useRef(frame.audio ?? 0);
  useEffect(() => {
    frameRef.current = frame;
    audioRef.current = frame.audio ?? 0;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: ProjectorRenderer;
    try {
      renderer = new ProjectorRenderer(canvas);
    } catch (error) {
      canvas.dataset.error = error instanceof Error ? error.message : "WebGL failed";
      return;
    }
    rendererRef.current = renderer;
    let stop = false;
    const draw = () => {
      if (stop) return;
      const rect = canvas.getBoundingClientRect();
      renderer.resize(rect.width, rect.height);
      const current = frameRef.current;
      renderer.render({
        ...current,
        audio: audioRef.current,
        photo: photoRef.current,
        media: mediaRef.current,
      });
      requestAnimationFrame(draw);
    };
    const id = requestAnimationFrame(draw);
    return () => {
      stop = true;
      cancelAnimationFrame(id);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!photoUrl) {
      photoRef.current = null;
      return;
    }
    const image = new Image();
    image.onload = () => {
      photoRef.current = image;
    };
    image.src = photoUrl;
    return () => {
      if (photoRef.current === image) photoRef.current = null;
    };
  }, [photoUrl]);

  useEffect(() => {
    const map = mediaRef.current;
    const keep = new Set(media.map((item) => item.id));
    for (const id of [...map.keys()]) {
      if (!keep.has(id)) {
        const source = map.get(id);
        if (source instanceof HTMLVideoElement) {
          source.pause();
          source.src = "";
        }
        map.delete(id);
      }
    }
    for (const item of media) {
      if (map.has(item.id)) continue;
      if (item.mime.startsWith("video")) {
        const video = document.createElement("video");
        video.src = item.url;
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.play().catch(() => undefined);
        map.set(item.id, video);
      } else {
        const image = new Image();
        image.src = item.url;
        map.set(item.id, image);
      }
    }
  }, [media]);

  return <canvas ref={canvasRef} className={cn("block h-full w-full bg-black", className)} />;
}
