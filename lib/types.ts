export type Point = { x: number; y: number };

export type SurfaceKind =
  | "wall"
  | "window"
  | "door"
  | "garage"
  | "roof"
  | "trim"
  | "custom";

export type BlendMode = "normal" | "add" | "multiply" | "screen";

export type EffectId =
  | "solid"
  | "gradient"
  | "sweep"
  | "edge"
  | "chase"
  | "roofline"
  | "lights"
  | "brick"
  | "panels"
  | "crack"
  | "crumble"
  | "melt"
  | "blueprint"
  | "extrude"
  | "fire"
  | "water"
  | "snow"
  | "particles"
  | "ghosts"
  | "holiday"
  | "strobe"
  | "pulse";

export type SceneMotion = "kenburns" | "parallax" | "flicker" | "video";

/** How a full-facade plate is sampled in rectified photo space. */
export type FacadeFit = {
  quad: [Point, Point, Point, Point];
  x: number;
  y: number;
  scale: number;
  /** 0 Ken Burns, 1 parallax, 2 flicker, 3 locked to the clip. */
  motion: number;
  /** Strength of the procedural pass drawn over the plate. */
  overlay: number;
};

export type Content = {
  kind: "color" | "gradient" | "image" | "video" | "effect";
  effect: EffectId;
  color: string;
  color2: string;
  speed: number;
  opacity: number;
  blend: BlendMode;
  mediaId?: string;
  fit?: FacadeFit;
};

/** A generated or imported picture locked to the facade quad. */
export type ScenePlate = {
  mediaId: string;
  mediaKind: "image" | "video";
  motion: SceneMotion;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  quad: [Point, Point, Point, Point];
  presetId?: string;
  prompt?: string;
};

export type Surface = {
  id: string;
  name: string;
  kind: SurfaceKind;
  points: Point[];
  content: Content;
  hidden?: boolean;
};

export type MeshWarp = {
  cols: number;
  rows: number;
  offsets: Point[];
};

/** Photo-space quad (TL, TR, BR, BL) warped onto the projector frame. */
export type Calibration = {
  src: [Point, Point, Point, Point];
  dst: [Point, Point, Point, Point];
  mesh: MeshWarp;
};

export type Scene = {
  id: string;
  name: string;
  /** Seconds this scene holds before the next one. */
  duration: number;
  /** Crossfade length in seconds, taken from the end of the scene. */
  transition: number;
  /** Per-surface content. Missing ids follow the base look on the surface. */
  overrides: Record<string, Content>;
  customized: boolean;
  plate?: ScenePlate;
};

export type CalPreset = {
  id: string;
  name: string;
  calibration: Calibration;
};

export type ProjectData = {
  version: 1;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  surfaces: Surface[];
  backdrop: Content | null;
  calibration: Calibration;
  presets: CalPreset[];
  scenes: Scene[];
  activeSceneId: string;
  /** Last fitted scene plate. Auto-design uses it when it is set. */
  scenePlate?: ScenePlate | null;
};

export type MediaAsset = {
  id: string;
  name: string;
  mime: string;
  blob: Blob;
};

export type ProjectRecord = {
  data: ProjectData;
  photo: Blob;
  media: MediaAsset[];
  thumb?: Blob;
};

export type ProjectSummary = {
  id: string;
  name: string;
  updatedAt: number;
  createdAt: number;
  surfaceCount: number;
  thumb?: Blob;
};

export type Step = "capture" | "map" | "content" | "calibrate" | "show";
