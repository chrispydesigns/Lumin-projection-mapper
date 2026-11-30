import { centroid } from "./geometry";
import { makeContent } from "./content";
import { withPlate } from "./scenes";
import type { Content, Scene, SceneMotion, ScenePlate, Surface } from "./types";
import { uid } from "./utils";

export type ShowTheme = "halloween" | "christmas" | "party" | "july4";

export const SHOW_THEMES: { id: ShowTheme; name: string; blurb: string }[] = [
  { id: "halloween", name: "Halloween", blurb: "Windows wake one by one, then the wall cracks and crumbles." },
  { id: "christmas", name: "Christmas", blurb: "Bulbs run the roofline. Windows switch on in order." },
  { id: "party", name: "Party", blurb: "Each window keeps its own clock. Light chases the trim." },
  { id: "july4", name: "4th of July", blurb: "Red, white, and blue across the glass, chase on the eaves." },
];

type Look = (surface: Surface, index: number) => Content;

function paint(effect: Content["effect"], color: string, color2: string, speed = 1, blend: Content["blend"] = "add"): Content {
  return makeContent({ kind: "effect", effect, color, color2, speed, opacity: 1, blend });
}

function windowIndex(surfaces: Surface[], surface: Surface): number {
  if (surface.kind !== "window") return 0;
  const windows = surfaces
    .filter((item) => item.kind === "window")
    .slice()
    .sort((a, b) => centroid(a.points).y - centroid(b.points).y || centroid(a.points).x - centroid(b.points).x);
  return Math.max(0, windows.findIndex((item) => item.id === surface.id));
}

function julyWindow(index: number): Content {
  const colors = [
    ["#ff3b30", "#2a0808"],
    ["#f4f1ea", "#202228"],
    ["#3d7dff", "#081428"],
  ];
  const [color, color2] = colors[index % 3];
  return paint("lights", color, color2, 0.75);
}

const THEMES: Record<ShowTheme, { name: string; duration: number; look: Look }[]> = {
  halloween: [
    {
      name: "Wake the glass",
      duration: 14,
      look: (surface) => {
        if (surface.kind === "window") return paint("lights", "#c9a6ff", "#1a1028", 0.7);
        if (surface.kind === "roof" || surface.kind === "trim") return paint("roofline", "#ffb020", "#ff5a1f", 0.8);
        if (surface.kind === "door") return paint("chase", "#ff7a2a", "#3a1208", 0.9);
        if (surface.kind === "garage") return paint("panels", "#6a5a78", "#16121c", 0.6, "normal");
        return paint("brick", "#4a3a32", "#140e0c", 0.4, "normal");
      },
    },
    {
      name: "Hairline cracks",
      duration: 12,
      look: (surface) => {
        if (surface.kind === "window") return paint("lights", "#ffb070", "#1a0c08", 1.6);
        if (surface.kind === "wall") return paint("crack", "#f0e2d4", "#1a120e", 0.7, "normal");
        if (surface.kind === "roof") return paint("crumble", "#8a7060", "#120e0c", 0.45, "normal");
        if (surface.kind === "door") return paint("extrude", "#ffb020", "#2a1408", 0.6, "normal");
        return paint("chase", "#ff8a3a", "#2a1008", 1);
      },
    },
    {
      name: "Give way",
      duration: 14,
      look: (surface) => {
        if (surface.kind === "wall" || surface.kind === "garage") return paint("crumble", "#c4b4a4", "#120e0c", 0.55, "normal");
        if (surface.kind === "window") return paint("melt", "#ff9a3a", "#2a1008", 0.7, "add");
        if (surface.kind === "roof") return paint("melt", "#6a5348", "#140e0c", 0.5, "normal");
        return paint("roofline", "#ffb020", "#ff4d2a", 1);
      },
    },
  ],
  christmas: [
    {
      name: "Switch-on",
      duration: 16,
      look: (surface) => {
        if (surface.kind === "window") return paint("lights", "#ffe7b0", "#241808", 0.65);
        if (surface.kind === "roof" || surface.kind === "trim") return paint("roofline", "#fff4d2", "#d6a423", 0.7);
        if (surface.kind === "door") return paint("chase", "#ffb020", "#7a1c1c", 0.8);
        if (surface.kind === "garage") return paint("panels", "#d5e4d8", "#14261c", 0.55, "normal");
        return paint("brick", "#1c3a28", "#07140e", 0.35, "normal");
      },
    },
    {
      name: "Eaves",
      duration: 14,
      look: (surface) => {
        if (surface.kind === "window") return paint("lights", "#fff", "#1a1408", 0.9);
        if (surface.kind === "roof") return paint("roofline", "#fff", "#7d1d1d", 1.1);
        if (surface.kind === "trim" || surface.kind === "door") return paint("chase", "#ffe7a3", "#1f8a4c", 1);
        return paint("panels", "#e7f1ff", "#101820", 0.4, "normal");
      },
    },
    {
      name: "Plan of the house",
      duration: 12,
      look: (surface) => {
        if (surface.kind === "window") return paint("lights", "#b9dcff", "#071018", 0.8);
        if (surface.kind === "roof" || surface.kind === "trim") return paint("chase", "#7fd0ff", "#071018", 0.7);
        return paint("blueprint", "#7fd0ff", "#071018", 0.6, "add");
      },
    },
  ],
  party: [
    {
      name: "Chase the trim",
      duration: 12,
      look: (surface) => {
        if (surface.kind === "window") return paint("lights", "#ff4fd8", "#140818", 1.8);
        if (surface.kind === "wall") return paint("panels", "#2a1448", "#ff4fd8", 0.9, "add");
        return paint("chase", "#7af0ff", "#ff4fd8", 1.3);
      },
    },
    {
      name: "Pop",
      duration: 12,
      look: (surface) => {
        if (surface.kind === "window") return paint("lights", "#ffe14a", "#241808", 1.4);
        if (surface.kind === "door" || surface.kind === "garage") return paint("extrude", "#7af0ff", "#101820", 0.8, "normal");
        if (surface.kind === "roof" || surface.kind === "trim") return paint("roofline", "#ff4fd8", "#7af0ff", 1.2);
        return paint("sweep", "#7af0ff", "#140818", 0.8, "add");
      },
    },
    {
      name: "Grid",
      duration: 12,
      look: (surface) => {
        if (surface.kind === "window") return paint("lights", "#ffffff", "#101018", 2);
        if (surface.kind === "trim" || surface.kind === "door") return paint("chase", "#ffe14a", "#ff4fd8", 1.4);
        return paint("blueprint", "#7af0ff", "#0c1020", 0.9, "add");
      },
    },
  ],
  july4: [
    {
      name: "Three colors",
      duration: 14,
      look: (surface, index) => {
        if (surface.kind === "window") return julyWindow(index);
        if (surface.kind === "roof") return paint("roofline", "#ff3b30", "#f4f1ea", 0.8);
        if (surface.kind === "trim" || surface.kind === "door") return paint("chase", "#3d7dff", "#f4f1ea", 0.9);
        if (surface.kind === "garage") return paint("panels", "#f4f1ea", "#16336b", 0.6, "normal");
        return paint("brick", "#f4f1ea", "#1a2744", 0.45, "normal");
      },
    },
    {
      name: "Run the eaves",
      duration: 12,
      look: (surface, index) => {
        if (surface.kind === "window") return julyWindow(index);
        if (surface.kind === "roof" || surface.kind === "trim") return paint("chase", "#ff3b30", "#3d7dff", 1.1);
        return paint("panels", "#f4f1ea", "#16336b", 0.5, "normal");
      },
    },
    {
      name: "Porch",
      duration: 12,
      look: (surface, index) => {
        if (surface.kind === "window") return julyWindow(index);
        if (surface.kind === "door") return paint("extrude", "#f4f1ea", "#16336b", 0.5, "normal");
        if (surface.kind === "garage") return paint("blueprint", "#9eb6ff", "#071018", 0.5, "add");
        return paint("roofline", "#ff3b30", "#f4f1ea", 0.9);
      },
    },
  ],
};

/** Build a playlist from the current polygons and their labels. Points are not copied or moved. */
export function designShow(surfaces: Surface[], theme: ShowTheme, plate?: ScenePlate | null): Scene[] {
  const made = THEMES[theme].map((scene) => ({
    id: uid("scn"),
    name: scene.name,
    duration: scene.duration,
    transition: 1.3,
    customized: true,
    overrides: Object.fromEntries(
      surfaces.map((surface) => [surface.id, scene.look(surface, windowIndex(surfaces, surface))]),
    ),
  }));
  if (!plate) return made;
  const motions: SceneMotion[] = plate.mediaKind === "video" ? ["video", "video", "video"] : ["kenburns", "parallax", "flicker"];
  return made.map((scene, index) =>
    withPlate(scene, surfaces, { ...plate, motion: motions[index] ?? plate.motion }, index === 0 ? 0.85 : index === 2 ? 1.08 : 1),
  );
}
