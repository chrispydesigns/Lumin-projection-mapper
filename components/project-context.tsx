"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cloneContent } from "@/lib/content";
import { deleteProject, listProjects, loadProject, saveMedia, saveProject } from "@/lib/idb";
import { exportProjectFile, importProjectFile } from "@/lib/export";
import { cloneCalibration } from "@/lib/homography";
import { rasterFromBlob, thumbFromBlob } from "@/lib/photo";
import { createProject, customizeScene, duplicateScene, emptyScene, presetFromCalibration } from "@/lib/project";
import { withBase } from "@/lib/base-path";
import { designShow, type ShowTheme } from "@/lib/design";
import { currentPlate, realignScenes } from "@/lib/scenes";
import { detectSurfaces } from "@/lib/segment";
import type { Calibration, Content, MediaAsset, ProjectData, ProjectRecord, ProjectSummary, Scene, ScenePlate, Step, Surface } from "@/lib/types";
import { downloadBlob, safeName, uid } from "@/lib/utils";

type MediaSource = { id: string; url: string; mime: string; name: string };

type ProjectContextValue = {
  ready: boolean;
  projects: ProjectSummary[];
  record: ProjectRecord | null;
  photoUrl: string | null;
  mediaSources: MediaSource[];
  step: Step;
  setStep: (step: Step) => void;
  notice: string | null;
  setNotice: (notice: string | null) => void;
  busy: string | null;
  saveState: "saved" | "saving" | "local";
  canUndo: boolean;
  undo: () => void;
  beginSurfaceEdit: () => void;
  openProject: (id: string) => Promise<void>;
  closeProject: () => void;
  createFromBlob: (blob: Blob, name: string) => Promise<void>;
  loadSample: () => Promise<void>;
  replacePhoto: (blob: Blob) => Promise<void>;
  rename: (name: string) => void;
  removeProject: (id: string) => Promise<void>;
  setSurfaces: (surfaces: Surface[]) => void;
  patchSurface: (id: string, patch: Partial<Surface>) => void;
  setCalibration: (calibration: Calibration) => void;
  savePreset: (name: string) => void;
  applyPreset: (id: string) => void;
  deletePreset: (id: string) => void;
  addMediaFile: (file: File) => Promise<string>;
  setActiveScene: (id: string) => void;
  updateScene: (id: string, patch: Partial<Scene>) => void;
  addScene: () => void;
  deleteScene: (id: string) => void;
  customizeActive: () => void;
  resetActiveScene: () => void;
  setContent: (target: string, content: Content) => void;
  applyDesign: (theme: ShowTheme) => void;
  importFile: (file: File) => Promise<void>;
  exportCurrent: () => Promise<void>;
  setBusy: (busy: string | null) => void;
  commitShow: (projectId: string, assets: MediaAsset[], scenes: Scene[], plate: ScenePlate) => Promise<boolean>;
  realignShow: (patch: Partial<Pick<ScenePlate, "x" | "y" | "scale" | "opacity" | "motion">>) => void;
};

const ProjectContext = createContext<ProjectContextValue | null>(null);

export function useProject() {
  const value = useContext(ProjectContext);
  if (!value) throw new Error("useProject must be used inside Lumen");
  return value;
}

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [record, setRecord] = useState<ProjectRecord | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [mediaSources, setMediaSources] = useState<MediaSource[]>([]);
  const [step, setStep] = useState<Step>("capture");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "local">("saved");
  const [canUndo, setCanUndo] = useState(false);
  const dirty = useRef(false);
  const history = useRef<Surface[][]>([]);
  const recordRef = useRef<ProjectRecord | null>(null);
  useEffect(() => {
    recordRef.current = record;
  });

  useEffect(() => {
    listProjects()
      .then(setProjects)
      .catch(() => setNotice("This browser blocked local saving. You can still map, then export a file."))
      .finally(() => setReady(true));
  }, []);

  function syncMedia(next: ProjectRecord | null) {
    setPhotoUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return next ? URL.createObjectURL(next.photo) : null;
    });
    setMediaSources((current) => {
      current.forEach((source) => URL.revokeObjectURL(source.url));
      if (!next) return [];
      return next.media.map((asset) => ({
        id: asset.id,
        url: URL.createObjectURL(asset.blob),
        mime: asset.mime,
        name: asset.name,
      }));
    });
  }

  useEffect(() => {
    if (!record || !dirty.current) return;
    const snapshot = record;
    const timer = window.setTimeout(() => {
      setSaveState("saving");
      saveProject(snapshot, { blobs: false })
        .then(() => {
          if (recordRef.current?.data.id === snapshot.data.id) setSaveState("saved");
          setProjects((current) =>
            current.map((item) =>
              item.id === snapshot.data.id
                ? { ...item, name: snapshot.data.name, updatedAt: snapshot.data.updatedAt, surfaceCount: snapshot.data.surfaces.length }
                : item,
            ),
          );
        })
        .catch(() => setSaveState("local"));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [record]);

  function updateData(patch: Partial<ProjectData>) {
    dirty.current = true;
    setRecord((current) => {
      if (!current) return current;
      return { ...current, data: { ...current.data, ...patch, updatedAt: Date.now() } };
    });
  }

  async function persist(next: ProjectRecord) {
    dirty.current = false;
    setRecord(next);
    syncMedia(next);
    try {
      await saveProject(next, { blobs: true, thumb: next.thumb });
      setProjects(await listProjects());
      setSaveState("saved");
    } catch {
      setSaveState("local");
      setNotice("Couldn't write to on-phone storage. Export the project before you leave.");
    }
  }

  async function remember(next: ProjectRecord) {
    history.current = [];
    setCanUndo(false);
    await persist(next);
  }

  async function build(blob: Blob, name: string, previous?: ProjectRecord) {
    setBusy("Reading the facade…");
    try {
      const raster = await rasterFromBlob(blob);
      const drafts = detectSurfaces(raster);
      const data = createProject(name, drafts);
      if (previous) {
        data.id = previous.data.id;
        data.createdAt = previous.data.createdAt;
        data.name = previous.data.name;
      }
      const thumb = await thumbFromBlob(blob).catch(() => undefined);
      const next: ProjectRecord = { data, photo: blob, media: [], thumb };
      await remember(next);
      setStep(drafts.some((draft) => draft.kind === "window" || draft.kind === "door") ? "map" : "map");
      const windows = drafts.filter((draft) => draft.kind === "window").length;
      setNotice(
        windows
          ? `Mapped ${windows} window${windows === 1 ? "" : "s"} plus the larger planes. Drag any corner that missed.`
          : "The automatic pass didn't find windows. Use Tap mask and touch each pane.",
      );
    } finally {
      setBusy(null);
    }
  }

  const value = useMemo<ProjectContextValue>(() => {
    return {
      ready,
      projects,
      record,
      photoUrl,
      mediaSources,
      step,
      setStep,
      notice,
      setNotice,
      busy,
      saveState,
      canUndo,
      undo: () => {
        const prev = history.current.pop();
        if (!prev) return;
        updateData({ surfaces: prev });
        setCanUndo(history.current.length > 0);
      },
      beginSurfaceEdit: () => {
        const live = recordRef.current;
        if (!live) return;
        history.current.push(live.data.surfaces.map((surface) => ({ ...surface, points: surface.points.map((point) => ({ ...point })), content: { ...surface.content } })));
        if (history.current.length > 30) history.current.shift();
        setCanUndo(true);
      },
      openProject: async (id: string) => {
        setBusy("Opening project…");
        try {
          const loaded = await loadProject(id);
          if (!loaded) {
            setNotice("That project is no longer on this phone.");
            setProjects(await listProjects());
            return;
          }
          dirty.current = false;
          history.current = [];
          setCanUndo(false);
          setRecord(loaded);
          syncMedia(loaded);
          setStep(loaded.data.surfaces.length ? "map" : "capture");
        } finally {
          setBusy(null);
        }
      },
      closeProject: () => {
        setRecord(null);
        syncMedia(null);
        setStep("capture");
      },
      createFromBlob: (blob, name) => build(blob, name),
      loadSample: async () => {
        const response = await fetch(withBase("/sample-house.jpg"));
        if (!response.ok) throw new Error("Sample photo missing");
        await build(await response.blob(), "Sample house");
      },
      replacePhoto: async (blob: Blob) => {
        if (!recordRef.current) {
          await build(blob, "House");
          return;
        }
        await build(blob, recordRef.current.data.name, recordRef.current);
      },
      rename: (name: string) => updateData({ name: name.trim() || "Untitled house" }),
      removeProject: async (id: string) => {
        await deleteProject(id).catch(() => undefined);
        if (recordRef.current?.data.id === id) {
          setRecord(null);
          syncMedia(null);
        }
        setProjects(await listProjects().catch(() => []));
      },
      setSurfaces: (surfaces: Surface[]) => updateData({ surfaces }),
      patchSurface: (id: string, patch: Partial<Surface>) => {
        const live = recordRef.current;
        if (!live) return;
        updateData({ surfaces: live.data.surfaces.map((surface) => (surface.id === id ? { ...surface, ...patch } : surface)) });
      },
      setCalibration: (calibration: Calibration) => updateData({ calibration }),
      savePreset: (name: string) => {
        const live = recordRef.current;
        if (!live) return;
        updateData({ presets: [...live.data.presets, presetFromCalibration(name, live.data.calibration)] });
      },
      applyPreset: (id: string) => {
        const live = recordRef.current;
        const preset = live?.data.presets.find((item) => item.id === id);
        if (!preset) return;
        updateData({ calibration: cloneCalibration(preset.calibration) });
      },
      deletePreset: (id: string) => {
        const live = recordRef.current;
        if (!live) return;
        updateData({ presets: live.data.presets.filter((item) => item.id !== id) });
      },
      addMediaFile: async (file: File) => {
        const live = recordRef.current;
        if (!live) throw new Error("Open a project first");
        const asset: MediaAsset = { id: uid("med"), name: file.name, mime: file.type || "application/octet-stream", blob: file };
        const next = { ...live, media: [...live.media, asset] };
        setRecord(next);
        recordRef.current = next;
        syncMedia(next);
        await saveMedia(live.data.id, asset).catch(() => setSaveState("local"));
        return asset.id;
      },
      setActiveScene: (id: string) => updateData({ activeSceneId: id }),
      updateScene: (id: string, patch: Partial<Scene>) => {
        const live = recordRef.current;
        if (!live) return;
        updateData({ scenes: live.data.scenes.map((scene) => (scene.id === id ? { ...scene, ...patch } : scene)) });
      },
      addScene: () => {
        const live = recordRef.current;
        if (!live) return;
        const active = live.data.scenes.find((scene) => scene.id === live.data.activeSceneId) ?? live.data.scenes[0];
        const scene = active ? duplicateScene(active, `Scene ${live.data.scenes.length + 1}`) : emptyScene(`Scene ${live.data.scenes.length + 1}`);
        updateData({ scenes: [...live.data.scenes, scene], activeSceneId: scene.id });
      },
      deleteScene: (id: string) => {
        const live = recordRef.current;
        if (!live || live.data.scenes.length < 2) return;
        const scenes = live.data.scenes.filter((scene) => scene.id !== id);
        updateData({ scenes, activeSceneId: live.data.activeSceneId === id ? scenes[0].id : live.data.activeSceneId });
      },
      customizeActive: () => {
        const live = recordRef.current;
        if (!live) return;
        updateData({
          scenes: live.data.scenes.map((scene) => (scene.id === live.data.activeSceneId ? customizeScene(scene, live.data.surfaces) : scene)),
        });
      },
      resetActiveScene: () => {
        const live = recordRef.current;
        if (!live) return;
        updateData({
          scenes: live.data.scenes.map((scene) =>
            scene.id === live.data.activeSceneId ? { ...scene, customized: false, overrides: {} } : scene,
          ),
        });
      },
      applyDesign: (theme: ShowTheme) => {
        const live = recordRef.current;
        if (!live) return;
        const plate = currentPlate(live.data);
        const scenes = designShow(live.data.surfaces, theme, plate);
        updateData({ scenes, activeSceneId: scenes[0]?.id ?? live.data.activeSceneId, scenePlate: plate });
      },
      setBusy,
      commitShow: async (projectId, assets, scenes, plate) => {
        const live = recordRef.current;
        if (!live || live.data.id !== projectId) return false;
        const media = [...live.media.filter((item) => !assets.some((asset) => asset.id === item.id)), ...assets];
        await persist({
          ...live,
          media,
          data: {
            ...live.data,
            scenes,
            activeSceneId: scenes[0]?.id ?? live.data.activeSceneId,
            scenePlate: plate,
            updatedAt: Date.now(),
          },
        });
        return recordRef.current?.data.id === projectId;
      },
      realignShow: (patch) => {
        const live = recordRef.current;
        if (!live) return;
        const scenes = realignScenes(live.data.scenes, live.data.surfaces, patch);
        const base = currentPlate(live.data);
        updateData({ scenes, scenePlate: base ? { ...base, ...patch } : (scenes.find((scene) => scene.plate)?.plate ?? null) });
      },
      setContent: (target: string, content: Content) => {
        const live = recordRef.current;
        if (!live) return;
        const scene = live.data.scenes.find((item) => item.id === live.data.activeSceneId);
        if (target === "backdrop") {
          updateData({ backdrop: content });
          return;
        }
        const ids = target === "all" ? live.data.surfaces.map((surface) => surface.id) : [target];
        if (scene?.customized) {
          const overrides = { ...scene.overrides };
          for (const id of ids) overrides[id] = cloneContent(content);
          updateData({ scenes: live.data.scenes.map((item) => (item.id === scene.id ? { ...item, overrides } : item)) });
          return;
        }
        updateData({
          surfaces: live.data.surfaces.map((surface) => (ids.includes(surface.id) ? { ...surface, content: cloneContent(content) } : surface)),
        });
      },
      importFile: async (file: File) => {
        setBusy("Importing…");
        try {
          const imported = await importProjectFile(file);
          imported.data.id = uid("prj");
          imported.data.updatedAt = Date.now();
          const thumb = await thumbFromBlob(imported.photo).catch(() => undefined);
          await remember({ ...imported, thumb });
          setStep("map");
          setNotice(`Imported ${imported.data.name}.`);
        } catch (error) {
          setNotice(error instanceof Error ? error.message : "Could not import that file");
        } finally {
          setBusy(null);
        }
      },
      exportCurrent: async () => {
        const live = recordRef.current;
        if (!live) return;
        const blob = await exportProjectFile(live);
        downloadBlob(blob, `${safeName(live.data.name)}.lumen.zip`);
      },
    };
    // build closes over latest helpers; the provider rerenders on state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, projects, record, photoUrl, mediaSources, step, notice, busy, saveState, canUndo]);

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}
