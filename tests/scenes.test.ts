import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { designShow } from "../lib/design";
import { facadeQuad, rectifyPhoto } from "../lib/facade";
import { applyH, homography, unitQuad } from "../lib/homography";
import { centroid } from "../lib/geometry";
import { defaultContent } from "../lib/content";
import {
  GEOMETRY_LOCK,
  buildPrompt,
  designAiShow,
  paintDemo,
  presetById,
  realignScenes,
} from "../lib/scenes";
import { closestAspect } from "../lib/xai";
import type { Raster } from "../lib/raster";
import type { ScenePlate, Surface } from "../lib/types";

function surface(id: string, kind: Surface["kind"], x: number, y = 0.2, w = 0.12, h = 0.18): Surface {
  return {
    id,
    name: id,
    kind,
    points: [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ],
    content: defaultContent(kind),
  };
}

const surfaces = [
  surface("wall", "wall", 0.08, 0.22, 0.84, 0.7),
  surface("roof", "roof", 0.08, 0.08, 0.84, 0.2),
  surface("w1", "window", 0.16, 0.3, 0.14, 0.16),
  surface("w2", "window", 0.66, 0.3, 0.14, 0.16),
  surface("door", "door", 0.42, 0.55, 0.16, 0.28),
];

function plate(): ScenePlate {
  return {
    mediaId: "med_test",
    mediaKind: "image",
    motion: "kenburns",
    x: 0,
    y: 0,
    scale: 1,
    opacity: 1,
    quad: facadeQuad(surfaces),
    presetId: "haunted",
  };
}

describe("facade fit", () => {
  it("maps the house quad onto the rectified rectangle", () => {
    const quad = facadeQuad(surfaces);
    const H = homography(quad, unitQuad());
    assert.ok(H);
    const tl = applyH(H!, quad[0]);
    const br = applyH(H!, quad[2]);
    assert.ok(Math.hypot(tl.x, tl.y) < 0.03);
    assert.ok(Math.hypot(br.x - 1, br.y - 1) < 0.03);
  });

  it("keeps a marked pixel inside the rectified frame", () => {
    const quad = facadeQuad(surfaces);
    const width = 48;
    const height = 36;
    const data = new Uint8ClampedArray(width * height * 4);
    data.fill(20);
    const mark = (x: number, y: number) => {
      const o = (y * width + x) * 4;
      data[o] = 240;
      data[o + 1] = 20;
      data[o + 2] = 20;
      data[o + 3] = 255;
    };
    for (let y = 16; y <= 18; y++) for (let x = 22; x <= 24; x++) mark(x, y);
    const raster: Raster = { width, height, data };
    const rectified = rectifyPhoto(raster, quad, 48);
    const H = homography(quad, unitQuad());
    assert.ok(H);
    const q = applyH(H!, { x: 23.5 / (width - 1), y: 17.5 / (height - 1) });
    const x = Math.round(q.x * (rectified.width - 1));
    const y = Math.round(q.y * (rectified.height - 1));
    const o = (y * rectified.width + x) * 4;
    assert.ok(rectified.data[o] > 80, `expected the marked pixel to survive the warp, got ${rectified.data[o]}`);
  });
});

describe("ai scenes", () => {
  it("locks the prompt to the existing openings", () => {
    const prompt = buildPrompt(presetById("haunted"), surfaces);
    assert.ok(prompt.includes(GEOMETRY_LOCK));
    assert.match(prompt, /Do not add, remove, or move openings/);
    assert.match(prompt, /w1/);
    assert.match(prompt, /w2/);
    assert.notEqual(prompt.indexOf("child-sized ghost"), prompt.indexOf("candle and a floating skull"));
  });

  it("builds a fitted playlist and gives each window its own glow", () => {
    const scenes = designAiShow(surfaces, presetById("haunted"), plate());
    assert.equal(scenes.length, 3);
    assert.equal(scenes[0].plate?.motion, "kenburns");
    assert.equal(scenes[1].plate?.motion, "parallax");
    assert.equal(scenes[2].plate?.motion, "flicker");
    assert.equal(scenes[0].overrides.w1.kind, "image");
    assert.equal(scenes[0].overrides.w1.mediaId, "med_test");
    assert.equal(scenes[0].overrides.w1.effect, "ghosts");
    assert.notEqual(scenes[0].overrides.w1.color, scenes[0].overrides.w2.color);
    assert.equal(scenes[0].overrides.roof.effect, "strobe");
    assert.ok(scenes[0].overrides.w1.fit);
    assert.equal(scenes[0].overrides.wall.fit?.quad.length, 4);
    const before = JSON.stringify(surfaces.map((item) => item.points));
    assert.equal(JSON.stringify(surfaces.map((item) => item.points)), before);
  });

  it("keeps procedural auto-design, and lays it over a plate when one exists", () => {
    const plain = designShow(surfaces, "halloween");
    assert.equal(plain[0].overrides.w1.kind, "effect");
    assert.equal(plain[0].plate, undefined);
    const fitted = designShow(surfaces, "halloween", plate());
    assert.equal(fitted[0].overrides.w1.kind, "image");
    assert.equal(fitted[0].overrides.w1.effect, "lights");
    assert.equal(fitted[1].overrides.wall.effect, "crack");
    assert.equal(fitted[0].plate?.mediaId, "med_test");
  });

  it("nudges the plate without dropping the per-window colors", () => {
    const scenes = designAiShow(surfaces, presetById("aquarium"), plate());
    const color = scenes[0].overrides.w1.color;
    const moved = realignScenes(scenes, surfaces, { x: 0.04, scale: 1.1 });
    assert.equal(moved[0].plate?.x, 0.04);
    assert.equal(moved[0].plate?.scale, 1.1);
    assert.equal(moved[0].overrides.w1.fit?.x, 0.04);
    assert.equal(moved[0].overrides.w1.color, color);
    assert.equal(moved[1].plate?.motion, "parallax");
  });

  it("paints a window differently from the wall in the demo plate", () => {
    const quad = facadeQuad(surfaces);
    const width = 80;
    const height = 60;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 140;
      data[i + 1] = 140;
      data[i + 2] = 150;
      data[i + 3] = 255;
    }
    const painted = paintDemo({ width, height, data }, surfaces, quad, presetById("haunted"));
    const H = homography(quad, unitQuad());
    assert.ok(H);
    const sample = (point: { x: number; y: number }) => {
      const q = applyH(H!, point);
      const x = Math.max(0, Math.min(painted.width - 1, Math.round(q.x * (painted.width - 1))));
      const y = Math.max(0, Math.min(painted.height - 1, Math.round(q.y * (painted.height - 1))));
      const o = (y * painted.width + x) * 4;
      return [painted.data[o], painted.data[o + 1], painted.data[o + 2]] as const;
    };
    const windowPx = sample(centroid(surfaces[2].points));
    const wallPx = sample({ x: 0.5, y: 0.72 });
    const distance = Math.hypot(windowPx[0] - wallPx[0], windowPx[1] - wallPx[1], windowPx[2] - wallPx[2]);
    assert.ok(distance > 25, `window and wall should differ, distance ${distance}`);
  });
});

describe("aspect", () => {
  it("picks a documented Grok ratio", () => {
    assert.equal(closestAspect(1920, 1080), "16:9");
    assert.equal(closestAspect(1024, 768), "4:3");
  });
});
