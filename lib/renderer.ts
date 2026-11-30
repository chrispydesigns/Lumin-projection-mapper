import { MARKER_LAYOUT } from "./autocal";
import { bboxOf, centroid, subdivideClosed, triangulate } from "./geometry";
import { applyH, homography, mapPoint, meshActive, unitQuad } from "./homography";
import type { BlendMode, Calibration, Content, Point, SurfaceKind } from "./types";
import { hexToRgb } from "./utils";

export type DrawSurface = {
  id: string;
  kind: SurfaceKind;
  points: Point[];
  content: Content;
};

export type RenderFrame = {
  surfaces: DrawSurface[];
  backdrop: Content | null;
  calibration: Calibration;
  photo: TexImageSource | null;
  media: ReadonlyMap<string, TexImageSource>;
  referenceOpacity: number;
  showGrid: boolean;
  showOutlines: boolean;
  showMarkers: boolean;
  audio: number;
};

const KIND_RGB: Record<SurfaceKind, [number, number, number]> = {
  wall: [0.56, 0.64, 1],
  window: [0.49, 0.78, 1],
  door: [1, 0.69, 0.13],
  garage: [0.84, 0.77, 0.64],
  roof: [1, 0.48, 0.4],
  trim: [1, 0.88, 0.66],
  custom: [0.36, 0.88, 0.77],
};

const VERT = `
attribute vec2 aPos;
attribute vec2 aUv;
uniform vec2 uResolution;
varying vec2 vUv;
void main() {
  vec2 clip = (aPos / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  gl_Position = vec4(clip, 0.0, 1.0);
  vUv = aUv;
}
`;

const EFFECT = `
precision mediump float;
uniform float uMode;
uniform float uTime;
uniform float uAudio;
uniform vec3 uColor;
uniform vec3 uColor2;
uniform float uSpeed;
uniform float uOpacity;
uniform vec4 uBox;
uniform float uSeed;
uniform float uCount;
uniform vec4 uAlign;
uniform sampler2D uTex;
varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  float t = uTime * max(0.05, uSpeed);
  float audio = clamp(uAudio, 0.0, 1.0);
  if (uMode > 21.5 && uMode < 22.5) {
    float ribbon = pow(clamp(1.0 - abs(vUv.x), 0.0, 1.0), 1.15);
    float head = fract(vUv.y * 2.0 - t * 0.33);
    float spark = smoothstep(0.0, 0.02, head) * smoothstep(0.18, 0.02, head);
    float tail = smoothstep(0.5, 0.0, head);
    vec3 col = uColor * (spark * 1.35) + uColor2 * tail * 0.4;
    gl_FragColor = vec4(col, ribbon * clamp(spark + tail * 0.4, 0.0, 1.0) * uOpacity * (1.0 + audio * 0.35));
    return;
  }
  if (uMode > 22.5 && uMode < 23.5) {
    float ribbon = pow(clamp(1.0 - abs(vUv.x), 0.0, 1.0), 1.45);
    float bulb = smoothstep(0.2, 0.02, abs(fract(vUv.y * 16.0 - t * 0.42) - 0.5));
    float tw = 0.65 + 0.35 * sin(t * 2.4 + vUv.y * 28.0 + audio * 4.0);
    gl_FragColor = vec4(mix(uColor2, uColor, bulb) * tw, ribbon * (0.18 + bulb) * uOpacity);
    return;
  }
  if (uMode > 23.5 && uMode < 24.5) {
    vec2 ruv = vUv;
    float motion = uAlign.w;
    float sc = max(0.25, uAlign.z);
    float zoom = 1.0;
    vec2 drift = vec2(0.0);
    float flick = 1.0;
    float tt = uTime * max(0.05, uSpeed);
    if (motion < 0.5) {
      zoom = 1.0 + 0.055 * sin(tt * 0.33);
      drift = vec2(0.016 * sin(tt * 0.21), 0.01 * cos(tt * 0.17));
    } else if (motion < 1.5) {
      float depth = clamp(uSeed, 0.0, 1.0);
      drift = vec2(0.02 * sin(tt * 0.45) * depth, 0.008 * cos(tt * 0.28) * depth);
      zoom = 1.02;
    } else if (motion < 2.5) {
      flick = 0.78 + 0.22 * abs(sin(tt * 6.0 + uSeed * 4.0));
    }
    ruv = (ruv - 0.5) / (sc * zoom) + 0.5 - vec2(uAlign.x, uAlign.y) + drift;
    vec4 plate = texture2D(uTex, vec2(ruv.x, 1.0 - ruv.y));
    float inside = step(0.0, ruv.x) * step(ruv.x, 1.0) * step(0.0, ruv.y) * step(ruv.y, 1.0);
    gl_FragColor = vec4(plate.rgb, plate.a * uOpacity * flick * inside);
    return;
  }
  vec2 photo = vUv;
  vec2 span = max(uBox.zw - uBox.xy, vec2(0.0001));
  vec2 uv = (photo - uBox.xy) / span;
  uv.y = 1.0 - uv.y;
  vec3 col = uColor;
  float alpha = 1.0;

  if (uMode < 0.5) {
    col = uColor;
  } else if (uMode < 1.5) {
    float g = clamp(uv.y + 0.08 * sin(uv.x * 6.0 + t), 0.0, 1.0);
    col = mix(uColor, uColor2, g);
  } else if (uMode < 2.5) {
    float band = fract(uv.x * 0.55 - t * 0.16);
    float light = smoothstep(0.0, 0.03, band) * smoothstep(0.28, 0.05, band);
    col = mix(uColor2, uColor, light) + uColor * light * (0.35 + audio);
  } else if (uMode < 3.5) {
    float y = 1.0 - uv.y;
    float n = noise(vec2(uv.x * 4.0, y * 2.4 - t * 1.3));
    n += 0.45 * noise(vec2(uv.x * 9.0, y * 5.0 - t * 2.1));
    float flame = smoothstep(0.25, 0.9, n * (0.45 + y));
    flame *= smoothstep(0.0, 0.08, uv.x) * smoothstep(1.0, 0.92, uv.x);
    col = mix(vec3(0.35, 0.02, 0.0), uColor, clamp(flame, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.86, 0.45), pow(flame, 2.0));
    col *= 1.0 + audio;
    alpha = clamp(flame * 1.25, 0.0, 1.0);
  } else if (uMode < 4.5) {
    float w = sin(uv.x * 14.0 + t * 2.0) * 0.55 + sin(uv.y * 9.0 - t * 1.3) * 0.45;
    float c = 0.5 + 0.5 * w;
    col = mix(uColor2, uColor, c) + vec3(0.05, 0.12, 0.16) * pow(c, 3.0);
  } else if (uMode < 5.5) {
    col = mix(uColor2, uColor, uv.y) * 0.28;
    float snow = 0.0;
    for (int layer = 0; layer < 3; layer++) {
      float fi = float(layer);
      vec2 p = uv * vec2(7.0 + fi * 3.0, 4.0);
      p.y += t * (0.22 + fi * 0.1);
      p.x += sin(p.y * 1.6 + fi) * 0.1;
      vec2 cell = fract(p) - 0.5;
      float id = hash(floor(p));
      snow += smoothstep(0.075, 0.02, length(cell)) * (0.4 + id * 0.6);
    }
    col += vec3(0.85, 0.93, 1.0) * snow;
    alpha = clamp(0.22 + snow, 0.0, 1.0);
  } else if (uMode < 6.5) {
    col = uColor2 * 0.12;
    float embers = 0.0;
    for (int layer = 0; layer < 3; layer++) {
      float fi = float(layer);
      vec2 p = uv * vec2(6.0 + fi * 2.0, 5.0);
      p.y -= t * (0.18 + fi * 0.12);
      p.x += sin(p.y * 2.0 + t + fi) * 0.07;
      float id = hash(floor(p));
      embers += smoothstep(0.055, 0.0, length(fract(p) - 0.5)) * step(0.55, id);
    }
    col += uColor * embers * (1.3 + audio * 2.0);
    alpha = clamp(embers * 1.5, 0.0, 1.0);
  } else if (uMode < 7.5) {
    vec2 c = vec2(0.5 + sin(t * 0.55) * 0.08, 0.58);
    float body = smoothstep(0.2, 0.07, length((uv - c) * vec2(1.15, 0.7)));
    float head = smoothstep(0.085, 0.03, length((uv - vec2(c.x, c.y - 0.15)) * vec2(1.35, 1.5)));
    float figure = max(body, head);
    float eyes = smoothstep(0.016, 0.005, length(uv - vec2(c.x - 0.035, c.y - 0.16)));
    eyes += smoothstep(0.016, 0.005, length(uv - vec2(c.x + 0.035, c.y - 0.16)));
    float flick = 0.75 + 0.25 * sin(t * 3.0 + uv.y * 10.0);
    col = uColor * figure * flick + vec3(1.0) * eyes;
    float g2 = smoothstep(0.11, 0.03, length((uv - vec2(0.28, 0.66 + sin(t * 0.4) * 0.03)) * vec2(1.4, 0.85)));
    col += uColor2 * g2;
    alpha = clamp(figure * flick * 0.9 + g2 * 0.55 + eyes, 0.0, 1.0);
  } else if (uMode < 8.5) {
    col = mix(vec3(0.02, 0.07, 0.03), uColor2, uv.y) * 0.45;
    vec2 p = uv * vec2(9.0, 6.0);
    vec2 id = floor(p);
    vec2 cell = fract(p) - 0.5;
    float n = hash(id);
    float tw = 0.4 + 0.6 * abs(sin(t * (1.4 + n * 3.0) + n * 20.0));
    float bulb = smoothstep(0.11, 0.02, length(cell));
    vec3 bulbCol = mix(vec3(0.95, 0.12, 0.14), vec3(0.15, 0.8, 0.28), step(0.5, hash(id + 2.0)));
    bulbCol = mix(bulbCol, vec3(1.0, 0.84, 0.35), step(0.82, n));
    col += bulbCol * bulb * tw * (1.0 + audio);
    alpha = clamp(0.18 + bulb * tw, 0.0, 1.0);
  } else if (uMode < 9.5) {
    float s = step(0.52, fract(t * 1.7));
    col = mix(uColor2, uColor, s);
    alpha = mix(0.12, 1.0, s);
  } else if (uMode < 10.5) {
    float p = pow(0.5 + 0.5 * sin(t * 3.0), 1.5);
    col = mix(uColor2, uColor, p) * (1.0 + audio * 1.4);
    alpha = 0.3 + 0.7 * p;
  } else if (uMode < 11.5) {
    vec4 tex = texture2D(uTex, uv);
    col = tex.rgb;
    alpha = tex.a;
  } else if (uMode < 12.5) {
    vec2 p = photo * vec2(18.0, 11.0);
    p.x += mod(floor(p.y), 2.0) * 0.5;
    vec2 cell = fract(p);
    float brick = step(0.08, cell.x) * step(0.14, cell.y);
    float shade = 0.7 + 0.3 * hash(floor(p));
    float build = smoothstep(0.0, 0.05, clamp(t * 0.28, 0.0, 1.2) - photo.y);
    col = mix(uColor2, uColor * shade, brick);
    alpha = build;
  } else if (uMode < 13.5) {
    vec2 p = photo * vec2(5.0, 3.4);
    vec2 id = floor(p);
    vec2 cell = fract(p);
    float sheet = step(0.06, cell.x) * step(0.08, cell.y);
    float order = hash(id);
    float build = smoothstep(0.0, 0.04, clamp(t * 0.4, 0.0, 1.35) - order);
    col = mix(uColor2, uColor, 0.45 + 0.55 * hash(id + 2.0));
    alpha = sheet * build;
  } else if (uMode < 14.5) {
    float n = noise(photo * vec2(6.5, 4.5));
    float crack = smoothstep(0.028, 0.0, abs(n - 0.46));
    crack = max(crack, smoothstep(0.016, 0.0, abs(noise(photo * vec2(16.0, 2.4) + 3.0) - 0.52)) * 0.75);
    float grow = clamp(t * 0.35 - photo.y * 0.15, 0.0, 1.0);
    col = mix(uColor2, uColor, crack);
    alpha = 0.28 + crack * grow;
  } else if (uMode < 15.5) {
    float n = noise(photo * 9.0);
    float front = fract(t * 0.09);
    float eaten = smoothstep(front - 0.08, front + 0.03, photo.y + (n - 0.5) * 0.1);
    col = mix(uColor, uColor2, n);
    alpha = 1.0 - eaten;
  } else if (uMode < 16.5) {
    float drip = noise(vec2(photo.x * 14.0, 1.7));
    float sag = drip * clamp(t * 0.12, 0.0, 0.22);
    float body = smoothstep(0.0, 0.05, 1.05 - (photo.y - sag));
    float bead = smoothstep(0.08, 0.0, abs(fract(photo.x * 11.0) - 0.5));
    col = mix(uColor2, uColor, clamp(photo.y + sag, 0.0, 1.0));
    col += uColor * bead * sag * 6.0;
    alpha = body;
  } else if (uMode < 17.5) {
    float gx = step(0.93, fract(photo.x * 26.0));
    float gy = step(0.93, fract(photo.y * 16.0));
    float sweep = smoothstep(0.02, 0.0, abs(fract(photo.x + photo.y * 0.35 - t * 0.12) - 0.5));
    col = uColor * (0.18 + gx + gy) + uColor2 * sweep;
    alpha = 0.3 + (gx + gy) * 0.45 + sweep * 0.25;
  } else if (uMode < 18.5) {
    float count = max(uCount, 1.0);
    float turn = step((uSeed + 0.15) / count, fract(t * 0.16));
    float flick = 0.78 + 0.22 * sin(t * (1.6 + uSeed * 0.35) + uSeed * 2.1);
    col = mix(uColor2, uColor, turn) * flick * (1.0 + audio * 0.5);
    alpha = 0.12 + 0.88 * turn;
  } else {
    vec4 tex = texture2D(uTex, uv);
    col = tex.rgb;
    alpha = tex.a;
  }

  gl_FragColor = vec4(col, alpha * uOpacity);
}
`;

const SOLID = `
precision mediump float;
uniform vec4 uColor;
uniform float uGlow;
varying vec2 vUv;
void main() {
  float a = uColor.a;
  if (uGlow > 0.5) a *= pow(clamp(1.0 - abs(vUv.x), 0.0, 1.0), 1.25);
  gl_FragColor = vec4(uColor.rgb, a);
}
`;

const PHOTO_PATTERNS = new Set<Content["effect"]>(["brick", "panels", "crack", "crumble", "melt", "blueprint"]);

function isFacadePlate(content: Content): boolean {
  return Boolean(content.fit && (content.kind === "image" || content.kind === "video"));
}

function depthOf(kind: SurfaceKind): number {
  switch (kind) {
    case "window":
      return 1;
    case "door":
      return 0.75;
    case "trim":
      return 0.55;
    case "roof":
      return 0.4;
    case "garage":
      return 0.3;
    default:
      return 0.12;
  }
}

function mediaReady(source: TexImageSource | null | undefined): boolean {
  if (!source) return false;
  if (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement) return source.complete && source.naturalWidth > 0;
  if (typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement) return source.readyState >= 2;
  return true;
}

function modeOf(content: Content): number {
  if (content.fit && (content.kind === "image" || content.kind === "video")) return 24;
  if (content.kind === "image" || content.kind === "video") return 11;
  switch (content.effect) {
    case "gradient":
      return 1;
    case "sweep":
      return 2;
    case "fire":
      return 3;
    case "water":
      return 4;
    case "snow":
      return 5;
    case "particles":
      return 6;
    case "ghosts":
      return 7;
    case "holiday":
      return 8;
    case "strobe":
      return 9;
    case "pulse":
      return 10;
    case "brick":
      return 12;
    case "panels":
      return 13;
    case "crack":
      return 14;
    case "crumble":
      return 15;
    case "melt":
      return 16;
    case "blueprint":
      return 17;
    case "lights":
      return 18;
    default:
      return 0;
  }
}

function baseId(id: string) {
  return id.replace(/:[ab]$/, "");
}

function indexByKind(surfaces: DrawSurface[]) {
  const unique = new Map<string, DrawSurface>();
  for (const surface of surfaces) unique.set(baseId(surface.id), surface);
  const byKind = new Map<SurfaceKind, DrawSurface[]>();
  for (const surface of unique.values()) {
    const list = byKind.get(surface.kind) ?? [];
    list.push(surface);
    byKind.set(surface.kind, list);
  }
  const out = new Map<string, { index: number; count: number }>();
  for (const list of byKind.values()) {
    list.sort((a, b) => {
      const ca = centroid(a.points);
      const cb = centroid(b.points);
      return ca.y - cb.y || ca.x - cb.x;
    });
    list.forEach((surface, index) => out.set(baseId(surface.id), { index, count: list.length }));
  }
  return out;
}

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Could not create a shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || "Shader failed";
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function program(gl: WebGLRenderingContext, fragment: string) {
  const prog = gl.createProgram();
  if (!prog) throw new Error("Could not create a program");
  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragment);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.bindAttribLocation(prog, 0, "aPos");
  gl.bindAttribLocation(prog, 1, "aUv");
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(prog) || "Program failed");
  }
  return prog;
}

export class ProjectorRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext;
  private effect: WebGLProgram;
  private solid: WebGLProgram;
  private posBuffer: WebGLBuffer;
  private uvBuffer: WebGLBuffer;
  private textures = new WeakMap<TexImageSource, WebGLTexture>();
  private white: WebGLTexture;
  private width = 2;
  private height = 2;
  private start = 0;
  error: string | null = null;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: true,
      depth: false,
      stencil: true,
      premultipliedAlpha: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL is not available on this device");
    this.canvas = canvas;
    this.gl = gl;
    this.effect = program(gl, EFFECT);
    this.solid = program(gl, SOLID);
    const pos = gl.createBuffer();
    const uv = gl.createBuffer();
    const white = gl.createTexture();
    if (!pos || !uv || !white) throw new Error("Could not allocate GL buffers");
    this.posBuffer = pos;
    this.uvBuffer = uv;
    this.white = white;
    gl.bindTexture(gl.TEXTURE_2D, white);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    this.start = performance.now();
  }

  resize(cssWidth: number, cssHeight: number) {
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 1.5);
    let width = Math.max(2, Math.round(cssWidth * dpr));
    let height = Math.max(2, Math.round(cssHeight * dpr));
    const long = Math.max(width, height);
    if (long > 1280) {
      const scale = 1280 / long;
      width = Math.max(2, Math.round(width * scale));
      height = Math.max(2, Math.round(height * scale));
    }
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.width = width;
    this.height = height;
  }

  render(frame: RenderFrame) {
    const gl = this.gl;
    const width = this.width;
    const height = this.height;
    const time = (performance.now() - this.start) / 1000;
    gl.viewport(0, 0, width, height);
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.disable(gl.STENCIL_TEST);

    if (frame.referenceOpacity > 0.01 && frame.photo) {
      this.drawWarpedPhoto(frame.photo, frame.calibration, frame.referenceOpacity, time);
    }
    if (frame.backdrop && frame.backdrop.opacity > 0.01) {
      this.drawContent(unitSquare(), frame.backdrop, frame.calibration, frame, time, false);
    }
    const ordered = [...frame.surfaces].sort((a, b) => order(a.kind) - order(b.kind));
    const seeds = indexByKind(ordered);
    for (const surface of ordered) {
      if (surface.points.length < 3 || surface.content.opacity <= 0.001) continue;
      const fx = surface.content.effect;
      const seed = seeds.get(baseId(surface.id)) ?? { index: 0, count: 1 };
      if (isFacadePlate(surface.content)) {
        this.drawFacade(surface, frame, time, seed.index, seed.count);
        continue;
      }
      if (fx === "extrude") {
        this.drawExtrusion(surface.points, surface.content, frame.calibration, time, frame.audio);
        continue;
      }
      if (fx === "edge") continue;
      const fill =
        fx === "chase" || fx === "roofline"
          ? { ...surface.content, kind: "color" as const, effect: "solid" as const, opacity: surface.content.opacity * 0.2 }
          : surface.content;
      this.drawContent(surface.points, fill, frame.calibration, frame, time, true, seed.index, seed.count);
    }
    if (frame.showOutlines) {
      for (const surface of ordered) {
        if (surface.points.length < 2) continue;
        const [r, g, b] = KIND_RGB[surface.kind];
        this.strokePolygon(surface.points, frame.calibration, r, g, b, 0.95, Math.max(3, Math.min(width, height) * 0.008));
      }
    }
    for (const surface of ordered) {
      if (surface.points.length < 2) continue;
      const fx = surface.content.effect;
      if (fx === "chase" || fx === "roofline") {
        const widthPx = Math.max(5, Math.min(width, height) * (fx === "roofline" ? 0.014 : 0.018));
        this.strokeAlong(surface.points, frame.calibration, surface.content, fx === "chase" ? 22 : 23, time, frame.audio, widthPx);
      } else if (fx === "edge" || fx === "blueprint") {
        const [r, g, b] = fx === "blueprint" ? [0.45, 0.82, 1] : hexToRgb(surface.content.color);
        const widthPx = Math.max(3, Math.min(width, height) * (fx === "blueprint" ? 0.006 : 0.012));
        this.strokePolygon(surface.points, frame.calibration, r, g, b, surface.content.opacity, widthPx * 2.2);
        if (fx === "edge") this.strokePolygon(surface.points, frame.calibration, 1, 0.96, 0.9, surface.content.opacity, widthPx * 0.65);
      }
    }
    if (frame.showGrid) this.drawGrid();
    if (frame.showMarkers) this.drawMarkers();
  }

  dispose() {
    const gl = this.gl;
    gl.deleteProgram(this.effect);
    gl.deleteProgram(this.solid);
    gl.deleteBuffer(this.posBuffer);
    gl.deleteBuffer(this.uvBuffer);
    gl.deleteTexture(this.white);
  }

  private textureFor(source: TexImageSource | null): WebGLTexture {
    const gl = this.gl;
    if (!source) return this.white;
    if (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement && (!source.complete || source.naturalWidth === 0)) {
      return this.white;
    }
    let texture = this.textures.get(source);
    const video = typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement ? source : null;
    if (!texture) {
      const created = gl.createTexture();
      if (!created) return this.white;
      texture = created;
      this.textures.set(source, texture);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    } else if (!video) {
      return texture;
    }
    if (video && video.readyState < 2) return texture;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch {
      return this.white;
    }
    return texture;
  }

  private drawWarpedPhoto(photo: TexImageSource, cal: Calibration, opacity: number, time: number) {
    const cols = 12;
    const rows = 8;
    const verts: Point[] = [];
    const uvs: number[] = [];
    const positions: number[] = [];
    for (let y = 0; y <= rows; y++) {
      for (let x = 0; x <= cols; x++) {
        const u = x / cols;
        const v = y / rows;
        verts.push(mapPoint({ x: u, y: v }, cal));
      }
    }
    const stride = cols + 1;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * stride + x;
        const quad = [verts[i], verts[i + 1], verts[i + stride + 1], verts[i], verts[i + stride + 1], verts[i + stride]];
        const uv = [
          [x / cols, y / rows],
          [(x + 1) / cols, y / rows],
          [(x + 1) / cols, (y + 1) / rows],
          [x / cols, y / rows],
          [(x + 1) / cols, (y + 1) / rows],
          [x / cols, (y + 1) / rows],
        ];
        for (let k = 0; k < 6; k++) {
          positions.push(quad[k].x * this.width, quad[k].y * this.height);
          uvs.push(uv[k][0], 1 - uv[k][1]);
        }
      }
    }
    this.paint(this.effect, positions, uvs, {
      mode: 11,
      color: [1, 1, 1],
      color2: [1, 1, 1],
      speed: 1,
      opacity,
      time,
      audio: 0,
      texture: this.textureFor(photo),
      blend: "normal",
    });
  }

  private drawFacade(surface: DrawSurface, frame: RenderFrame, time: number, index: number, count: number) {
    const content = surface.content;
    const media = content.mediaId ? frame.media.get(content.mediaId) ?? null : null;
    const fx = content.effect;
    const overlay: Content = {
      ...content,
      kind: "effect",
      fit: undefined,
      mediaId: undefined,
      blend: "add",
      opacity: content.fit?.overlay ?? 0.4,
    };
    if (!mediaReady(media)) {
      this.drawContent(surface.points, { ...overlay, opacity: Math.max(content.opacity, 0.8), blend: content.blend }, frame.calibration, frame, time, true, index, count);
      return;
    }
    this.drawContent(
      surface.points,
      { ...content, blend: "normal" },
      frame.calibration,
      frame,
      time,
      true,
      depthOf(surface.kind),
      1,
    );
    if ((overlay.opacity ?? 0) <= 0.02 || fx === "solid" || fx === "chase" || fx === "roofline" || fx === "edge") {
      if (fx === "extrude") this.drawExtrusion(surface.points, { ...content, opacity: overlay.opacity }, frame.calibration, time, frame.audio);
      return;
    }
    this.drawContent(surface.points, overlay, frame.calibration, frame, time, true, index, count);
  }

  private drawContent(
    photoPoints: Point[],
    content: Content,
    cal: Calibration,
    frame: RenderFrame,
    time: number,
    masked: boolean,
    seed = 0,
    count = 1,
    pixelOffset: Point = { x: 0, y: 0 },
  ) {
    const box = bboxOf(photoPoints);
    const fitted = Boolean(content.fit && (content.kind === "image" || content.kind === "video"));
    const plateH = fitted && content.fit ? homography(content.fit.quad, unitQuad()) : null;
    const patterned = PHOTO_PATTERNS.has(content.effect) && photoPoints.length <= 28;
    const source = plateH || patterned || meshActive(cal.mesh) ? subdivideClosed(photoPoints, 0.07) : photoPoints;
    const tris = triangulate(source);
    if (tris.length < 3) return;
    const positions: number[] = [];
    const uvs: number[] = [];
    for (let i = 0; i < tris.length; i++) {
      const photo = tris[i];
      const mapped = mapPoint(photo, cal);
      positions.push(mapped.x * this.width + pixelOffset.x, mapped.y * this.height + pixelOffset.y);
      const uv = plateH ? applyH(plateH, photo) : photo;
      uvs.push(uv.x, uv.y);
    }
    const media = content.mediaId ? frame.media.get(content.mediaId) ?? null : null;
    const texture = content.kind === "image" || content.kind === "video" ? this.textureFor(media) : this.white;
    const paint = () =>
      this.paint(this.effect, positions, uvs, {
        mode: plateH ? 24 : modeOf(content.fit ? { ...content, fit: undefined } : content),
        color: hexToRgb(content.color),
        color2: hexToRgb(content.color2),
        speed: content.speed,
        opacity: content.opacity,
        time,
        audio: frame.audio,
        texture,
        blend: content.blend,
        box: [box.minX, box.minY, box.maxX, box.maxY],
        seed,
        count,
        align: content.fit ? [content.fit.x, content.fit.y, content.fit.scale || 1, content.fit.motion] : undefined,
      });
    if (!masked) {
      paint();
      return;
    }
    const gl = this.gl;
    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    gl.stencilFunc(gl.ALWAYS, 1, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.colorMask(false, false, false, false);
    this.paint(this.solid, positions, uvs, {
      mode: 0,
      color: [0, 0, 0],
      color2: [0, 0, 0],
      speed: 1,
      opacity: 0,
      time,
      audio: 0,
      texture: this.white,
      blend: "normal",
      solid: [0, 0, 0, 0],
    });
    gl.colorMask(true, true, true, true);
    gl.stencilFunc(gl.EQUAL, 1, 0xff);
    gl.stencilMask(0x00);
    paint();
    gl.stencilMask(0xff);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.disable(gl.STENCIL_TEST);
  }

  private strokePolygon(
    photoPoints: Point[],
    cal: Calibration,
    r: number,
    g: number,
    b: number,
    alpha: number,
    widthPx: number,
  ) {
    const pts = photoPoints.map((point) => {
      const mapped = mapPoint(point, cal);
      return { x: mapped.x * this.width, y: mapped.y * this.height };
    });
    const positions: number[] = [];
    const uvs: number[] = [];
    const count = pts.length;
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % count];
      const dx = c.x - a.x;
      const dy = c.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * (widthPx / 2);
      const ny = (dx / len) * (widthPx / 2);
      const v = [
        { x: a.x + nx, y: a.y + ny, s: 1 },
        { x: a.x - nx, y: a.y - ny, s: -1 },
        { x: c.x - nx, y: c.y - ny, s: -1 },
        { x: a.x + nx, y: a.y + ny, s: 1 },
        { x: c.x - nx, y: c.y - ny, s: -1 },
        { x: c.x + nx, y: c.y + ny, s: 1 },
      ];
      for (const vert of v) {
        positions.push(vert.x, vert.y);
        uvs.push(vert.s, 0);
      }
    }
    this.paint(this.solid, positions, uvs, {
      mode: 0,
      color: [r, g, b],
      color2: [r, g, b],
      speed: 1,
      opacity: alpha,
      time: 0,
      audio: 0,
      texture: this.white,
      blend: "add",
      solid: [r, g, b, alpha],
      glow: 1,
    });
  }

  private strokeAlong(
    photoPoints: Point[],
    cal: Calibration,
    content: Content,
    mode: 22 | 23,
    time: number,
    audio: number,
    widthPx: number,
  ) {
    const pts = photoPoints.map((point) => {
      const mapped = mapPoint(point, cal);
      return { x: mapped.x * this.width, y: mapped.y * this.height };
    });
    const lengths: number[] = [];
    let total = 0;
    for (let i = 0; i < pts.length; i++) {
      const len = Math.hypot(pts[(i + 1) % pts.length].x - pts[i].x, pts[(i + 1) % pts.length].y - pts[i].y) || 1;
      lengths.push(len);
      total += len;
    }
    const positions: number[] = [];
    const uvs: number[] = [];
    let walked = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % pts.length];
      const len = lengths[i];
      const a0 = walked / total;
      walked += len;
      const a1 = walked / total;
      const dx = c.x - a.x;
      const dy = c.y - a.y;
      const nx = (-dy / len) * (widthPx / 2);
      const ny = (dx / len) * (widthPx / 2);
      const quad = [
        { x: a.x + nx, y: a.y + ny, s: 1, along: a0 },
        { x: a.x - nx, y: a.y - ny, s: -1, along: a0 },
        { x: c.x - nx, y: c.y - ny, s: -1, along: a1 },
        { x: a.x + nx, y: a.y + ny, s: 1, along: a0 },
        { x: c.x - nx, y: c.y - ny, s: -1, along: a1 },
        { x: c.x + nx, y: c.y + ny, s: 1, along: a1 },
      ];
      for (const vert of quad) {
        positions.push(vert.x, vert.y);
        uvs.push(vert.s, vert.along);
      }
    }
    this.paint(this.effect, positions, uvs, {
      mode,
      color: hexToRgb(content.color),
      color2: hexToRgb(content.color2),
      speed: content.speed,
      opacity: content.opacity,
      time,
      audio,
      texture: this.white,
      blend: content.blend === "multiply" ? "add" : content.blend,
      box: [0, 0, 1, 1],
      seed: 0,
      count: 1,
    });
  }

  private drawExtrusion(photoPoints: Point[], content: Content, cal: Calibration, time: number, audio: number) {
    const depth = Math.min(this.width, this.height) * (0.012 + 0.01 * Math.abs(Math.sin(time * Math.max(0.25, content.speed))));
    const pts = photoPoints.map((point) => {
      const mapped = mapPoint(point, cal);
      return { x: mapped.x * this.width, y: mapped.y * this.height };
    });
    const ox = depth * 0.55;
    const oy = depth * 0.82;
    const [r, g, b] = hexToRgb(content.color);
    const positions: number[] = [];
    const uvs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % pts.length];
      const quad = [
        a,
        { x: a.x + ox, y: a.y + oy },
        { x: c.x + ox, y: c.y + oy },
        a,
        { x: c.x + ox, y: c.y + oy },
        c,
      ];
      for (const vert of quad) {
        positions.push(vert.x, vert.y);
        uvs.push(0, 0);
      }
    }
    this.paint(this.solid, positions, uvs, {
      mode: 0,
      color: [r, g, b],
      color2: [r, g, b],
      speed: 1,
      opacity: content.opacity,
      time,
      audio,
      texture: this.white,
      blend: "normal",
      solid: [r * 0.22, g * 0.16, b * 0.12, content.opacity],
    });
    this.drawContent(
      photoPoints,
      { ...content, kind: "color", effect: "solid" },
      cal,
      { surfaces: [], backdrop: null, calibration: cal, photo: null, media: new Map(), referenceOpacity: 0, showGrid: false, showOutlines: false, showMarkers: false, audio },
      time,
      true,
      0,
      1,
      { x: ox, y: oy },
    );
  }

  private drawGrid() {
    const w = this.width;
    const h = this.height;
    const steps = 10;
    const positions: number[] = [];
    const uvs: number[] = [];
    const pushLine = (x0: number, y0: number, x1: number, y1: number, thickness: number) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * (thickness / 2);
      const ny = (dx / len) * (thickness / 2);
      const v = [x0 + nx, y0 + ny, x0 - nx, y0 - ny, x1 - nx, y1 - ny, x0 + nx, y0 + ny, x1 - nx, y1 - ny, x1 + nx, y1 + ny];
      positions.push(...v);
      for (let i = 0; i < 6; i++) uvs.push(0, 0);
    };
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const strong = i === 0 || i === steps || i === steps / 2;
      pushLine(0, t * h, w, t * h, strong ? 2 : 1);
      pushLine(t * w, 0, t * w, h, strong ? 2 : 1);
    }
    this.paint(this.solid, positions, uvs, {
      mode: 0,
      color: [1, 1, 1],
      color2: [1, 1, 1],
      speed: 1,
      opacity: 0.35,
      time: 0,
      audio: 0,
      texture: this.white,
      blend: "add",
      solid: [1, 1, 1, 0.28],
    });
  }

  private drawMarkers() {
    const w = this.width;
    const h = this.height;
    const radius = Math.min(w, h) * 0.035;
    const colors: Record<string, [number, number, number]> = {
      red: [1, 0.16, 0.14],
      green: [0.15, 1, 0.35],
      blue: [0.25, 0.48, 1],
      yellow: [1, 0.92, 0.2],
    };
    for (const marker of MARKER_LAYOUT) {
      const cx = marker.x * w;
      const cy = marker.y * h;
      const positions: number[] = [];
      const uvs: number[] = [];
      const segments = 20;
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2;
        const a1 = ((i + 1) / segments) * Math.PI * 2;
        positions.push(cx, cy, cx + Math.cos(a0) * radius, cy + Math.sin(a0) * radius, cx + Math.cos(a1) * radius, cy + Math.sin(a1) * radius);
        uvs.push(0, 0, 0, 0, 0, 0);
      }
      const [r, g, b] = colors[marker.color];
      this.paint(this.solid, positions, uvs, {
        mode: 0,
        color: [r, g, b],
        color2: [r, g, b],
        speed: 1,
        opacity: 1,
        time: 0,
        audio: 0,
        texture: this.white,
        blend: "normal",
        solid: [r, g, b, 1],
      });
    }
  }

  private paint(
    prog: WebGLProgram,
    positions: number[],
    uvs: number[],
    opts: {
      mode: number;
      color: [number, number, number];
      color2: [number, number, number];
      speed: number;
      opacity: number;
      time: number;
      audio: number;
      texture: WebGLTexture;
      blend: BlendMode;
      solid?: [number, number, number, number];
      glow?: number;
      box?: [number, number, number, number];
      seed?: number;
      count?: number;
      align?: [number, number, number, number];
    },
  ) {
    if (positions.length < 6) return;
    const gl = this.gl;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(gl.getUniformLocation(prog, "uResolution"), this.width, this.height);
    if (prog === this.effect) {
      gl.uniform1f(gl.getUniformLocation(prog, "uMode"), opts.mode);
      gl.uniform1f(gl.getUniformLocation(prog, "uTime"), opts.time);
      gl.uniform1f(gl.getUniformLocation(prog, "uAudio"), opts.audio);
      gl.uniform3f(gl.getUniformLocation(prog, "uColor"), opts.color[0], opts.color[1], opts.color[2]);
      gl.uniform3f(gl.getUniformLocation(prog, "uColor2"), opts.color2[0], opts.color2[1], opts.color2[2]);
      gl.uniform1f(gl.getUniformLocation(prog, "uSpeed"), opts.speed);
      gl.uniform1f(gl.getUniformLocation(prog, "uOpacity"), opts.opacity);
      const box = opts.box ?? [0, 0, 1, 1];
      gl.uniform4f(gl.getUniformLocation(prog, "uBox"), box[0], box[1], box[2], box[3]);
      gl.uniform1f(gl.getUniformLocation(prog, "uSeed"), opts.seed ?? 0);
      gl.uniform1f(gl.getUniformLocation(prog, "uCount"), opts.count ?? 1);
      const align = opts.align ?? [0, 0, 1, 3];
      gl.uniform4f(gl.getUniformLocation(prog, "uAlign"), align[0], align[1], align[2], align[3]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, opts.texture);
      gl.uniform1i(gl.getUniformLocation(prog, "uTex"), 0);
    } else if (opts.solid) {
      gl.uniform4f(gl.getUniformLocation(prog, "uColor"), opts.solid[0], opts.solid[1], opts.solid[2], opts.solid[3]);
      gl.uniform1f(gl.getUniformLocation(prog, "uGlow"), opts.glow ?? 0);
    }
    gl.enable(gl.BLEND);
    if (opts.blend === "add") gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    else if (opts.blend === "multiply") gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
    else if (opts.blend === "screen") gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, positions.length / 2);
  }
}

function unitSquare(): Point[] {
  return [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
}

function order(kind: SurfaceKind): number {
  switch (kind) {
    case "wall":
      return 0;
    case "roof":
      return 1;
    case "garage":
      return 2;
    case "door":
      return 3;
    case "custom":
      return 4;
    case "window":
      return 5;
    default:
      return 6;
  }
}
