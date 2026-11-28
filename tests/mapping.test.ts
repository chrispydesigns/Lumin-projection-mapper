import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { decode } from "jpeg-js";
import sharp from "sharp";
import { signedArea, triangulate } from "../lib/geometry";
import {
  applyH,
  defaultCalibration,
  homography,
  invert3,
  rotateCalibration,
  scaleCalibration,
  translateCalibration,
} from "../lib/homography";
import { samplePlayback } from "../lib/playback";
import type { Raster } from "../lib/raster";
import { detectSurfaces, segmentAtPoint } from "../lib/segment";
import type { Scene } from "../lib/types";

function solid(w: number, h: number, fill: (x: number, y: number) => [number, number, number]): Raster {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fill(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

describe("homography", () => {
  it("maps the four corners and survives inverse", () => {
    const src = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const dst = [
      { x: 0.12, y: 0.04 },
      { x: 0.9, y: 0.02 },
      { x: 0.97, y: 0.93 },
      { x: 0.04, y: 0.88 },
    ];
    const H = homography(src, dst);
    assert.ok(H);
    dst.forEach((point, index) => {
      const mapped = applyH(H, src[index]);
      assert.ok(Math.abs(mapped.x - point.x) < 1e-3, `x ${mapped.x} vs ${point.x}`);
      assert.ok(Math.abs(mapped.y - point.y) < 1e-3, `y ${mapped.y} vs ${point.y}`);
    });
    const inv = invert3(H);
    assert.ok(inv);
    src.forEach((point, index) => {
      const back = applyH(inv, dst[index]);
      assert.ok(Math.abs(back.x - point.x) < 1e-3);
      assert.ok(Math.abs(back.y - point.y) < 1e-3);
    });
  });

  it("nudges calibration without touching the source quad", () => {
    const cal = defaultCalibration();
    const moved = translateCalibration(cal, 0.02, -0.01);
    assert.equal(cal.dst[0].x, 0);
    assert.ok(Math.abs(moved.dst[0].x - 0.02) < 1e-9);
    assert.equal(moved.src[0].x, 0);
    const scaled = scaleCalibration(moved, 1.1);
    const rotated = rotateCalibration(scaled, Math.PI / 180);
    assert.notEqual(rotated.dst[1].x, scaled.dst[1].x);
    assert.deepEqual(rotated.src, cal.src);
  });
});

describe("playback", () => {
  const scenes: Scene[] = [
    { id: "a", name: "A", duration: 10, transition: 2, overrides: {}, customized: false },
    { id: "b", name: "B", duration: 10, transition: 2, overrides: {}, customized: false },
  ];

  it("crossfades at the end of a scene and loops", () => {
    const mid = samplePlayback(scenes, 9, true);
    assert.equal(mid.index, 0);
    assert.equal(mid.nextIndex, 1);
    assert.ok(Math.abs(mid.mix - 0.5) < 1e-6);
    const next = samplePlayback(scenes, 10, true);
    assert.equal(next.index, 1);
    assert.equal(next.mix, 0);
    const looped = samplePlayback(scenes, 20, true);
    assert.equal(looped.index, 0);
    assert.equal(looped.done, false);
    const stopped = samplePlayback(scenes, 25, false);
    assert.equal(stopped.done, true);
  });
});

describe("geometry", () => {
  it("triangulates a quad into two triangles", () => {
    const quad = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 0, y: 1 },
    ];
    const tris = triangulate(quad);
    assert.equal(tris.length, 6);
    const area = Math.abs(signedArea(quad));
    let triArea = 0;
    for (let i = 0; i < tris.length; i += 3) {
      triArea += Math.abs(signedArea([tris[i], tris[i + 1], tris[i + 2]]));
    }
    assert.ok(Math.abs(triArea - area) < 1e-6);
  });
});

describe("segmentation", () => {
  it("finds windows, a door, the wall, and the roof on a synthetic facade", () => {
    const w = 160;
    const h = 100;
    const raster = solid(w, h, (x, y) => {
      if (y < 22) return [40, 70, 150];
      if (y < 38) return [62, 64, 68];
      if (y > 84) return [40, 120, 48];
      if (x > 18 && x < 42 && y > 48 && y < 70) return [16, 20, 28];
      if (x > 112 && x < 136 && y > 48 && y < 70) return [16, 20, 28];
      if (x > 72 && x < 92 && y > 56 && y < 84) return [28, 18, 14];
      return [168, 168, 162];
    });
    const drafts = detectSurfaces(raster);
    const kinds = drafts.map((draft) => draft.kind);
    assert.ok(kinds.includes("wall"));
    assert.ok(kinds.includes("roof"));
    assert.ok(kinds.filter((kind) => kind === "window").length >= 2);
    assert.equal(kinds.filter((kind) => kind === "door").length, 1);
    const tapped = segmentAtPoint(raster, 30 / w, 58 / h);
    assert.ok(tapped && tapped.length >= 4);
  });

  it("finds the sample house openings", async () => {
    const encoded = readFileSync(new URL("../public/sample-house.jpg", import.meta.url));
    const decoded = decode(encoded, { useTArray: true, formatAsRGBA: true });
    const raster: Raster = {
      width: decoded.width,
      height: decoded.height,
      data: decoded.data,
    };
    const drafts = detectSurfaces(raster);
    const summary = drafts.map((draft) => `${draft.kind}:${draft.name}`).join(", ");
    console.log("sample surfaces:", summary);
    const windows = drafts.filter((draft) => draft.kind === "window");
    const doors = drafts.filter((draft) => draft.kind === "door");
    const garages = drafts.filter((draft) => draft.kind === "garage");
    assert.ok(drafts.some((draft) => draft.kind === "wall"));
    assert.ok(windows.length >= 4, summary);
    assert.equal(doors.length, 1, summary);
    assert.equal(garages.length, 1, summary);

    const polygons = drafts
      .map((draft) => {
        const color =
          draft.kind === "window"
            ? "#3aa0ff"
            : draft.kind === "door"
              ? "#ffb020"
              : draft.kind === "garage"
                ? "#f4e2b8"
                : draft.kind === "roof"
                  ? "#ff6b5a"
                  : draft.kind === "trim"
                    ? "#ffe1a8"
                    : "#8ea2ff";
        const points = draft.points
          .map((point) => `${(point.x * decoded.width).toFixed(1)},${(point.y * decoded.height).toFixed(1)}`)
          .join(" ");
        return `<polygon points="${points}" fill="${color}" fill-opacity="0.28" stroke="${color}" stroke-width="3"/>`;
      })
      .join("");
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${decoded.width}" height="${decoded.height}">${polygons}</svg>`,
    );
    await sharp(encoded).composite([{ input: svg }]).png().toFile("/tmp/lumen-seg.png");
  });
});
