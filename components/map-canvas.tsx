"use client";

import { useEffect, useRef, useState } from "react";
import { distToSegment, pointInPolygon, translatePoints } from "@/lib/geometry";
import { defaultContent, KIND_META } from "@/lib/content";
import type { Point, Surface } from "@/lib/types";
import { uid } from "@/lib/utils";

type Tool = "select" | "tap" | "box" | "draw";
type View = { zoom: number; panX: number; panY: number };

export function MapCanvas({
  photoUrl,
  surfaces,
  selectedId,
  tool,
  draft,
  onSelect,
  onSurfaces,
  onGestureStart,
  onTap,
  onDraft,
  onCloseDraft,
}: {
  photoUrl: string;
  surfaces: Surface[];
  selectedId: string | null;
  tool: Tool;
  draft: Point[];
  onSelect: (id: string | null) => void;
  onSurfaces: (surfaces: Surface[]) => void;
  onGestureStart: () => void;
  onTap: (point: Point) => void;
  onDraft: (points: Point[]) => void;
  onCloseDraft: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const viewRef = useRef<View>({ zoom: 1, panX: 0, panY: 0 });
  const fitted = useRef(false);
  const [tick, setTick] = useState(0);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number; panX: number; panY: number } | null>(null);
  const drag = useRef<
    | { kind: "vertex"; id: string; index: number }
    | { kind: "move"; id: string; last: Point }
    | { kind: "box"; start: Point; current: Point }
    | { kind: "pan"; lastX: number; lastY: number }
    | null
  >(null);
  const started = useRef(false);

  useEffect(() => {
    const image = new Image();
    image.onload = () => {
      imageRef.current = image;
      viewRef.current = { zoom: 1, panX: 0, panY: 0 };
      fitted.current = false;
      setTick((value) => value + 1);
    };
    image.src = photoUrl;
  }, [photoUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const image = imageRef.current;
    if (!canvas || !image) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const fit = Math.min((rect.width - 16) / image.width, (rect.height - 16) / image.height);
    const view = viewRef.current;
    if (!fitted.current) {
      view.panX = (rect.width - image.width * fit) / 2;
      view.panY = (rect.height - image.height * fit) / 2;
      fitted.current = true;
    }
    const scale = fit * view.zoom;
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.fillStyle = "#05060a";
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.save();
    ctx.translate(view.panX, view.panY);
    ctx.scale(scale, scale);
    ctx.drawImage(image, 0, 0);
    for (const surface of surfaces) {
      const meta = KIND_META[surface.kind];
      ctx.beginPath();
      surface.points.forEach((point, index) => {
        const x = point.x * image.width;
        const y = point.y * image.height;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = hexAlpha(meta.color, surface.id === selectedId ? 0.38 : 0.22);
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = (surface.id === selectedId ? 3 : 1.5) / scale;
      ctx.fill();
      ctx.stroke();
    }
    if (draft.length) {
      ctx.beginPath();
      draft.forEach((point, index) => {
        const x = point.x * image.width;
        const y = point.y * image.height;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = "#5ce1c5";
      ctx.lineWidth = 2 / scale;
      ctx.stroke();
    }
    if (drag.current?.kind === "box") {
      const a = drag.current.start;
      const b = drag.current.current;
      ctx.strokeStyle = "#5ce1c5";
      ctx.lineWidth = 2 / scale;
      ctx.strokeRect(
        Math.min(a.x, b.x) * image.width,
        Math.min(a.y, b.y) * image.height,
        Math.abs(b.x - a.x) * image.width,
        Math.abs(b.y - a.y) * image.height,
      );
    }
    ctx.restore();

    const selected = surfaces.find((surface) => surface.id === selectedId);
    if (selected) {
      selected.points.forEach((point, index) => {
        const screen = toScreen(point, image, fit, view);
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, index === 0 ? 13 : 11, 0, Math.PI * 2);
        ctx.fillStyle = "#ffb020";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#1a1206";
        ctx.stroke();
      });
      for (let i = 0; i < selected.points.length; i++) {
        const a = selected.points[i];
        const b = selected.points[(i + 1) % selected.points.length];
        const mid = toScreen({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, image, fit, view);
        ctx.beginPath();
        ctx.arc(mid.x, mid.y, 7, 0, Math.PI * 2);
        ctx.fillStyle = "#5ce1c5";
        ctx.fill();
      }
    }
  }, [tick, surfaces, selectedId, draft, photoUrl]);

  function layout() {
    const canvas = canvasRef.current;
    const image = imageRef.current;
    if (!canvas || !image) return null;
    const rect = canvas.getBoundingClientRect();
    const fit = Math.min((rect.width - 16) / image.width, (rect.height - 16) / image.height);
    return { canvas, image, rect, fit, view: viewRef.current };
  }

  function normFromClient(clientX: number, clientY: number): Point | null {
    const box = layout();
    if (!box) return null;
    const scale = box.fit * box.view.zoom;
    const x = (clientX - box.rect.left - box.view.panX) / scale / box.image.width;
    const y = (clientY - box.rect.top - box.view.panY) / scale / box.image.height;
    return { x, y };
  }

  function hit(point: Point): { id: string; index: number } | { id: string; edge: number } | { id: string } | null {
    const box = layout();
    if (!box) return null;
    const selected = surfaces.find((surface) => surface.id === selectedId);
    if (selected) {
      for (let i = 0; i < selected.points.length; i++) {
        const screen = toScreen(selected.points[i], box.image, box.fit, box.view);
        const target = toScreen(point, box.image, box.fit, box.view);
        if (Math.hypot(screen.x - target.x, screen.y - target.y) < 28) return { id: selected.id, index: i };
      }
      for (let i = 0; i < selected.points.length; i++) {
        const a = toScreen(selected.points[i], box.image, box.fit, box.view);
        const b = toScreen(selected.points[(i + 1) % selected.points.length], box.image, box.fit, box.view);
        const target = toScreen(point, box.image, box.fit, box.view);
        if (distToSegment(target, a, b) < 18) return { id: selected.id, edge: i };
      }
    }
    for (let i = surfaces.length - 1; i >= 0; i--) {
      if (pointInPolygon(point, surfaces[i].points)) return { id: surfaces[i].id };
    }
    return null;
  }

  return (
    <canvas
      ref={canvasRef}
      data-testid="map-canvas"
      className="h-full w-full touch-none"
      onPointerDown={(event) => {
        const point = normFromClient(event.clientX, event.clientY);
        if (!point) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.current.size === 2) {
          const [a, b] = [...pointers.current.values()];
          pinch.current = {
            dist: Math.hypot(a.x - b.x, a.y - b.y),
            zoom: viewRef.current.zoom,
            panX: viewRef.current.panX,
            panY: viewRef.current.panY,
          };
          drag.current = null;
          return;
        }
        started.current = false;
        if (tool === "box") {
          drag.current = { kind: "box", start: point, current: point };
          return;
        }
        if (tool === "draw") {
          onDraft([...draft, point]);
          return;
        }
        if (tool === "tap") {
          onTap(point);
          return;
        }
        const target = hit(point);
        if (target && "index" in target) {
          if (!started.current) {
            onGestureStart();
            started.current = true;
          }
          drag.current = { kind: "vertex", id: target.id, index: target.index };
          onSelect(target.id);
        } else if (target && "edge" in target) {
          if (!started.current) {
            onGestureStart();
            started.current = true;
          }
          const surface = surfaces.find((item) => item.id === target.id);
          if (!surface) return;
          const next = surface.points.slice();
          const a = next[target.edge];
          const b = next[(target.edge + 1) % next.length];
          next.splice(target.edge + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
          onSurfaces(surfaces.map((item) => (item.id === surface.id ? { ...item, points: next } : item)));
          drag.current = { kind: "vertex", id: surface.id, index: target.edge + 1 };
        } else if (target) {
          onSelect(target.id);
          if (!started.current) {
            onGestureStart();
            started.current = true;
          }
          drag.current = { kind: "move", id: target.id, last: point };
        } else {
          onSelect(null);
          drag.current = { kind: "pan", lastX: event.clientX, lastY: event.clientY };
        }
      }}
      onPointerMove={(event) => {
        const prev = pointers.current.get(event.pointerId);
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.current.size >= 2 && pinch.current) {
          const [a, b] = [...pointers.current.values()];
          const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
          const zoom = Math.max(1, Math.min(6, pinch.current.zoom * (dist / pinch.current.dist)));
          viewRef.current.zoom = zoom;
          setTick((value) => value + 1);
          return;
        }
        const point = normFromClient(event.clientX, event.clientY);
        const current = drag.current;
        if (!point || !current) return;
        if (current.kind === "pan" && prev) {
          viewRef.current.panX += event.clientX - current.lastX;
          viewRef.current.panY += event.clientY - current.lastY;
          current.lastX = event.clientX;
          current.lastY = event.clientY;
          setTick((value) => value + 1);
          return;
        }
        if (current.kind === "box") {
          current.current = point;
          setTick((value) => value + 1);
          return;
        }
        if (current.kind === "vertex") {
          onSurfaces(
            surfaces.map((surface) =>
              surface.id === current.id
                ? {
                    ...surface,
                    points: surface.points.map((vertex, index) => (index === current.index ? clamp01(point) : vertex)),
                  }
                : surface,
            ),
          );
        } else if (current.kind === "move") {
          const dx = point.x - current.last.x;
          const dy = point.y - current.last.y;
          current.last = point;
          onSurfaces(
            surfaces.map((surface) =>
              surface.id === current.id ? { ...surface, points: translatePoints(surface.points, dx, dy).map(clamp01) } : surface,
            ),
          );
        }
      }}
      onPointerUp={(event) => {
        pointers.current.delete(event.pointerId);
        if (pointers.current.size < 2) pinch.current = null;
        const current = drag.current;
        if (current?.kind === "box") {
          const a = current.start;
          const b = current.current;
          if (Math.abs(a.x - b.x) > 0.02 && Math.abs(a.y - b.y) > 0.02) {
            onGestureStart();
            const x = Math.min(a.x, b.x);
            const y = Math.min(a.y, b.y);
            const w = Math.abs(b.x - a.x);
            const h = Math.abs(b.y - a.y);
            const surface: Surface = {
              id: uid("srf"),
              name: `Shape ${surfaces.length + 1}`,
              kind: "custom",
              points: [
                { x, y },
                { x: x + w, y },
                { x: x + w, y: y + h },
                { x, y: y + h },
              ].map(clamp01),
              content: defaultContent("custom"),
            };
            onSurfaces([...surfaces, surface]);
            onSelect(surface.id);
          }
        }
        drag.current = null;
        setTick((value) => value + 1);
      }}
      onDoubleClick={() => {
        if (tool === "draw" && draft.length >= 3) onCloseDraft();
      }}
    />
  );
}

function toScreen(point: Point, image: HTMLImageElement, fit: number, view: View) {
  const scale = fit * view.zoom;
  return { x: view.panX + point.x * image.width * scale, y: view.panY + point.y * image.height * scale };
}

function clamp01(point: Point): Point {
  return { x: Math.max(-0.05, Math.min(1.05, point.x)), y: Math.max(-0.05, Math.min(1.05, point.y)) };
}

function hexAlpha(hex: string, alpha: number) {
  const h = hex.replace("#", "");
  const n = Number.parseInt(h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
