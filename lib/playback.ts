import type { Content, ProjectData, Scene, Surface } from "./types";
import { clamp } from "./utils";

export type PlaybackSample = {
  index: number;
  nextIndex: number;
  mix: number;
  done: boolean;
};

export function samplePlayback(scenes: Scene[], elapsed: number, loop: boolean): PlaybackSample {
  if (scenes.length === 0) return { index: 0, nextIndex: 0, mix: 0, done: true };
  const durations = scenes.map((scene) => Math.max(1, scene.duration));
  const total = durations.reduce((sum, value) => sum + value, 0);
  let t = elapsed;
  let done = false;
  if (loop) {
    t = ((t % total) + total) % total;
  } else if (t >= total) {
    t = Math.max(0, total - 0.001);
    done = true;
  }
  let acc = 0;
  let index = scenes.length - 1;
  for (let i = 0; i < scenes.length; i++) {
    if (t < acc + durations[i]) {
      index = i;
      break;
    }
    acc += durations[i];
  }
  const local = t - acc;
  const transition = Math.min(Math.max(0, scenes[index].transition), durations[index] * 0.45);
  const nextIndex = (index + 1) % scenes.length;
  let mix = 0;
  const canMix = transition > 0 && (!done || loop) && (loop || index < scenes.length - 1);
  if (canMix && local > durations[index] - transition) {
    mix = (local - (durations[index] - transition)) / transition;
  }
  return { index, nextIndex, mix: clamp(mix, 0, 1), done };
}

export function resolveContent(surface: Surface, scene: Scene | undefined): Content {
  if (scene?.customized && scene.overrides[surface.id]) return scene.overrides[surface.id];
  return surface.content;
}

export type PaintedSurface = {
  id: string;
  kind: Surface["kind"];
  points: Surface["points"];
  content: Content;
};

export function paintSurfaces(data: ProjectData, sample: PlaybackSample): PaintedSurface[] {
  const sceneA = data.scenes[sample.index];
  const sceneB = data.scenes[sample.nextIndex];
  const painted: PaintedSurface[] = [];
  for (const surface of data.surfaces) {
    if (surface.hidden || surface.points.length < 3) continue;
    const a = resolveContent(surface, sceneA);
    const b = resolveContent(surface, sceneB);
    if (sample.mix < 0.999) {
      painted.push({
        id: `${surface.id}:a`,
        kind: surface.kind,
        points: surface.points,
        content: { ...a, opacity: a.opacity * (1 - sample.mix) },
      });
    }
    if (sample.mix > 0.001) {
      painted.push({
        id: `${surface.id}:b`,
        kind: surface.kind,
        points: surface.points,
        content: { ...b, opacity: b.opacity * sample.mix },
      });
    }
  }
  return painted;
}

const ORDER: Record<Surface["kind"], number> = {
  wall: 0,
  roof: 1,
  garage: 2,
  door: 3,
  custom: 4,
  window: 5,
  trim: 6,
};

export function sortForDraw<T extends { kind: Surface["kind"] }>(items: T[]): T[] {
  return [...items].sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
}
