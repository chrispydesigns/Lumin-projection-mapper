"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { useProject } from "@/components/project-context";
import { facadeQuad, rectifyPhoto } from "@/lib/facade";
import { rasterFromBlob, rasterToBlob } from "@/lib/photo";
import {
  SCENE_PRESETS,
  buildPrompt,
  clipPrompt,
  designAiShow,
  paintDemo,
  presetById,
} from "@/lib/scenes";
import type { ScenePlate } from "@/lib/types";
import { downloadBlob, uid } from "@/lib/utils";
import { animateHouseClip, closestAspect, editHouseImage, readXaiKey, writeXaiKey } from "@/lib/xai";

export function AiScenes({ onKey }: { onKey: () => void }) {
  const project = useProject();
  const record = project.record;
  const [key, setKey] = useState(readXaiKey);
  const [presetId, setPresetId] = useState(SCENE_PRESETS[0].id);
  const [custom, setCustom] = useState("");
  const preset = presetById(presetId);
  const plate = record?.data.scenePlate ?? null;

  if (!record) return null;

  async function facade() {
    const live = project.record;
    if (!live) throw new Error("Open a house first");
    const raster = await rasterFromBlob(live.photo);
    const quad = facadeQuad(live.data.surfaces);
    return { quad, rectified: rectifyPhoto(raster, quad) };
  }

  async function commit(blob: Blob, mime: string, name: string, next: ScenePlate, customText?: string) {
    const live = project.record;
    if (!live) return;
    const presetNow = presetById(next.presetId ?? presetId);
    const scenes = designAiShow(live.data.surfaces, presetNow, next, customText);
    const asset = { id: next.mediaId, name, mime, blob };
    const ok = await project.commitShow(live.data.id, [asset], scenes, next);
    if (!ok) return;
    project.setStep("content");
    project.setNotice(`${presetNow.name} is fitted to the map. Nudge it if a window sits off the glass.`);
  }

  async function preview() {
    const live = project.record;
    if (!live) return;
    project.setBusy("Painting a demo scene on this phone…");
    await new Promise((resolve) => setTimeout(resolve, 40));
    try {
      const { quad, rectified } = await facade();
      const painted = paintDemo(rectified, live.data.surfaces, quad, preset);
      const blob = await rasterToBlob(painted);
      const next: ScenePlate = {
        mediaId: uid("med"),
        mediaKind: "image",
        motion: "kenburns",
        x: 0,
        y: 0,
        scale: 1,
        opacity: 1,
        quad,
        presetId: preset.id,
        prompt: buildPrompt(preset, live.data.surfaces, custom),
      };
      await commit(blob, "image/jpeg", `${preset.name} demo`, next, custom);
    } catch (error) {
      project.setNotice(error instanceof Error ? error.message : "Could not paint the demo");
    } finally {
      project.setBusy(null);
    }
  }

  async function generate() {
    const live = project.record;
    const apiKey = key.trim();
    if (!live || !apiKey) {
      project.setNotice("Add an xAI API key to generate, or import a scene image.");
      return;
    }
    writeXaiKey(apiKey);
    onKey();
    project.setBusy("Grok Imagine is restyling the house…");
    try {
      const { quad, rectified } = await facade();
      const blob = await rasterToBlob(rectified);
      const prompt = buildPrompt(preset, live.data.surfaces, custom);
      const edited = await editHouseImage({
        apiKey,
        image: blob,
        prompt,
        aspectRatio: closestAspect(rectified.width, rectified.height),
      });
      const next: ScenePlate = {
        mediaId: uid("med"),
        mediaKind: "image",
        motion: "kenburns",
        x: 0,
        y: 0,
        scale: 1,
        opacity: 1,
        quad,
        presetId: preset.id,
        prompt,
      };
      await commit(edited, edited.type || "image/jpeg", preset.name, next, custom);
    } catch (error) {
      project.setNotice(error instanceof Error ? error.message : "Grok Imagine failed");
    } finally {
      project.setBusy(null);
    }
  }

  async function clip() {
    const live = project.record;
    const apiKey = key.trim();
    const current = live?.data.scenePlate;
    if (!live || !current || current.mediaKind !== "image") {
      project.setNotice("Fit a still first. The clip is animated from that picture so the windows stay put.");
      return;
    }
    if (!apiKey) {
      project.setNotice("Add an xAI API key to make a clip.");
      return;
    }
    writeXaiKey(apiKey);
    onKey();
    const still = live.media.find((item) => item.id === current.mediaId);
    if (!still) {
      project.setNotice("The fitted still is missing from this phone.");
      return;
    }
    project.setBusy("Rendering a 5 second clip…");
    try {
      const result = await animateHouseClip({
        apiKey,
        image: still.blob,
        prompt: clipPrompt(presetById(current.presetId ?? preset.id)),
        onStatus: (message) => project.setBusy(message),
      });
      if ("blocked" in result) {
        project.setNotice(`The clip is ready but its host blocked the browser from saving it. Open ${result.url} and use Import scene.`);
        return;
      }
      const next: ScenePlate = { ...current, mediaId: uid("med"), mediaKind: "video", motion: "video" };
      await commit(result.blob, result.blob.type || "video/mp4", `${preset.name} clip`, next, custom);
    } catch (error) {
      project.setNotice(error instanceof Error ? error.message : "Could not make a clip");
    } finally {
      project.setBusy(null);
    }
  }

  function nudge(patch: Partial<Pick<ScenePlate, "x" | "y" | "scale" | "opacity" | "motion">>) {
    project.realignShow(patch);
  }

  return (
    <div data-testid="ai-scenes" className="grid gap-3 px-3 pt-3">
      <div>
        <p className="text-xs font-semibold tracking-wide text-primary uppercase">AI scenes</p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Grok Imagine restyles a straightened photo of this facade, then each window, door, and the roof shows its own piece. Procedural light stays on top.
        </p>
      </div>
      <label className="grid gap-1 text-xs text-muted-foreground">
        xAI API key, stored only on this phone
        <span className="flex gap-2">
          <input
            data-testid="xai-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(event) => setKey(event.target.value)}
            className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-sm text-foreground"
            placeholder="xai-…"
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              writeXaiKey(key);
              onKey();
              project.setNotice(key.trim() ? "xAI key saved on this phone only." : "xAI key removed from this phone.");
            }}
          >
            Save
          </Button>
        </span>
      </label>
      <p className="text-xs leading-5 text-muted-foreground">
        This phone calls api.x.ai directly. That API allows browser requests. The key is never written into the project.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {SCENE_PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`preset-${item.id}`}
            onClick={() => setPresetId(item.id)}
            className={`h-auto rounded-xl border px-3 py-2 text-left ${item.id === preset.id ? "border-primary bg-primary/15" : "border-border bg-card"}`}
          >
            <span className="block text-sm font-semibold">{item.name}</span>
            <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">{item.blurb}</span>
          </button>
        ))}
      </div>
      <label className="grid gap-1 text-xs text-muted-foreground">
        {preset.id === "custom" ? "Your scene" : "Add a detail (optional)"}
        <textarea
          data-testid="custom-prompt"
          value={custom}
          rows={3}
          onChange={(event) => setCustom(event.target.value)}
          placeholder="A ghost in the left upstairs window, ice along the eaves…"
          className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <Button data-testid="generate-scene" disabled={Boolean(project.busy)} onClick={() => void generate()}>
          Generate with Grok
        </Button>
        <Button data-testid="demo-scene" variant="secondary" disabled={Boolean(project.busy)} onClick={() => void preview()}>
          Preview demo
        </Button>
        <Button data-testid="generate-clip" variant="outline" disabled={Boolean(project.busy)} onClick={() => void clip()}>
          Make a 5s clip
        </Button>
        <Button
          data-testid="export-rectified"
          variant="outline"
          disabled={Boolean(project.busy)}
          onClick={() => {
            void facade()
              .then(({ rectified }) => rasterToBlob(rectified))
              .then((blob) => downloadBlob(blob, "house-rectified.jpg"))
              .then(() => project.setNotice("Saved the straightened facade. Generate from that framing so the windows land."))
              .catch((error) => project.setNotice(error instanceof Error ? error.message : "Could not export the facade"));
          }}
        >
          Export facade
        </Button>
      </div>
      <label className="text-sm">
        Import scene image/video
        <input
          data-testid="import-scene"
          className="mt-1 block w-full text-sm"
          type="file"
          accept="image/*,video/*"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file || !project.record) return;
            const live = project.record;
            const quad = facadeQuad(live.data.surfaces);
            const video = file.type.startsWith("video");
            const next: ScenePlate = {
              mediaId: uid("med"),
              mediaKind: video ? "video" : "image",
              motion: video ? "video" : "kenburns",
              x: 0,
              y: 0,
              scale: 1,
              opacity: 1,
              quad,
              presetId: preset.id,
            };
            project.setBusy("Fitting the scene to the house…");
            void project
              .commitShow(live.data.id, [{ id: next.mediaId, name: file.name, mime: file.type || (video ? "video/mp4" : "image/jpeg"), blob: file }], designAiShow(live.data.surfaces, preset, next, custom), next)
              .then(() => project.setNotice(`${file.name} is fitted to the facade. It was saved on this phone.`))
              .catch((error) => project.setNotice(error instanceof Error ? error.message : "Could not import that scene"))
              .finally(() => project.setBusy(null));
          }}
        />
      </label>
      {plate && (
        <div className="grid gap-3 rounded-2xl border border-border p-3">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Fit the picture</p>
          <label className="text-xs text-muted-foreground">
            Nudge sideways {plate.x.toFixed(2)}
            <Slider data-testid="scene-nudge-x" className="mt-2" min={-0.2} max={0.2} step={0.005} value={[plate.x]} onValueChange={([x]) => nudge({ x })} />
          </label>
          <label className="text-xs text-muted-foreground">
            Nudge up {plate.y.toFixed(2)}
            <Slider min={-0.2} max={0.2} step={0.005} value={[plate.y]} onValueChange={([y]) => nudge({ y })} />
          </label>
          <label className="text-xs text-muted-foreground">
            Scale {plate.scale.toFixed(2)}
            <Slider data-testid="scene-scale" className="mt-2" min={0.8} max={1.35} step={0.01} value={[plate.scale]} onValueChange={([scale]) => nudge({ scale })} />
          </label>
          <label className="text-xs text-muted-foreground">
            Opacity {Math.round(plate.opacity * 100)}%
            <Slider className="mt-2" min={0.15} max={1} step={0.01} value={[plate.opacity]} onValueChange={([opacity]) => nudge({ opacity })} />
          </label>
          {plate.mediaKind === "image" && (
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["kenburns", "Ken Burns"],
                  ["parallax", "Parallax"],
                  ["flicker", "Flicker"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => nudge({ motion: id })}
                  className={`h-10 rounded-full px-3 text-sm ${plate.motion === id ? "bg-primary text-primary-foreground" : "bg-secondary"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
