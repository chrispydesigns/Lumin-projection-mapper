import type { BlendMode, Content, EffectId, SurfaceKind } from "./types";

export const KIND_META: Record<SurfaceKind, { label: string; color: string; hint: string }> = {
  wall: { label: "Wall", color: "#8ea2ff", hint: "Main facade plane" },
  window: { label: "Window", color: "#7ec8ff", hint: "Glass" },
  door: { label: "Door", color: "#ffb020", hint: "Entry" },
  garage: { label: "Garage", color: "#d7c4a3", hint: "Garage door" },
  roof: { label: "Roof", color: "#ff7a66", hint: "Roof plane" },
  trim: { label: "Trim", color: "#ffe1a8", hint: "Edges and trim" },
  custom: { label: "Shape", color: "#5ce1c5", hint: "Drawn by hand" },
};

export type EffectPreset = {
  id: EffectId;
  name: string;
  hint: string;
  swatch: string;
};

export const EFFECT_PRESETS: EffectPreset[] = [
  { id: "chase", name: "Edge chase", hint: "Light runs the real outline", swatch: "linear-gradient(90deg,#1a1208,#ffb020 70%,#1a1208)" },
  { id: "roofline", name: "Running lights", hint: "Bulbs along the edge", swatch: "repeating-linear-gradient(90deg,#142033 0 8px,#ffe7a3 8px 12px)" },
  { id: "lights", name: "Window sequence", hint: "Each window on its own beat", swatch: "linear-gradient(180deg,#1a1408,#ffe1a8)" },
  { id: "brick", name: "Brick build", hint: "Courses on the wall plane", swatch: "repeating-linear-gradient(#8d5a45 0 10px,#2a211c 10px 12px)" },
  { id: "panels", name: "Panels", hint: "Sheets that land on the shape", swatch: "repeating-linear-gradient(90deg,#d7e2f2 0 14px,#1c2433 14px 16px)" },
  { id: "crack", name: "Cracks", hint: "Splits that follow the plane", swatch: "linear-gradient(160deg,#2a211c,#e8d7c4 48%,#2a211c 52%,#e8d7c4)" },
  { id: "crumble", name: "Crumble", hint: "The surface falls from the bottom", swatch: "linear-gradient(#c4b4a4,#1a140c)" },
  { id: "melt", name: "Melt", hint: "Drips down the facade", swatch: "linear-gradient(#ffb020,#3a1d08 70%,#ffb020)" },
  { id: "blueprint", name: "Blueprint", hint: "Grid locked to the photo", swatch: "linear-gradient(#071018,#3ec2ff)" },
  { id: "extrude", name: "Pop out", hint: "A fake depth off the edges", swatch: "linear-gradient(135deg,#1a1208 40%,#ffb020)" },
  { id: "solid", name: "Color", hint: "Flat wash", swatch: "linear-gradient(#ffb020,#ffb020)" },
  { id: "gradient", name: "Gradient", hint: "Soft blend", swatch: "linear-gradient(160deg,#ffb020,#243049)" },
  { id: "sweep", name: "Sweep", hint: "Searchlight", swatch: "linear-gradient(90deg,#142033,#f2f6ff 50%,#142033)" },
  { id: "edge", name: "Edge glow", hint: "Trace the outline", swatch: "radial-gradient(circle,#ffe1a8,#1a1208 70%)" },
  { id: "fire", name: "Fire", hint: "Hearth and embers", swatch: "linear-gradient(#3a0d05,#ffb020 40%,#fff1c4)" },
  { id: "water", name: "Water", hint: "Slow caustics", swatch: "linear-gradient(160deg,#062033,#1f8cff,#9ee7ff)" },
  { id: "snow", name: "Snow", hint: "Falling snow", swatch: "linear-gradient(#101826,#d5e6ff)" },
  { id: "particles", name: "Embers", hint: "Rising sparks", swatch: "linear-gradient(#140a08,#ff6a2a)" },
  { id: "ghosts", name: "Ghosts", hint: "Figures in the glass", swatch: "linear-gradient(#0c1424,#9fd0ff)" },
  { id: "holiday", name: "Holiday", hint: "Twinkle lights", swatch: "linear-gradient(90deg,#ef4444,#22c55e,#f5d76e)" },
  { id: "strobe", name: "Strobe", hint: "Hard on and off", swatch: "linear-gradient(90deg,#fff,#111 50%,#fff)" },
  { id: "pulse", name: "Pulse", hint: "Breathing light", swatch: "radial-gradient(circle,#ffb020,#2a1604)" },
];

export const BLEND_MODES: { id: BlendMode; label: string }[] = [
  { id: "normal", label: "Normal" },
  { id: "add", label: "Add" },
  { id: "multiply", label: "Multiply" },
  { id: "screen", label: "Screen" },
];

export function makeContent(partial: Partial<Content> & Pick<Content, "kind" | "effect">): Content {
  return {
    color: "#ffb020",
    color2: "#142033",
    speed: 1,
    opacity: 1,
    blend: "normal",
    ...partial,
  };
}

export function defaultContent(kind: SurfaceKind): Content {
  switch (kind) {
    case "window":
      return makeContent({
        kind: "effect",
        effect: "lights",
        color: "#ffe1a8",
        color2: "#1a1408",
        speed: 0.85,
        opacity: 0.95,
        blend: "add",
      });
    case "door":
      return makeContent({
        kind: "effect",
        effect: "chase",
        color: "#ffb020",
        color2: "#ff6a2a",
        speed: 0.9,
        opacity: 1,
        blend: "add",
      });
    case "garage":
      return makeContent({
        kind: "effect",
        effect: "panels",
        color: "#d5deee",
        color2: "#1b2433",
        speed: 0.7,
        opacity: 0.9,
      });
    case "roof":
      return makeContent({
        kind: "effect",
        effect: "roofline",
        color: "#fff1c9",
        color2: "#c9842a",
        speed: 0.8,
        opacity: 1,
        blend: "add",
      });
    case "trim":
      return makeContent({
        kind: "effect",
        effect: "chase",
        color: "#ffe1a8",
        color2: "#ffb020",
        speed: 1.1,
        opacity: 1,
        blend: "add",
      });
    case "custom":
      return makeContent({
        kind: "effect",
        effect: "gradient",
        color: "#5ce1c5",
        color2: "#12362f",
        opacity: 0.85,
      });
    default:
      return makeContent({
        kind: "effect",
        effect: "brick",
        color: "#c4b4a4",
        color2: "#241c16",
        speed: 0.55,
        opacity: 0.82,
      });
  }
}

export function contentForEffect(current: Content, effect: EffectId): Content {
  if (effect === "solid") {
    return { ...current, kind: "color", effect: "solid" };
  }
  if (effect === "gradient") {
    return { ...current, kind: "gradient", effect: "gradient" };
  }
  return { ...current, kind: "effect", effect, mediaId: undefined };
}

export function cloneContent(content: Content): Content {
  if (!content.fit) return { ...content };
  const [a, b, c, d] = content.fit.quad;
  return {
    ...content,
    fit: {
      ...content.fit,
      quad: [
        { x: a.x, y: a.y },
        { x: b.x, y: b.y },
        { x: c.x, y: c.y },
        { x: d.x, y: d.y },
      ],
    },
  };
}
