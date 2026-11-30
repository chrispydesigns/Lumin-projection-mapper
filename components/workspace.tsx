"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { GlView } from "@/components/gl-view";
import { MapCanvas } from "@/components/map-canvas";
import { useProject } from "@/components/project-context";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { segmentWithModel } from "@/lib/ai-segment";
import { SHOW_THEMES } from "@/lib/design";
import { MARKER_LAYOUT, calibrateFromMarkerPhoto } from "@/lib/autocal";
import { BLEND_MODES, EFFECT_PRESETS, KIND_META, contentForEffect, defaultContent } from "@/lib/content";
import {
  calibrationIsDefault,
  defaultCalibration,
  mapPoint,
  nudgeMeshPoint,
  resetMesh,
  rotateCalibration,
  scaleCalibration,
  setCorner,
  translateCalibration,
} from "@/lib/homography";
import { livePlayback, openExternal, publishLive } from "@/lib/live";
import { paintSurfaces, resolveContent, samplePlayback } from "@/lib/playback";
import { AiScenes } from "@/components/ai-scenes";
import { readXaiKey } from "@/lib/xai";
import { rasterFromBlob } from "@/lib/photo";
import { detectSurfaces, segmentAtPoint } from "@/lib/segment";
import type { Content, Point, Surface, SurfaceKind } from "@/lib/types";
import { uid } from "@/lib/utils";

export function Workspace() {
  const project = useProject();
  if (!project.record || !project.photoUrl) return null;
  if (project.step === "capture") return <CaptureStep />;
  if (project.step === "map") return <MapStep />;
  if (project.step === "content") return <ContentStep />;
  if (project.step === "calibrate") return <CalibrateStep />;
  return <ShowStep />;
}

function CaptureStep() {
  const project = useProject();
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <section className="flex h-full flex-col gap-3 overflow-y-auto px-3 pb-4">
      <p className="text-sm leading-6 text-muted-foreground">
        Shoot from the projector. The closer this photo matches what the projector sees, the less you fight the alignment.
      </p>
      {project.photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={project.photoUrl} alt="House from the projector position" className="max-h-[48dvh] w-full rounded-2xl object-contain bg-black" />
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => cameraRef.current?.click()}>Retake</Button>
        <Button variant="secondary" onClick={() => fileRef.current?.click()}>
          Upload
        </Button>
        <Button variant="outline" onClick={() => project.setStep("map")}>
          Keep and map
        </Button>
        <Button variant="outline" onClick={() => project.loadSample()}>
          Sample house
        </Button>
      </div>
      <input ref={cameraRef} className="hidden" type="file" accept="image/*" capture="environment" onChange={(event) => take(event, project.replacePhoto)} />
      <input ref={fileRef} className="hidden" type="file" accept="image/*" onChange={(event) => take(event, project.replacePhoto)} />
    </section>
  );
}

function take(event: ChangeEvent<HTMLInputElement>, replace: (blob: Blob) => Promise<void>) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (file) replace(file).catch(() => undefined);
}

function MapStep() {
  const project = useProject();
  const record = project.record!;
  const [selectedId, setSelectedId] = useState<string | null>(record.data.surfaces[0]?.id ?? null);
  const [tool, setTool] = useState<"select" | "tap" | "box" | "draw">("select");
  const [draft, setDraft] = useState<Point[]>([]);
  const selected = record.data.surfaces.find((surface) => surface.id === selectedId) ?? null;

  async function rerun(kind: "classic" | "ai") {
    if (kind === "classic") {
      project.beginSurfaceEdit();
      const raster = await rasterFromBlob(record.photo);
      const drafts = detectSurfaces(raster);
      project.setSurfaces(drafts.map(toSurface));
      project.setNotice("Replaced the masks with a fresh automatic pass. Undo is there if you liked the old ones.");
      return;
    }
    try {
      const drafts = await segmentWithModel(record.photo, (message) => project.setNotice(message));
      project.beginSurfaceEdit();
      project.setSurfaces(drafts.map(toSurface));
      project.setNotice("AI masks are in. They're rectangles you can still drag.");
    } catch (error) {
      project.setNotice(error instanceof Error ? `${error.message} The on-phone detector still works offline.` : "AI segmentation failed");
    }
  }

  return (
    <section className="flex h-full flex-col">
      <div className="flex gap-1 overflow-x-auto px-3 pb-2">
        <ToolButton active={tool === "select"} onClick={() => setTool("select")}>Select</ToolButton>
        <ToolButton active={tool === "tap"} onClick={() => setTool("tap")} testId="tool-tap">Tap mask</ToolButton>
        <ToolButton active={tool === "box"} onClick={() => setTool("box")}>Box</ToolButton>
        <ToolButton active={tool === "draw"} onClick={() => setTool("draw")}>Draw</ToolButton>
        <Button size="sm" variant="secondary" data-testid="detect" onClick={() => rerun("classic")}>Detect</Button>
        <Button size="sm" variant="outline" onClick={() => rerun("ai")}>AI segment</Button>
        <Button size="sm" variant="ghost" disabled={!project.canUndo} onClick={project.undo}>Undo</Button>
      </div>
      <div className="relative min-h-0 flex-1">
        <MapCanvas
          photoUrl={project.photoUrl!}
          surfaces={record.data.surfaces}
          selectedId={selectedId}
          tool={tool}
          draft={draft}
          onSelect={setSelectedId}
          onGestureStart={project.beginSurfaceEdit}
          onSurfaces={project.setSurfaces}
          onDraft={setDraft}
          onCloseDraft={() => {
            if (draft.length >= 3) {
              project.beginSurfaceEdit();
              const surface = toSurface({ kind: "custom", name: `Shape ${record.data.surfaces.length + 1}`, points: draft, score: 1 });
              project.setSurfaces([...record.data.surfaces, surface]);
              setSelectedId(surface.id);
            }
            setDraft([]);
            setTool("select");
          }}
          onTap={async (point) => {
            const raster = await rasterFromBlob(record.photo);
            const polygon = segmentAtPoint(raster, point.x, point.y);
            if (!polygon) {
              project.setNotice("Nothing closed around that tap. Try the box tool.");
              return;
            }
            project.beginSurfaceEdit();
            const surface = toSurface({ kind: "custom", name: `Mask ${record.data.surfaces.length + 1}`, points: polygon, score: 1 });
            project.setSurfaces([...record.data.surfaces, surface]);
            setSelectedId(surface.id);
            setTool("select");
          }}
        />
      </div>
      <div className="flex items-center gap-2 overflow-x-auto border-t border-border px-3 py-2">
        {record.data.surfaces.map((surface) => (
          <button
            key={surface.id}
            onClick={() => setSelectedId(surface.id)}
            className="h-10 shrink-0 rounded-full border px-3 text-sm"
            style={{
              borderColor: KIND_META[surface.kind].color,
              background: surface.id === selectedId ? KIND_META[surface.kind].color : "transparent",
              color: surface.id === selectedId ? "#1a1206" : "#f4f1ea",
            }}
          >
            {surface.name}
          </button>
        ))}
      </div>
      {selected && (
        <div className="grid grid-cols-2 gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:grid-cols-4">
          <label className="col-span-2 text-xs text-muted-foreground">
            Name
            <input
              value={selected.name}
              onChange={(event) => project.patchSurface(selected.id, { name: event.target.value })}
              className="mt-1 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground"
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Kind
            <select
              value={selected.kind}
              onChange={(event) => {
                const kind = event.target.value as SurfaceKind;
                project.patchSurface(selected.id, { kind, content: defaultContent(kind) });
              }}
              className="mt-1 h-11 w-full rounded-xl border border-border bg-card px-2 text-sm"
            >
              {(Object.keys(KIND_META) as SurfaceKind[]).map((kind) => (
                <option key={kind} value={kind}>{KIND_META[kind].label}</option>
              ))}
            </select>
          </label>
          <Button
            variant="destructive"
            onClick={() => {
              project.beginSurfaceEdit();
              project.setSurfaces(record.data.surfaces.filter((surface) => surface.id !== selected.id));
              setSelectedId(null);
            }}
          >
            Delete shape
          </Button>
        </div>
      )}
      {tool === "draw" && (
        <div className="px-3 pb-3">
          <Button
            className="w-full"
            disabled={draft.length < 3}
            onClick={() => {
              project.beginSurfaceEdit();
              const surface = toSurface({ kind: "custom", name: `Shape ${record.data.surfaces.length + 1}`, points: draft, score: 1 });
              project.setSurfaces([...record.data.surfaces, surface]);
              setSelectedId(surface.id);
              setDraft([]);
              setTool("select");
            }}
          >
            Close shape
          </Button>
        </div>
      )}
    </section>
  );
}

function ToolButton({ active, children, onClick, testId }: { active: boolean; children: ReactNode; onClick: () => void; testId?: string }) {
  return (
    <button
      data-testid={testId}
      onClick={onClick}
      className={`h-10 shrink-0 rounded-full px-3 text-sm ${active ? "bg-primary text-primary-foreground" : "bg-secondary"}`}
    >
      {children}
    </button>
  );
}

function toSurface(draft: { kind: SurfaceKind; name: string; points: Point[]; score: number }): Surface {
  return {
    id: uid("srf"),
    name: draft.name,
    kind: draft.kind,
    points: draft.points.map((point) => ({ ...point })),
    content: defaultContent(draft.kind),
  };
}

function ContentStep() {
  const project = useProject();
  const data = project.record!.data;
  const scene = data.scenes.find((item) => item.id === data.activeSceneId) ?? data.scenes[0];
  const [target, setTarget] = useState<string>(data.surfaces[0]?.id ?? "backdrop");
  const [cinematic, setCinematic] = useState(() => Boolean(readXaiKey()) || Boolean(data.scenePlate));
  const surface = data.surfaces.find((item) => item.id === target);
  const content: Content = target === "backdrop" ? data.backdrop ?? defaultContent("wall") : surface ? resolveContent(surface, scene) : defaultContent("wall");
  const fileRef = useRef<HTMLInputElement>(null);
  const fitted = Boolean(data.scenePlate) || cinematic;

  function apply(next: Content) {
    project.setContent(target, next);
  }

  return (
    <section className="flex h-full flex-col overflow-y-auto">
      <div className="sticky top-0 z-10 aspect-video w-full bg-black">
        <GlView
          photoUrl={project.photoUrl}
          media={project.mediaSources}
          frame={{
            surfaces: data.surfaces.filter((item) => !item.hidden).map((item) => ({
              id: item.id,
              kind: item.kind,
              points: item.points,
              content: resolveContent(item, scene),
            })),
            backdrop: data.backdrop,
            calibration: data.calibration,
            referenceOpacity: 0,
            showGrid: false,
            showOutlines: true,
            showMarkers: false,
          }}
        />
      </div>
      <div className="flex gap-2 overflow-x-auto px-3 py-2">
        <Chip active={target === "backdrop"} onClick={() => setTarget("backdrop")}>Whole frame</Chip>
        <Chip active={target === "all"} onClick={() => setTarget("all")}>All surfaces</Chip>
        {data.surfaces.map((item) => (
          <Chip key={item.id} active={target === item.id} onClick={() => setTarget(item.id)} color={KIND_META[item.kind].color}>
            {item.name}
          </Chip>
        ))}
      </div>
      <AiScenes onKey={() => setCinematic(Boolean(readXaiKey()) || Boolean(project.record?.data.scenePlate))} />
      <div className="px-3 pt-3">
        <p className="text-xs font-semibold tracking-wide text-primary uppercase">{fitted ? "Procedural fallback" : "Auto-design"}</p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          {fitted
            ? "These looks play on top of a fitted scene when one is saved, and stand alone when it is not."
            : "Builds a playlist from these polygons. Windows switch on in label order, light chases the real edges, and brick stays glued to the wall."}
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {SHOW_THEMES.map((theme) => (
            <Button
              key={theme.id}
              data-testid={`auto-design-${theme.id}`}
              variant="secondary"
              className="h-auto flex-col items-start py-3 text-left"
              onClick={() => {
                project.applyDesign(theme.id);
                project.setNotice(`${theme.name}: ${theme.blurb}`);
                project.setStep("show");
              }}
            >
              <span>{theme.name}</span>
              <span className="text-xs font-normal text-muted-foreground">{theme.blurb}</span>
            </Button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 px-3 pt-3 sm:grid-cols-4">
        {EFFECT_PRESETS.map((effect) => (
          <button
            key={effect.id}
            onClick={() => apply(contentForEffect(content, effect.id))}
            className={`h-16 rounded-xl border text-left text-xs ${content.effect === effect.id && content.kind !== "image" && content.kind !== "video" ? "border-primary" : "border-border"}`}
            style={{ background: effect.swatch }}
          >
            <span className="block bg-black/45 px-2 py-1 font-semibold text-white">{effect.name}</span>
          </button>
        ))}
      </div>
      <div className="grid gap-3 px-3 py-3">
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => fileRef.current?.click()}>Image or video</Button>
          <input
            ref={fileRef}
            className="hidden"
            type="file"
            accept="image/*,video/*"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              const id = await project.addMediaFile(file);
              apply({
                ...content,
                kind: file.type.startsWith("video") ? "video" : "image",
                effect: "solid",
                mediaId: id,
              });
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <ColorField label="Color" value={content.color} onChange={(color) => apply({ ...content, color })} />
          <ColorField label="Second color" value={content.color2} onChange={(color2) => apply({ ...content, color2 })} />
        </div>
        <label className="text-xs text-muted-foreground">
          Opacity {Math.round(content.opacity * 100)}%
          <Slider className="mt-2" min={0} max={1} step={0.01} value={[content.opacity]} onValueChange={([opacity]) => apply({ ...content, opacity })} />
        </label>
        <label className="text-xs text-muted-foreground">
          Speed {content.speed.toFixed(2)}
          <Slider className="mt-2" min={0.15} max={3} step={0.05} value={[content.speed]} onValueChange={([speed]) => apply({ ...content, speed })} />
        </label>
        <div className="flex flex-wrap gap-2">
          {BLEND_MODES.map((mode) => (
            <button
              key={mode.id}
              onClick={() => apply({ ...content, blend: mode.id })}
              className={`h-10 rounded-full px-3 text-sm ${content.blend === mode.id ? "bg-primary text-primary-foreground" : "bg-secondary"}`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-auto border-t border-border px-3 py-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">{scene?.name ?? "Scene"}</p>
          {scene?.customized ? (
            <Button size="sm" variant="ghost" onClick={project.resetActiveScene}>Use base look</Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={project.customizeActive}>Customize scene</Button>
          )}
        </div>
        <p className="mb-2 text-xs text-muted-foreground">
          {scene?.customized ? "Edits stay on this scene." : "Edits change the base look. Customize the scene to branch the playlist."}
        </p>
        <div className="flex gap-2 overflow-x-auto">
          {data.scenes.map((item) => (
            <button
              key={item.id}
              onClick={() => project.setActiveScene(item.id)}
              className={`h-10 shrink-0 rounded-full px-3 text-sm ${item.id === data.activeSceneId ? "bg-primary text-primary-foreground" : "bg-secondary"}`}
            >
              {item.name}
            </button>
          ))}
          <Button size="sm" variant="outline" onClick={project.addScene}>Add scene</Button>
        </div>
        {scene && (
          <div className="mt-3 grid gap-2">
            <label className="text-xs text-muted-foreground">
              Hold {scene.duration.toFixed(0)}s
              <Slider min={4} max={90} step={1} value={[scene.duration]} onValueChange={([duration]) => project.updateScene(scene.id, { duration })} />
            </label>
            <label className="text-xs text-muted-foreground">
              Fade {scene.transition.toFixed(1)}s
              <Slider min={0} max={4} step={0.1} value={[scene.transition]} onValueChange={([transition]) => project.updateScene(scene.id, { transition })} />
            </label>
          </div>
        )}
      </div>
    </section>
  );
}

function Chip({ active, color, children, onClick }: { active: boolean; color?: string; children: ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="h-10 shrink-0 rounded-full border px-3 text-sm"
      style={{ borderColor: color ?? "#2c3140", background: active ? color ?? "#ffb020" : "transparent", color: active ? "#1a1206" : "#f4f1ea" }}
    >
      {children}
    </button>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      {label}
      <input type="color" value={safeHex(value)} onChange={(event) => onChange(event.target.value)} className="h-11 w-16 cursor-pointer rounded-lg border border-border bg-transparent" />
    </label>
  );
}

function safeHex(value: string) {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#ffb020";
}

function CalibrateStep() {
  const project = useProject();
  const data = project.record!.data;
  const calRef = useRef(data.calibration);
  useEffect(() => {
    calRef.current = data.calibration;
  });
  const [fine, setFine] = useState(false);
  const [mesh, setMesh] = useState(false);
  const [aligning, setAligning] = useState(false);
  const [markers, setMarkers] = useState(false);
  const [reference, setReference] = useState(0.65);
  const photoRef = useRef<HTMLInputElement>(null);
  const step = fine ? 0.004 : 0.012;

  function nudge(dx: number, dy: number) {
    project.setCalibration(translateCalibration(calRef.current, dx, dy));
  }

  return (
    <section className="flex h-full flex-col overflow-y-auto">
      <div className="relative aspect-video w-full bg-black">
        <GlView
          photoUrl={project.photoUrl}
          media={project.mediaSources}
          frame={{
            surfaces: data.surfaces,
            backdrop: data.backdrop,
            calibration: data.calibration,
            referenceOpacity: reference,
            showGrid: true,
            showOutlines: true,
            showMarkers: markers,
          }}
        />
        <CornerLayer />
        {mesh && <MeshLayer />}
      </div>
      <div className="grid gap-3 px-3 py-3">
        <p className="text-sm leading-6 text-muted-foreground">
          Drag the amber corners until the outlines sit on the real house. Every surface moves together. Quick realign does only this, and leaves the masks alone.
        </p>
        <label className="text-xs text-muted-foreground">
          Reference photo {Math.round(reference * 100)}%
          <Slider min={0} max={1} step={0.05} value={[reference]} onValueChange={([value]) => setReference(value)} />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <span />
          <HoldButton label="Up" onFire={() => nudge(0, -step)} />
          <span />
          <HoldButton label="Left" onFire={() => nudge(-step, 0)} />
          <Button variant="secondary" onClick={() => project.setCalibration(defaultCalibration())}>Reset</Button>
          <HoldButton label="Right" onFire={() => nudge(step, 0)} />
          <HoldButton label="Rotate −" onFire={() => project.setCalibration(rotateCalibration(calRef.current, -0.01))} />
          <HoldButton label="Down" onFire={() => nudge(0, step)} />
          <HoldButton label="Rotate +" onFire={() => project.setCalibration(rotateCalibration(calRef.current, 0.01))} />
          <HoldButton label="Smaller" onFire={() => project.setCalibration(scaleCalibration(calRef.current, 0.98))} />
          <Button variant={fine ? "default" : "outline"} onClick={() => setFine((value) => !value)}>{fine ? "Fine" : "Coarse"}</Button>
          <HoldButton label="Larger" onFire={() => project.setCalibration(scaleCalibration(calRef.current, 1.02))} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button data-testid="quick-realign" onClick={() => setAligning(true)}>Quick realign</Button>
          <Button variant="secondary" onClick={() => project.savePreset(`Driveway ${data.presets.length + 1}`)}>Save preset</Button>
          <Button variant={markers ? "default" : "outline"} onClick={() => setMarkers((value) => !value)}>Color markers</Button>
          <Button variant={mesh ? "default" : "outline"} onClick={() => setMesh((value) => !value)}>Mesh tweak</Button>
        </div>
        {mesh && (
          <Button variant="ghost" onClick={() => project.setCalibration(resetMesh(data.calibration))}>Clear mesh offsets</Button>
        )}
        <div className="rounded-2xl border border-border p-3 text-sm leading-6 text-muted-foreground">
          <p className="font-semibold text-foreground">Camera assist</p>
          <p className="mt-1">Project the four color dots, then photograph them from the same spot as the house photo. This needs the projector on a second display so the phone camera is free. Mirroring the phone screen? Drag the corners instead.</p>
          <Button className="mt-2" variant="secondary" onClick={() => photoRef.current?.click()}>Photograph the markers</Button>
          <p className="mt-2 font-mono text-[11px]">
            {MARKER_LAYOUT.map((marker) => marker.color).join(" · ")}
          </p>
        </div>
        <div className="flex gap-2 overflow-x-auto">
          {data.presets.map((preset) => (
            <div key={preset.id} className="flex shrink-0 items-center gap-1 rounded-full bg-secondary pr-1 pl-3">
              <button className="h-10 text-sm" onClick={() => project.applyPreset(preset.id)}>{preset.name}</button>
              <button className="px-2 text-xs text-muted-foreground" onClick={() => project.deletePreset(preset.id)}>×</button>
            </div>
          ))}
          {data.presets.length === 0 && <p className="text-xs text-muted-foreground">{calibrationIsDefault(data.calibration) ? "Alignment is still the default." : "Alignment changed. Save it as a preset."}</p>}
        </div>
      </div>
      <input
        ref={photoRef}
        className="hidden"
        type="file"
        accept="image/*"
        capture="environment"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file || !project.record) return;
          try {
            const [referenceRaster, shot] = await Promise.all([rasterFromBlob(project.record.photo), rasterFromBlob(file)]);
            const result = calibrateFromMarkerPhoto(referenceRaster, shot, calRef.current);
            if (!result) {
              project.setNotice("Couldn't see all four markers. Get the whole facade in frame, or drag the corners.");
              return;
            }
            project.setCalibration(result.calibration);
            project.setNotice(result.matchedFrame ? "Markers matched back to the house photo. Check the corners." : "Used the marker photo as if it matched the original framing. Nudge if it's off.");
          } catch (error) {
            project.setNotice(error instanceof Error ? error.message : "Auto-align failed");
          }
        }}
      />
      {aligning && <AlignOverlay reference={reference} onClose={() => setAligning(false)} />}
    </section>
  );
}

function CornerLayer() {
  const project = useProject();
  const calibration = project.record!.data.calibration;
  const calRef = useRef(calibration);
  useEffect(() => {
    calRef.current = calibration;
  });
  const box = useRef<HTMLDivElement>(null);
  const labels = ["TL", "TR", "BR", "BL"];
  return (
    <div ref={box} className="pointer-events-none absolute inset-0">
      {calibration.dst.map((point, index) => (
        <button
          key={labels[index]}
          aria-label={`${labels[index]} corner`}
          className="pointer-events-auto absolute z-10 size-14 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#1a1206] bg-primary text-xs font-bold text-primary-foreground"
          style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            const parent = box.current;
            if (!parent) return;
            const move = (ev: PointerEvent) => {
              const rect = parent.getBoundingClientRect();
              project.setCalibration(
                setCorner(calRef.current, index, {
                  x: (ev.clientX - rect.left) / rect.width,
                  y: (ev.clientY - rect.top) / rect.height,
                }),
              );
            };
            const up = () => {
              parent.removeEventListener("pointermove", move);
              parent.removeEventListener("pointerup", up);
            };
            parent.addEventListener("pointermove", move);
            parent.addEventListener("pointerup", up);
          }}
        >
          {labels[index]}
        </button>
      ))}
    </div>
  );
}

function MeshLayer() {
  const project = useProject();
  const calibration = project.record!.data.calibration;
  const calRef = useRef(calibration);
  useEffect(() => {
    calRef.current = calibration;
  });
  const box = useRef<HTMLDivElement>(null);
  const indexes = [1, 3, 4, 5, 7];
  return (
    <div ref={box} className="pointer-events-none absolute inset-0">
      {indexes.map((index) => {
        const col = index % calibration.mesh.cols;
        const row = Math.floor(index / calibration.mesh.cols);
        const u = col / (calibration.mesh.cols - 1);
        const v = row / (calibration.mesh.rows - 1);
        const point = mapPoint({ x: u, y: v }, calibration);
        return (
          <button
            key={index}
            aria-label="Mesh point"
            className="pointer-events-auto absolute size-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black bg-[#5ce1c5]"
            style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
            onPointerDown={(event) => {
              const parent = box.current;
              if (!parent) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              let lastX = event.clientX;
              let lastY = event.clientY;
              const move = (ev: PointerEvent) => {
                const rect = parent.getBoundingClientRect();
                const dx = (ev.clientX - lastX) / rect.width;
                const dy = (ev.clientY - lastY) / rect.height;
                lastX = ev.clientX;
                lastY = ev.clientY;
                project.setCalibration(nudgeMeshPoint(calRef.current, index, dx, dy));
              };
              const up = () => {
                window.removeEventListener("pointermove", move);
                window.removeEventListener("pointerup", up);
              };
              window.addEventListener("pointermove", move);
              window.addEventListener("pointerup", up);
            }}
          />
        );
      })}
    </div>
  );
}

function HoldButton({ label, onFire }: { label: string; onFire: () => void }) {
  return (
    <button
      className="h-12 rounded-xl bg-secondary text-sm font-semibold"
      onPointerDown={(event) => {
        event.preventDefault();
        onFire();
        const id = window.setInterval(onFire, 90);
        const stop = () => {
          window.clearInterval(id);
          window.removeEventListener("pointerup", stop);
        };
        window.addEventListener("pointerup", stop);
      }}
    >
      {label}
    </button>
  );
}

function AlignOverlay({ reference, onClose }: { reference: number; onClose: () => void }) {
  const project = useProject();
  const root = useRef<HTMLDivElement>(null);
  const calibration = project.record!.data.calibration;
  const calRef = useRef(calibration);
  useEffect(() => {
    calRef.current = calibration;
  });
  useEffect(() => {
    const node = root.current;
    node?.requestFullscreen?.().catch(() => undefined);
    return () => {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
    };
  }, []);
  return (
    <div ref={root} className="fixed inset-0 z-50 flex flex-col bg-black">
      <div className="relative min-h-0 flex-1">
        <GlView
          photoUrl={project.photoUrl}
          media={project.mediaSources}
          frame={{
            surfaces: project.record!.data.surfaces,
            backdrop: project.record!.data.backdrop,
            calibration: project.record!.data.calibration,
            referenceOpacity: reference,
            showGrid: true,
            showOutlines: true,
            showMarkers: false,
          }}
        />
        <CornerLayer />
      </div>
      <div className="grid grid-cols-3 gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <HoldButton label="Left" onFire={() => project.setCalibration(translateCalibration(calRef.current, -0.008, 0))} />
        <HoldButton label="Up" onFire={() => project.setCalibration(translateCalibration(calRef.current, 0, -0.008))} />
        <HoldButton label="Right" onFire={() => project.setCalibration(translateCalibration(calRef.current, 0.008, 0))} />
        <Button variant="secondary" onClick={() => project.savePreset("Quick align")}>Save</Button>
        <HoldButton label="Down" onFire={() => project.setCalibration(translateCalibration(calRef.current, 0, 0.008))} />
        <Button data-testid="align-done" onClick={onClose}>Done</Button>
      </div>
    </div>
  );
}

function ShowStep() {
  const project = useProject();
  const data = project.record!.data;
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [audioOn, setAudioOn] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [live, setLive] = useState(false);
  const [hint, setHint] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const clock = useRef({ startedAt: 0, elapsedBase: 0 });
  const meter = useRef<{ stop: () => void; level: () => number } | null>(null);

  useEffect(() => {
    livePlayback.playing = playing;
    livePlayback.loop = loop;
    livePlayback.startedAt = clock.current.startedAt;
    livePlayback.elapsedBase = clock.current.elapsedBase;
    if (project.record) publishLive(project.record.data);
  }, [playing, loop, project.record]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setElapsed(clock.current.elapsedBase + (Date.now() - clock.current.startedAt) / 1000);
    }, 200);
    return () => window.clearInterval(id);
  }, [playing]);

  useEffect(() => {
    return () => meter.current?.stop();
  }, []);

  const sample = samplePlayback(data.scenes, elapsed, loop);
  const surfaces = paintSurfaces(data, sample);

  async function toggleMic(next: boolean) {
    setAudioOn(next);
    meter.current?.stop();
    meter.current = null;
    setAudioLevel(0);
    if (!next) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const context = new AudioContext();
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const bins = new Uint8Array(analyser.frequencyBinCount);
      meter.current = {
        level: () => {
          analyser.getByteFrequencyData(bins);
          let sum = 0;
          for (let i = 0; i < 12; i++) sum += bins[i];
          return sum / (12 * 255);
        },
        stop: () => {
          stream.getTracks().forEach((track) => track.stop());
          context.close().catch(() => undefined);
        },
      };
    } catch {
      setAudioOn(false);
      project.setNotice("Microphone permission was blocked. The show still runs without audio reaction.");
    }
  }

  useEffect(() => {
    if (!audioOn || !meter.current) return;
    let frame = 0;
    const loopFrame = () => {
      setAudioLevel(meter.current?.level() ?? 0);
      frame = requestAnimationFrame(loopFrame);
    };
    frame = requestAnimationFrame(loopFrame);
    return () => cancelAnimationFrame(frame);
  }, [audioOn]);

  async function enterShow() {
    setLive(true);
    const node = root.current;
    try {
      await node?.requestFullscreen();
    } catch {
      // Some mobile browsers only fullscreen the page. The overlay still covers it.
    }
    try {
      await navigator.wakeLock?.request("screen");
    } catch {
      // Wake lock needs a visible page and a gesture. The button provided the gesture.
    }
    const orientation = screen.orientation as ScreenOrientation & { lock?: (value: string) => Promise<void> };
    orientation.lock?.("landscape").catch(() => undefined);
  }

  function leaveShow() {
    setLive(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
  }

  const frame = {
    surfaces,
    backdrop: data.backdrop,
    calibration: data.calibration,
    referenceOpacity: 0,
    showGrid: false,
    showOutlines: false,
    showMarkers: false,
    audio: audioLevel,
  };

  return (
    <section className="flex h-full flex-col overflow-y-auto">
      {!live && (
        <div className="aspect-video w-full bg-black">
          <GlView photoUrl={project.photoUrl} media={project.mediaSources} frame={frame} />
        </div>
      )}
      <div className="grid gap-3 px-3 py-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p className="text-sm text-muted-foreground">
          {data.scenes[sample.index]?.name ?? "Scene"} {playing ? "· playing" : "· paused"}
          {sample.mix > 0 ? " · fading" : ""}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button
            data-testid="start-show"
            size="lg"
            onClick={() => {
              if (!playing) {
                clock.current.startedAt = Date.now();
              } else {
                clock.current.elapsedBase += (Date.now() - clock.current.startedAt) / 1000;
                setElapsed(clock.current.elapsedBase);
              }
              setPlaying((value) => !value);
            }}
          >
            {playing ? "Pause playlist" : "Play playlist"}
          </Button>
          <Button size="lg" variant="secondary" onClick={enterShow}>
            Show on this screen
          </Button>
          <Button
            variant="outline"
            onClick={async () => {
              const result = await openExternal(data.id);
              if (result === "unavailable") project.setNotice("No second display was available. Use Show on this screen, then mirror or cast the phone.");
              else project.setNotice(result === "presentation" ? "Look for the cast picker. This phone stays the controller." : "Output window opened. Drag it onto the projector if it landed here.");
            }}
          >
            Second display
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              clock.current = { startedAt: Date.now(), elapsedBase: 0 };
              setElapsed(0);
              setPlaying(false);
            }}
          >
            Restart
          </Button>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">Loop</span>
          <Switch checked={loop} onCheckedChange={setLoop} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">Mic reactive</span>
          <Switch checked={audioOn} onCheckedChange={(value) => toggleMic(value)} />
        </div>
        <div className="flex gap-2 overflow-x-auto">
          {data.scenes.map((scene, index) => (
            <button
              key={scene.id}
              onClick={() => {
                const before = data.scenes.slice(0, index).reduce((sum, item) => sum + item.duration, 0);
                clock.current.elapsedBase = before;
                clock.current.startedAt = Date.now();
                setElapsed(before);
                setPlaying(true);
              }}
              className={`h-10 shrink-0 rounded-full px-3 text-sm ${index === sample.index ? "bg-primary text-primary-foreground" : "bg-secondary"}`}
            >
              {scene.name}
            </button>
          ))}
        </div>
      </div>
      {live && (
        <div
          ref={root}
          className="fixed inset-0 z-50 bg-black"
          onPointerDown={() => {
            setHint(true);
            window.setTimeout(() => setHint(false), 2500);
          }}
        >
          <GlView photoUrl={project.photoUrl} media={project.mediaSources} frame={frame} />
          {hint && (
            <button data-testid="end-show" className="absolute top-3 left-3 z-10 h-12 rounded-full bg-black/70 px-4 text-sm" onClick={leaveShow}>
              End show
            </button>
          )}
        </div>
      )}
    </section>
  );
}
