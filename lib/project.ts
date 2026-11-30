import { cloneContent, defaultContent, makeContent } from "./content";
import { clonePlate } from "./scenes";
import { cloneCalibration, defaultCalibration } from "./homography";
import type { SurfaceDraft } from "./segment";
import type { Calibration, Content, ProjectData, Scene, Surface, SurfaceKind } from "./types";
import { uid } from "./utils";

export function emptyScene(name: string, duration = 16): Scene {
  return {
    id: uid("scn"),
    name,
    duration,
    transition: 1.4,
    overrides: {},
    customized: false,
  };
}

function snapshot(surfaces: Surface[], mutate: (kind: SurfaceKind, content: Content) => Content): Record<string, Content> {
  const overrides: Record<string, Content> = {};
  for (const surface of surfaces) {
    overrides[surface.id] = mutate(surface.kind, cloneContent(surface.content));
  }
  return overrides;
}

export function createProject(name: string, drafts: SurfaceDraft[]): ProjectData {
  const surfaces: Surface[] = drafts.map((draft) => ({
    id: uid("srf"),
    name: draft.name,
    kind: draft.kind,
    points: draft.points.map((point) => ({ ...point })),
    content: defaultContent(draft.kind),
  }));
  const opening = emptyScene("Opening", 18);
  const holiday: Scene = {
    id: uid("scn"),
    name: "Holiday",
    duration: 16,
    transition: 1.6,
    customized: true,
    overrides: snapshot(surfaces, (kind, content) => {
      if (kind === "window") {
        return makeContent({ kind: "effect", effect: "lights", color: "#ffe7b0", color2: "#241808", speed: 0.7, opacity: 1, blend: "add" });
      }
      if (kind === "roof" || kind === "trim") {
        return makeContent({ kind: "effect", effect: "roofline", color: "#fff4d2", color2: "#d6a423", speed: 0.85, opacity: 1, blend: "add" });
      }
      if (kind === "door") {
        return makeContent({ kind: "effect", effect: "chase", color: "#ffb020", color2: "#7a1c1c", speed: 0.8, opacity: 1, blend: "add" });
      }
      if (kind === "wall") {
        return makeContent({ kind: "effect", effect: "brick", color: "#1c3a28", color2: "#07140e", speed: 0.4, opacity: 0.85 });
      }
      if (kind === "garage") {
        return makeContent({ kind: "effect", effect: "panels", color: "#d5e4d8", color2: "#14261c", speed: 0.55, opacity: 0.9 });
      }
      return content;
    }),
  };
  const storm: Scene = {
    id: uid("scn"),
    name: "Storm glass",
    duration: 14,
    transition: 1.2,
    customized: true,
    overrides: snapshot(surfaces, (kind, content) => {
      if (kind === "window") {
        return makeContent({ kind: "effect", effect: "lights", color: "#c5e4ff", color2: "#071018", speed: 1.5, opacity: 1, blend: "add" });
      }
      if (kind === "wall") {
        return makeContent({ kind: "effect", effect: "crack", color: "#d5e6f2", color2: "#071018", speed: 0.6, opacity: 0.9 });
      }
      if (kind === "roof") {
        return makeContent({ kind: "effect", effect: "blueprint", color: "#7fd0ff", color2: "#071018", speed: 0.7, opacity: 0.85, blend: "add" });
      }
      if (kind === "door") {
        return makeContent({ kind: "effect", effect: "extrude", color: "#d7e7ff", color2: "#10141c", speed: 0.5, opacity: 1 });
      }
      if (kind === "trim") {
        return makeContent({ kind: "effect", effect: "chase", color: "#9fd0ff", color2: "#071018", speed: 1, opacity: 1, blend: "add" });
      }
      return content;
    }),
  };
  return {
    version: 1,
    id: uid("prj"),
    name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    surfaces,
    backdrop: makeContent({
      kind: "effect",
      effect: "gradient",
      color: "#10182a",
      color2: "#000000",
      speed: 0.25,
      opacity: 1,
    }),
    calibration: defaultCalibration(),
    presets: [],
    scenes: [opening, holiday, storm],
    activeSceneId: opening.id,
  };
}

export function duplicateScene(scene: Scene, name: string): Scene {
  return {
    ...scene,
    id: uid("scn"),
    name,
    overrides: Object.fromEntries(Object.entries(scene.overrides).map(([id, content]) => [id, cloneContent(content)])),
    plate: scene.plate ? clonePlate(scene.plate) : undefined,
  };
}

export function customizeScene(scene: Scene, surfaces: Surface[]): Scene {
  const overrides: Record<string, Content> = {};
  for (const surface of surfaces) {
    overrides[surface.id] = cloneContent(scene.customized && scene.overrides[surface.id] ? scene.overrides[surface.id] : surface.content);
  }
  return { ...scene, customized: true, overrides };
}

export function presetFromCalibration(name: string, calibration: Calibration) {
  return { id: uid("cal"), name, calibration: cloneCalibration(calibration) };
}
