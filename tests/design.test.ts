import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { designShow } from "../lib/design";
import type { Surface } from "../lib/types";
import { defaultContent } from "../lib/content";

function surface(id: string, kind: Surface["kind"], x: number): Surface {
  return {
    id,
    name: id,
    kind,
    points: [
      { x, y: 0.2 },
      { x: x + 0.1, y: 0.2 },
      { x: x + 0.1, y: 0.4 },
      { x, y: 0.4 },
    ],
    content: defaultContent(kind),
  };
}

describe("auto-design", () => {
  const surfaces = [
    surface("wall", "wall", 0.1),
    surface("w1", "window", 0.15),
    surface("w2", "window", 0.45),
    surface("door", "door", 0.4),
    surface("roof", "roof", 0.1),
    surface("trim", "trim", 0.1),
  ];

  it("builds themed scenes from labels and leaves the polygons alone", () => {
    const before = JSON.stringify(surfaces.map((item) => item.points));
    const scenes = designShow(surfaces, "july4");
    assert.equal(scenes.length, 3);
    assert.equal(scenes.every((scene) => scene.customized), true);
    assert.equal(JSON.stringify(surfaces.map((item) => item.points)), before);
    const first = scenes[0].overrides;
    assert.equal(first.w1.effect, "lights");
    assert.equal(first.w2.effect, "lights");
    assert.notEqual(first.w1.color, first.w2.color);
    assert.ok(first.roof.effect === "roofline" || first.roof.effect === "chase");
    assert.equal(first.wall.effect, "brick");
  });

  it("gives Halloween a crack and a crumble beat", () => {
    const scenes = designShow(surfaces, "halloween");
    assert.equal(scenes[1].overrides.wall.effect, "crack");
    assert.equal(scenes[2].overrides.wall.effect, "crumble");
    assert.equal(scenes[0].overrides.w1.effect, "lights");
    assert.equal(scenes[0].overrides.roof.effect, "roofline");
  });
});
