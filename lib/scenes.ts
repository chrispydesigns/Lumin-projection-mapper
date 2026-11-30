import { cloneContent, makeContent } from "./content";
import { applyH, homography, unitQuad } from "./homography";
import { centroid, pointInPolygon } from "./geometry";
import type { Raster } from "./raster";
import type { Content, EffectId, Point, Scene, SceneMotion, ScenePlate, Surface, SurfaceKind } from "./types";
import { clamp, hexToRgb, uid } from "./utils";
import type { Quad } from "./facade";

export const GEOMETRY_LOCK =
  "Keep the exact camera, the exact roofline, and every window, door, and garage in the same position and shape. Do not add, remove, or move openings. Do not change the framing.";

export type ScenePresetId =
  | "haunted"
  | "christmas"
  | "aquarium"
  | "lava"
  | "cyber"
  | "harvest"
  | "birthday"
  | "july4"
  | "custom";

export type WindowMotif = "figure" | "orb" | "candles" | "face" | "bars" | "fish" | "flag" | "gift";

type Grade = { mul: [number, number, number]; add: [number, number, number] };
type Look = { effect: EffectId; color: string; color2: string; speed: number };

export type ScenePreset = {
  id: ScenePresetId;
  name: string;
  blurb: string;
  look: string;
  roof: string;
  door: string;
  garage: string;
  walls: string;
  characters: string[];
  windowColors: [string, string][];
  roofColor: string;
  doorColor: string;
  grade: Grade;
  motifs: WindowMotif[];
  windows: Look;
  roofLook: Look;
  doorLook: Look;
  wallLook: Look;
  trimLook: Look;
  garageLook: Look;
};

const windowLook = (effect: EffectId, speed: number): Look => ({ effect, color: "#ffffff", color2: "#140c08", speed });

export const SCENE_PRESETS: ScenePreset[] = [
  {
    id: "haunted",
    name: "Haunted mansion",
    blurb: "Ghosts in the glass, cracks in the siding, lightning on the roof.",
    look: "A cinematic haunted mansion at night. Wet siding, cold moonlight, fog in the yard, and warm candlelight leaking only through the existing glass.",
    roof: "Storm clouds sit on the existing roofline. A lightning flash travels the ridge. Do not change the roof shape.",
    door: "The front door is a narrow portal of amber light and drifting mist. The door slab stays where it is.",
    garage: "The garage door becomes old boarded wood with one sickly green slit of light between the panels.",
    walls: "Hairline glowing cracks crawl through the existing siding. The wall plane does not move.",
    characters: [
      "a pale child-sized ghost standing still",
      "a candle and a floating skull",
      "a weeping translucent figure",
      "two green eyes in the dark",
      "a sheet ghost with a lantern",
    ],
    windowColors: [
      ["#d7c4ff", "#1a1028"],
      ["#ffb060", "#2a1208"],
      ["#9dffc8", "#062018"],
      ["#f4f1ea", "#101018"],
      ["#ff6a6a", "#280808"],
    ],
    roofColor: "#d5e4ff",
    doorColor: "#ffb020",
    grade: { mul: [0.5, 0.55, 0.82], add: [8, 4, 26] },
    motifs: ["figure", "candles", "figure", "face", "orb"],
    windows: windowLook("ghosts", 0.8),
    roofLook: { effect: "strobe", color: "#e8f1ff", color2: "#0c1424", speed: 1.4 },
    doorLook: { effect: "pulse", color: "#ffb020", color2: "#2a1008", speed: 0.7 },
    wallLook: { effect: "crack", color: "#f0e2d4", color2: "#140e0c", speed: 0.55 },
    trimLook: { effect: "chase", color: "#c9b6ff", color2: "#ffb020", speed: 0.9 },
    garageLook: { effect: "panels", color: "#6a5a78", color2: "#121018", speed: 0.4 },
  },
  {
    id: "christmas",
    name: "Christmas palace",
    blurb: "Gingerbread walls, iced eaves, a different glow in every window.",
    look: "Turn the same house into a Christmas gingerbread and ice palace. Icing along the existing eaves, warm rooms, snow in the air, no extra wings.",
    roof: "The existing roof is dark gingerbread with thick white icing and a string of warm bulbs exactly along the current ridge.",
    door: "The front door is a candy-cane arch of red and gold light. The opening does not move.",
    garage: "The garage door is wrapped like a present, panels still in the same rectangle.",
    walls: "Siding becomes gingerbread and powdered sugar. Windows stay cut out of it.",
    characters: [
      "a nutcracker standing in the room",
      "a Christmas tree filling the pane",
      "Santa's silhouette by a fireplace",
      "a snow globe on the sill",
      "reindeer made of light",
    ],
    windowColors: [
      ["#ffe1a8", "#3a2208"],
      ["#ff4d4d", "#2a0808"],
      ["#7dffb0", "#062014"],
      ["#fff6e0", "#20180c"],
      ["#9fd0ff", "#081828"],
    ],
    roofColor: "#fff4d2",
    doorColor: "#ff4d4d",
    grade: { mul: [0.78, 0.66, 0.55], add: [22, 12, 4] },
    motifs: ["figure", "bars", "candles", "orb", "gift"],
    windows: windowLook("lights", 0.7),
    roofLook: { effect: "roofline", color: "#fff4d2", color2: "#c4322a", speed: 0.8 },
    doorLook: { effect: "chase", color: "#ff4d4d", color2: "#ffe1a8", speed: 0.7 },
    wallLook: { effect: "snow", color: "#fff6e8", color2: "#2a140c", speed: 0.6 },
    trimLook: { effect: "roofline", color: "#fff4d2", color2: "#1f8a4c", speed: 0.9 },
    garageLook: { effect: "panels", color: "#f4e4d4", color2: "#3a2010", speed: 0.45 },
  },
  {
    id: "aquarium",
    name: "Aquarium house",
    blurb: "The rooms are tanks. Fish pass the real windows. The roof is the surface.",
    look: "The house is an underwater aquarium. The architecture stays. Every existing window is a glass tank with its own fish, caustic light, and bubbles.",
    roof: "The roofline is the underside of the water surface, with ripples and light shafts. The ridge does not move.",
    door: "The front door is a round submarine hatch pouring cyan light.",
    garage: "The garage is a kelp curtain inside the same rectangle.",
    walls: "Siding is dark wet stone with slow caustic stripes.",
    characters: [
      "a large goldfish crossing the pane",
      "a school of tiny silver fish",
      "a sea turtle drifting",
      "an octopus arm and bubbles",
      "a jellyfish pulse",
    ],
    windowColors: [
      ["#7ee7ff", "#042433"],
      ["#b8fff0", "#063028"],
      ["#ffe08a", "#123044"],
      ["#d0b8ff", "#101838"],
      ["#ffffff", "#083044"],
    ],
    roofColor: "#9ee7ff",
    doorColor: "#7ee7ff",
    grade: { mul: [0.4, 0.65, 0.95], add: [0, 16, 32] },
    motifs: ["fish", "fish", "orb", "figure", "orb"],
    windows: windowLook("water", 0.7),
    roofLook: { effect: "water", color: "#9ee7ff", color2: "#042433", speed: 0.55 },
    doorLook: { effect: "pulse", color: "#7ee7ff", color2: "#042433", speed: 0.6 },
    wallLook: { effect: "water", color: "#1f8cff", color2: "#04202c", speed: 0.4 },
    trimLook: { effect: "chase", color: "#9ee7ff", color2: "#042433", speed: 0.6 },
    garageLook: { effect: "gradient", color: "#0c4038", color2: "#042433", speed: 0.4 },
  },
  {
    id: "lava",
    name: "Lava house",
    blurb: "Cracks of magma, furnace windows, a roof that smolders.",
    look: "The same house is a cooling lava flow. Magma shows only through cracks and the existing openings. Embers rise. The silhouette stays.",
    roof: "The existing roof smolders, with a line of fire along the current ridge.",
    door: "The front door is an open furnace mouth.",
    garage: "The garage panels glow between the seams like a kiln.",
    walls: "Dark basalt siding split by glowing cracks that follow the wall, not a new shape.",
    characters: [
      "a fire elemental in the pane",
      "a forge and hanging sparks",
      "molten glass dripping inside",
      "a phoenix flare",
      "coals and a single white-hot point",
    ],
    windowColors: [
      ["#ffb020", "#3a0d05"],
      ["#fff1c4", "#5a1a06"],
      ["#ff5a1f", "#2a0804"],
      ["#ffd0a0", "#3a1208"],
      ["#ffffff", "#6a2408"],
    ],
    roofColor: "#ffb020",
    doorColor: "#fff1c4",
    grade: { mul: [1.05, 0.5, 0.35], add: [30, 6, 0] },
    motifs: ["figure", "candles", "bars", "orb", "face"],
    windows: windowLook("fire", 1),
    roofLook: { effect: "fire", color: "#ffb020", color2: "#3a0d05", speed: 0.9 },
    doorLook: { effect: "fire", color: "#fff1c4", color2: "#ff5a1f", speed: 1.1 },
    wallLook: { effect: "crack", color: "#ffb020", color2: "#1a0a06", speed: 0.7 },
    trimLook: { effect: "chase", color: "#ffb020", color2: "#ff5a1f", speed: 1.2 },
    garageLook: { effect: "panels", color: "#ffb020", color2: "#2a0c06", speed: 0.6 },
  },
  {
    id: "cyber",
    name: "Neon cyberpunk",
    blurb: "Rain, holograms in each window, a laser along the eaves.",
    look: "Night rain and neon. The house is a cyberpunk facade: magenta and cyan practical lights, holographic signs only inside the existing windows.",
    roof: "A single laser traces the existing roofline. Antennae glow. The roof shape stays.",
    door: "The front door is a vertical portal of scanlines.",
    garage: "The garage is a shutter of horizontal neon bars in the same rectangle.",
    walls: "Dark metal panels and a faint blueprint grid stuck to the siding.",
    characters: [
      "a hologram face",
      "a kanji sign in magenta",
      "a raining city reflected in the glass",
      "a robot bust",
      "a pulsing data ring",
    ],
    windowColors: [
      ["#ff4fd8", "#140818"],
      ["#7af0ff", "#041820"],
      ["#c9a6ff", "#120818"],
      ["#7aa2ff", "#08101c"],
      ["#ffffff", "#101018"],
    ],
    roofColor: "#7af0ff",
    doorColor: "#ff4fd8",
    grade: { mul: [0.55, 0.5, 0.9], add: [22, 0, 32] },
    motifs: ["face", "bars", "bars", "figure", "orb"],
    windows: windowLook("pulse", 1.1),
    roofLook: { effect: "chase", color: "#7af0ff", color2: "#ff4fd8", speed: 1.3 },
    doorLook: { effect: "extrude", color: "#ff4fd8", color2: "#041018", speed: 0.8 },
    wallLook: { effect: "blueprint", color: "#7af0ff", color2: "#100818", speed: 0.5 },
    trimLook: { effect: "chase", color: "#ff4fd8", color2: "#7af0ff", speed: 1.4 },
    garageLook: { effect: "panels", color: "#7af0ff", color2: "#120818", speed: 0.8 },
  },
  {
    id: "harvest",
    name: "Harvest night",
    blurb: "Porch gold, wheat light, a different feast in each window.",
    look: "Thanksgiving night. The house stays. Warm porch practicals, autumn haze, candlelit rooms seen through the real windows.",
    roof: "The roof is dark shingle with a thin gold outline on the existing ridge.",
    door: "The front door is an open dining-room glow, wreath of light around the same frame.",
    garage: "The garage is a barn door of warm planks.",
    walls: "Siding picks up amber sunset and a soft multiply, no new geometry.",
    characters: [
      "a roasted table and candles",
      "a pumpkin glowing on the sill",
      "people seated, seen as silhouettes",
      "a pie cooling",
      "wheat sheaves in a vase",
    ],
    windowColors: [
      ["#ffb020", "#2a1408"],
      ["#ff7a2a", "#2a1008"],
      ["#ffe1a8", "#3a2410"],
      ["#fff6e0", "#201408"],
      ["#e07040", "#2a1008"],
    ],
    roofColor: "#ffb020",
    doorColor: "#ffe1a8",
    grade: { mul: [0.95, 0.7, 0.45], add: [22, 10, 0] },
    motifs: ["candles", "orb", "figure", "gift", "bars"],
    windows: windowLook("lights", 0.55),
    roofLook: { effect: "chase", color: "#ffb020", color2: "#3a2410", speed: 0.45 },
    doorLook: { effect: "pulse", color: "#ffe1a8", color2: "#6a3010", speed: 0.5 },
    wallLook: { effect: "gradient", color: "#c47a3a", color2: "#1a1008", speed: 0.3 },
    trimLook: { effect: "roofline", color: "#ffb020", color2: "#6a3010", speed: 0.5 },
    garageLook: { effect: "panels", color: "#c4a070", color2: "#2a1a0c", speed: 0.35 },
  },
  {
    id: "birthday",
    name: "Birthday party",
    blurb: "A party in every window, confetti on the trim, candles on the door.",
    look: "A nighttime birthday party inside the same house. Balloons and cake only appear inside the existing windows. Confetti light runs the trim.",
    roof: "String lights follow the existing roofline, nothing added to the silhouette.",
    door: "The front door is a cake of candle flames.",
    garage: "The garage is a photo-booth curtain of pink and gold in the same rectangle.",
    walls: "Siding stays, washed with soft party color and a few rising sparks.",
    characters: [
      "a birthday cake with tall candles",
      "balloons pressed to the glass",
      "a dancing silhouette",
      "a gift being unwrapped",
      "confetti frozen mid air",
    ],
    windowColors: [
      ["#ff4fd8", "#2a1020"],
      ["#ffe14a", "#2a1c08"],
      ["#7af0ff", "#101820"],
      ["#c9a6ff", "#1a1028"],
      ["#ffffff", "#201018"],
    ],
    roofColor: "#ffe14a",
    doorColor: "#ff4fd8",
    grade: { mul: [0.85, 0.62, 0.75], add: [22, 6, 16] },
    motifs: ["candles", "orb", "figure", "gift", "bars"],
    windows: windowLook("lights", 1.2),
    roofLook: { effect: "roofline", color: "#ffe14a", color2: "#ff4fd8", speed: 1 },
    doorLook: { effect: "pulse", color: "#ffe14a", color2: "#ff4fd8", speed: 1.3 },
    wallLook: { effect: "particles", color: "#ff4fd8", color2: "#1a1020", speed: 0.8 },
    trimLook: { effect: "chase", color: "#ffe14a", color2: "#7af0ff", speed: 1.3 },
    garageLook: { effect: "panels", color: "#ff4fd8", color2: "#ffe14a", speed: 0.7 },
  },
  {
    id: "july4",
    name: "Fourth of July",
    blurb: "Fireworks above the ridge, red white and blue glass, porch sparks.",
    look: "Fourth of July night. Fireworks reflect in the existing windows. The house silhouette is unchanged. Sparks only, no new structures.",
    roof: "Fireworks burst just above the existing ridge and spark along it.",
    door: "The front door is bunting and a white porch light.",
    garage: "The garage is a flag of light inside the same rectangle.",
    walls: "Siding stays pale, with a soft red and blue wash.",
    characters: [
      "a red firework reflected in the glass",
      "a white starburst",
      "a blue fountain of sparks",
      "a kid's sparkler",
      "a second red burst",
    ],
    windowColors: [
      ["#ff3b30", "#2a0808"],
      ["#f4f1ea", "#202228"],
      ["#3d7dff", "#081428"],
      ["#ff3b30", "#f4f1ea"],
      ["#f4f1ea", "#16336b"],
    ],
    roofColor: "#fff6e0",
    doorColor: "#f4f1ea",
    grade: { mul: [0.72, 0.68, 0.82], add: [18, 8, 14] },
    motifs: ["orb", "flag", "flag", "candles", "orb"],
    windows: windowLook("lights", 0.9),
    roofLook: { effect: "particles", color: "#fff6e0", color2: "#ff3b30", speed: 1.2 },
    doorLook: { effect: "chase", color: "#3d7dff", color2: "#f4f1ea", speed: 0.8 },
    wallLook: { effect: "gradient", color: "#16336b", color2: "#2a0808", speed: 0.35 },
    trimLook: { effect: "chase", color: "#ff3b30", color2: "#f4f1ea", speed: 1 },
    garageLook: { effect: "panels", color: "#f4f1ea", color2: "#16336b", speed: 0.5 },
  },
  {
    id: "custom",
    name: "Custom prompt",
    blurb: "Your words, locked to this facade.",
    look: "A cinematic night restyle of this exact house.",
    roof: "Style the existing roof. Do not change its outline.",
    door: "Style the existing front door. Do not move it.",
    garage: "Style the existing garage door inside its rectangle.",
    walls: "Restyle the siding without moving a single opening.",
    characters: [
      "a distinct character",
      "a second, different character",
      "a third scene of its own",
      "a fourth idea",
      "a fifth idea",
    ],
    windowColors: [
      ["#ffb020", "#1a1208"],
      ["#7af0ff", "#041820"],
      ["#c9a6ff", "#140818"],
      ["#ffe1a8", "#201408"],
      ["#ffffff", "#101018"],
    ],
    roofColor: "#ffe1a8",
    doorColor: "#ffb020",
    grade: { mul: [0.75, 0.72, 0.85], add: [12, 8, 18] },
    motifs: ["figure", "orb", "candles", "face", "bars"],
    windows: windowLook("pulse", 0.9),
    roofLook: { effect: "chase", color: "#ffe1a8", color2: "#7af0ff", speed: 0.8 },
    doorLook: { effect: "pulse", color: "#ffb020", color2: "#1a1208", speed: 0.7 },
    wallLook: { effect: "gradient", color: "#243049", color2: "#100c08", speed: 0.35 },
    trimLook: { effect: "chase", color: "#ffb020", color2: "#7af0ff", speed: 1 },
    garageLook: { effect: "panels", color: "#d5deee", color2: "#1b2433", speed: 0.45 },
  },
];

export function presetById(id: string): ScenePreset {
  return SCENE_PRESETS.find((preset) => preset.id === id) ?? SCENE_PRESETS[0];
}

function windowIndex(surfaces: Surface[], surface: Surface): number {
  if (surface.kind !== "window") return 0;
  const windows = surfaces
    .filter((item) => item.kind === "window")
    .slice()
    .sort((a, b) => centroid(a.points).y - centroid(b.points).y || centroid(a.points).x - centroid(b.points).x);
  return Math.max(0, windows.findIndex((item) => item.id === surface.id));
}

function placeOf(surface: Surface): string {
  const c = centroid(surface.points);
  const col = c.x < 0.34 ? "left" : c.x > 0.66 ? "right" : "center";
  const row = c.y < 0.42 ? "upper" : c.y > 0.62 ? "lower" : "middle";
  return `${row} ${col}`;
}

export function buildPrompt(preset: ScenePreset, surfaces: Surface[], custom?: string): string {
  const body = preset.id === "custom" && custom?.trim() ? custom.trim() : custom?.trim() ? `${preset.look} Also: ${custom.trim()}` : preset.look;
  const windows = surfaces
    .filter((surface) => surface.kind === "window")
    .slice()
    .sort((a, b) => centroid(a.points).y - centroid(b.points).y || centroid(a.points).x - centroid(b.points).x);
  const glass = windows
    .map((surface, index) => {
      const who = preset.characters[index % preset.characters.length];
      return `- ${surface.name} (${placeOf(surface)}): ${who}. Different from every other window.`;
    })
    .join("\n");
  return [
    GEOMETRY_LOCK,
    body,
    glass || "- There are no separate windows. Do not invent new ones.",
    `Roof: ${preset.roof}`,
    `Front door: ${preset.door}`,
    `Garage: ${preset.garage}`,
    `Walls: ${preset.walls}`,
    "Photoreal cinematic night, practical light, no text, no watermark, no extra buildings, no people standing in the yard.",
  ].join("\n");
}

export function clipPrompt(preset: ScenePreset): string {
  return `The camera is locked. Do not zoom, pan, or move the house. Keep every window, door, and the roofline fixed. Add only living light inside the existing openings: ${preset.blurb} No new architecture, no text.`;
}

export function motionCode(motion: SceneMotion): number {
  switch (motion) {
    case "kenburns":
      return 0;
    case "parallax":
      return 1;
    case "flicker":
      return 2;
    default:
      return 3;
  }
}

export function clonePlate(plate: ScenePlate): ScenePlate {
  const [a, b, c, d] = plate.quad;
  return {
    ...plate,
    quad: [
      { x: a.x, y: a.y },
      { x: b.x, y: b.y },
      { x: c.x, y: c.y },
      { x: d.x, y: d.y },
    ],
  };
}

export function overlayAmount(kind: SurfaceKind): number {
  switch (kind) {
    case "window":
      return 0.62;
    case "door":
      return 0.55;
    case "roof":
      return 0.7;
    case "trim":
      return 0.85;
    case "garage":
      return 0.32;
    default:
      return 0.24;
  }
}

function cloneQuad(quad: Quad): Quad {
  return quad.map((p) => ({ x: p.x, y: p.y })) as Quad;
}

export function facadeContent(surface: Surface, plate: ScenePlate, look: Content, overlayScale = 1): Content {
  const base = cloneContent(look);
  return {
    ...base,
    kind: plate.mediaKind,
    mediaId: plate.mediaId,
    opacity: plate.opacity,
    blend: "normal",
    fit: {
      quad: cloneQuad(plate.quad),
      x: plate.x,
      y: plate.y,
      scale: plate.scale || 1,
      motion: motionCode(plate.motion),
      overlay: clamp(overlayAmount(surface.kind) * overlayScale, 0, 1),
    },
  };
}

export function withPlate(scene: Scene, surfaces: Surface[], plate: ScenePlate, overlayScale = 1): Scene {
  const overrides: Record<string, Content> = {};
  for (const surface of surfaces) {
    const look = scene.overrides[surface.id] ?? surface.content;
    overrides[surface.id] = facadeContent(surface, plate, look, overlayScale);
  }
  return { ...scene, customized: true, plate: clonePlate(plate), overrides };
}

function lookContent(look: Look, color?: string, color2?: string, speedMul = 1): Content {
  return makeContent({
    kind: "effect",
    effect: look.effect,
    color: color ?? look.color,
    color2: color2 ?? look.color2,
    speed: look.speed * speedMul,
    opacity: 1,
    blend: "add",
  });
}

function presetLook(preset: ScenePreset, surface: Surface, surfaces: Surface[], phase: number): Content {
  const speedMul = phase === 0 ? 0.75 : phase === 2 ? 1.35 : 1;
  if (surface.kind === "window") {
    const index = windowIndex(surfaces, surface);
    const [color, color2] = preset.windowColors[index % preset.windowColors.length];
    return lookContent(preset.windows, color, color2, speedMul);
  }
  const table: Partial<Record<SurfaceKind, Look>> = {
    roof: preset.roofLook,
    door: preset.doorLook,
    wall: preset.wallLook,
    trim: preset.trimLook,
    garage: preset.garageLook,
    custom: preset.trimLook,
  };
  return lookContent(table[surface.kind] ?? preset.wallLook, undefined, undefined, speedMul);
}

export function designAiShow(surfaces: Surface[], preset: ScenePreset, plate: ScenePlate, custom?: string): Scene[] {
  const prompt = buildPrompt(preset, surfaces, custom);
  const video = plate.mediaKind === "video";
  const phases: { suffix: string; motion: SceneMotion; duration: number; phase: number; scale: number }[] = [
    { suffix: "Establish", motion: video ? "video" : "kenburns", duration: 16, phase: 0, scale: 0.85 },
    { suffix: "The glass", motion: video ? "video" : "parallax", duration: 14, phase: 1, scale: 1 },
    { suffix: "Climax", motion: video ? "video" : "flicker", duration: 12, phase: 2, scale: 1.12 },
  ];
  return phases.map((phase) => {
    const base: Scene = {
      id: uid("scn"),
      name: `${preset.name}: ${phase.suffix}`,
      duration: phase.duration,
      transition: 1.2,
      customized: true,
      overrides: Object.fromEntries(surfaces.map((surface) => [surface.id, presetLook(preset, surface, surfaces, phase.phase)])),
    };
    return withPlate(base, surfaces, { ...plate, motion: phase.motion, prompt, presetId: preset.id }, phase.scale);
  });
}

export function realignScenes(scenes: Scene[], surfaces: Surface[], patch: Partial<ScenePlate>): Scene[] {
  return scenes.map((scene) => {
    if (!scene.plate) return scene;
    const next = withPlate(scene, surfaces, { ...scene.plate, ...patch });
    for (const surface of surfaces) {
      const previous = scene.overrides[surface.id]?.fit?.overlay;
      const fit = next.overrides[surface.id]?.fit;
      if (previous !== undefined && fit) fit.overlay = previous;
    }
    return next;
  });
}

export function currentPlate(data: { scenePlate?: ScenePlate | null; scenes: Scene[] }): ScenePlate | null {
  return data.scenePlate ?? data.scenes.find((scene) => scene.plate)?.plate ?? null;
}

function hex255(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function mix(data: Uint8ClampedArray, o: number, r: number, g: number, b: number, a: number) {
  const t = clamp(a, 0, 255) / 255;
  data[o] = data[o] + (r - data[o]) * t;
  data[o + 1] = data[o + 1] + (g - data[o + 1]) * t;
  data[o + 2] = data[o + 2] + (b - data[o + 2]) * t;
  data[o + 3] = 255;
}

function bbox(points: Point[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

function motifPaint(motif: WindowMotif, u: number, v: number, base: [number, number, number], index: number): [number, number, number, number] | null {
  const dx = u - 0.5;
  const frame = u < 0.07 || u > 0.93 || v < 0.07 || v > 0.93;
  if (frame) return [12, 8, 16, 180];
  if (motif === "figure") {
    const body = (dx / 0.18) ** 2 + ((v - 0.62) / 0.32) ** 2 < 1;
    const head = (dx / 0.1) ** 2 + ((v - 0.3) / 0.1) ** 2 < 1;
    const eye = Math.abs(dx) > 0.03 && Math.abs(dx) < 0.07 && Math.abs(v - 0.29) < 0.015;
    if (eye) return [20, 16, 28, 255];
    if (head || body) return [Math.min(255, base[0] + 40), Math.min(255, base[1] + 30), Math.min(255, base[2] + 20), 230];
  } else if (motif === "orb") {
    const r = (dx / 0.22) ** 2 + ((v - 0.48) / 0.22) ** 2;
    if (r < 1) return [base[0], base[1], base[2], 160 + (1 - r) * 90];
  } else if (motif === "candles") {
    const left = Math.abs(u - 0.38) < 0.035 && v > 0.42 && v < 0.84;
    const right = Math.abs(u - 0.62) < 0.035 && v > 0.5 && v < 0.84;
    const flame = (Math.abs(u - 0.38) < 0.05 && v > 0.28 && v < 0.44) || (Math.abs(u - 0.62) < 0.05 && v > 0.36 && v < 0.52);
    if (flame) return [255, 214, 120, 255];
    if (left || right) return [255, 236, 200, 230];
  } else if (motif === "face") {
    const head = (dx / 0.28) ** 2 + ((v - 0.48) / 0.32) ** 2 < 1;
    const eye = Math.abs(v - 0.42) < 0.02 && (Math.abs(dx + 0.1) < 0.03 || Math.abs(dx - 0.1) < 0.03);
    const mouth = Math.abs(v - 0.62) < 0.015 && Math.abs(dx) < 0.1;
    if (eye || mouth) return [255, 240, 200, 255];
    if (head) return [base[0], base[1], base[2], 200];
  } else if (motif === "bars") {
    if (Math.abs(Math.sin(v * 28 + index)) > 0.55) return [base[0], base[1], base[2], 150];
  } else if (motif === "fish") {
    const fish = (dx / 0.28) ** 2 + ((v - 0.45) / 0.12) ** 2 < 1 || ((u - 0.32) / 0.16) ** 2 + ((v - 0.68) / 0.08) ** 2 < 1;
    if (fish) return [255, 220, 140, 230];
  } else if (motif === "flag") {
    const band = Math.floor(u * 3);
    const colors: [number, number, number][] = [
      [255, 59, 48],
      [244, 241, 234],
      [61, 125, 255],
    ];
    return [...colors[band]!, 210];
  } else if (motif === "gift") {
    const box = u > 0.22 && u < 0.78 && v > 0.28 && v < 0.8;
    const ribbon = Math.abs(u - 0.5) < 0.04 || Math.abs(v - 0.5) < 0.04;
    if (box && ribbon) return [255, 225, 120, 240];
    if (box) return [base[0], base[1], base[2], 200];
  }
  return null;
}

/** Paint a cinematic demo into a rectified facade so the masks can be checked without the API. */
export function paintDemo(rectified: Raster, surfaces: Surface[], quad: Quad, preset: ScenePreset): Raster {
  const data = new Uint8ClampedArray(rectified.data);
  const { width, height } = rectified;
  const [mr, mg, mb] = preset.grade.mul;
  const [ar, ag, ab] = preset.grade.add;
  for (let y = 0; y < height; y++) {
    const dy = (y / height - 0.5) * 2;
    for (let x = 0; x < width; x++) {
      const dx = (x / width - 0.5) * 2;
      const vig = clamp(1 - 0.32 * (dx * dx + dy * dy), 0.55, 1);
      const o = (y * width + x) * 4;
      data[o] = clamp(data[o] * mr * vig + ar, 0, 255);
      data[o + 1] = clamp(data[o + 1] * mg * vig + ag, 0, 255);
      data[o + 2] = clamp(data[o + 2] * mb * vig + ab, 0, 255);
      data[o + 3] = 255;
    }
  }
  const H = homography(quad, unitQuad());
  if (!H) return { width, height, data };
  const windows = surfaces
    .filter((surface) => surface.kind === "window")
    .slice()
    .sort((a, b) => centroid(a.points).y - centroid(b.points).y || centroid(a.points).x - centroid(b.points).x);
  const paintPoly = (surface: Surface, draw: (o: number, u: number, v: number) => void) => {
    const poly = surface.points.map((point) => {
      const q = applyH(H, point);
      return { x: q.x * width, y: q.y * height };
    });
    if (poly.length < 3) return;
    const box = bbox(poly);
    const x0 = Math.max(0, Math.floor(box.minX));
    const y0 = Math.max(0, Math.floor(box.minY));
    const x1 = Math.min(width - 1, Math.ceil(box.maxX));
    const y1 = Math.min(height - 1, Math.ceil(box.maxY));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        if (!pointInPolygon({ x: px, y: py }, poly)) continue;
        const u = (px - box.minX) / box.w;
        const v = (py - box.minY) / box.h;
        draw((y * width + x) * 4, u, v);
      }
    }
  };
  for (const surface of surfaces) {
    if (surface.kind === "roof") {
      const [r, g, b] = hex255(preset.roofColor);
      paintPoly(surface, (o, u, v) => {
        if (((Math.floor(u * 48) * 13 + Math.floor(v * 24) * 7) % 11) === 0) mix(data, o, r, g, b, 220);
        else mix(data, o, r, g, b, 70);
      });
    } else if (surface.kind === "door") {
      const [r, g, b] = hex255(preset.doorColor);
      paintPoly(surface, (o, u, v) => {
        const edge = Math.abs(u - 0.5);
        const a = clamp((1 - edge * 1.6) * (0.55 + 0.45 * (1 - v)) * 255, 0, 255);
        mix(data, o, r, g, b, a);
      });
    } else if (surface.kind === "garage") {
      const [r, g, b] = hex255(preset.doorColor);
      paintPoly(surface, (o, u, v) => {
        const slat = Math.sin(v * 36) > 0.2;
        mix(data, o, r, g, b, slat ? 140 : 40);
      });
    }
  }
  windows.forEach((surface, index) => {
    const [color] = preset.windowColors[index % preset.windowColors.length];
    const base = hex255(color);
    const motif = preset.motifs[index % preset.motifs.length];
    paintPoly(surface, (o, u, v) => {
      mix(data, o, Math.round(base[0] * 0.35), Math.round(base[1] * 0.3), Math.round(base[2] * 0.45), 210);
      const detail = motifPaint(motif, u, v, base, index);
      if (detail) mix(data, o, detail[0], detail[1], detail[2], detail[3]);
    });
  });
  return { width, height, data };
}
