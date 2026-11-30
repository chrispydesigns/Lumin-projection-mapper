"use client";

import { useEffect, useRef } from "react";
import { FolderOpen, HelpCircle } from "lucide-react";
import { ProjectProvider, useProject } from "@/components/project-context";
import { Workspace } from "@/components/workspace";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { withBase } from "@/lib/base-path";
import { publishLive } from "@/lib/live";
import type { Step } from "@/lib/types";
import { cn } from "@/lib/utils";

const STEPS: { id: Step; label: string; n: string }[] = [
  { id: "capture", label: "Capture", n: "1" },
  { id: "map", label: "Map", n: "2" },
  { id: "content", label: "Content", n: "3" },
  { id: "calibrate", label: "Align", n: "4" },
  { id: "show", label: "Show", n: "5" },
];

export function LumenApp() {
  return (
    <ProjectProvider>
      <Shell />
    </ProjectProvider>
  );
}

function Shell() {
  const project = useProject();
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register(withBase("/sw.js"), { scope: `${withBase("/")}` }).catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (!project.record) return;
    publishLive(project.record.data);
  }, [project.record]);

  return (
    <div className="mx-auto flex h-dvh max-w-[1400px] flex-col">
      <header className="flex items-center gap-2 px-3 pt-[max(0.6rem,env(safe-area-inset-top))]">
        <Logo />
        {project.record ? (
          <input
            aria-label="Project name"
            value={project.record.data.name}
            onChange={(event) => project.rename(event.target.value)}
            className="min-w-0 flex-1 truncate bg-transparent text-sm font-semibold outline-none"
          />
        ) : (
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Lumen</p>
            <p className="text-xs text-muted-foreground">Projection mapping from the car</p>
          </div>
        )}
        <p className="hidden text-[11px] tracking-wide text-muted-foreground uppercase sm:block">
          {project.saveState === "saving" ? "Saving" : project.saveState === "local" ? "On this phone only" : "Saved"}
        </p>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Projects">
              <FolderOpen />
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogTitle>Projects</DialogTitle>
            <DialogDescription>Saved on this phone. Nothing is uploaded.</DialogDescription>
            <div className="mt-4 grid gap-2">
              {project.projects.length === 0 && <p className="text-sm text-muted-foreground">No saved houses yet.</p>}
              {project.projects.map((item) => (
                <div key={item.id} className="flex items-center gap-2 rounded-xl border border-border p-2">
                  <button className="min-w-0 flex-1 text-left" onClick={() => project.openProject(item.id)}>
                    <span className="block truncate text-sm font-semibold">{item.name}</span>
                    <span className="text-xs text-muted-foreground">{item.surfaceCount} surfaces</span>
                  </button>
                  <Button variant="ghost" size="sm" onClick={() => project.removeProject(item.id)}>
                    Delete
                  </Button>
                </div>
              ))}
              <Button variant="secondary" onClick={() => importRef.current?.click()}>
                Import a .lumen.zip
              </Button>
              {project.record && (
                <Button variant="outline" onClick={() => project.exportCurrent()}>
                  Export this project
                </Button>
              )}
            </div>
          </DialogContent>
        </Dialog>
        <HelpDialog />
      </header>

      {project.notice && (
        <div className="mx-3 mt-2 flex items-start gap-3 rounded-xl border border-primary/30 bg-[#2a2112] px-3 py-2 text-sm">
          <p className="flex-1">{project.notice}</p>
          <button className="text-xs text-primary" onClick={() => project.setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {project.record ? (
        <>
          <nav className="flex gap-1 overflow-x-auto px-3 py-2" aria-label="Steps">
            {STEPS.map((item) => (
              <button
                key={item.id}
                data-testid={`step-${item.id}`}
                onClick={() => project.setStep(item.id)}
                className={cn(
                  "flex h-11 shrink-0 items-center gap-2 rounded-full border px-3 text-sm",
                  project.step === item.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground",
                )}
              >
                <span className="font-mono text-xs">{item.n}</span>
                {item.label}
              </button>
            ))}
          </nav>
          <main className="min-h-0 flex-1">
            <Workspace />
          </main>
        </>
      ) : (
        <Home onImport={() => importRef.current?.click()} onUpload={() => fileRef.current?.click()} />
      )}

      {project.busy && (
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto w-[min(92vw,420px)] rounded-2xl border border-border bg-card px-4 py-3 text-sm shadow-xl">
          {project.busy}
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) project.createFromBlob(file, file.name.replace(/\.[^.]+$/, ""));
        }}
      />
      <input
        ref={importRef}
        data-testid="import-project"
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) project.importFile(file);
        }}
      />
    </div>
  );
}

function Home({ onImport, onUpload }: { onImport: () => void; onUpload: () => void }) {
  const project = useProject();
  const cameraRef = useRef<HTMLInputElement>(null);
  return (
    <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <section className="mt-4 rounded-3xl border border-border bg-[radial-gradient(circle_at_top,#3a2a12,transparent_55%),linear-gradient(#12141c,#0c0e14)] p-5">
        <p className="font-mono text-xs tracking-[0.2em] text-primary uppercase">From the driveway</p>
        <h1 className="mt-2 max-w-sm text-3xl leading-tight font-semibold">Throw light on the house without a laptop.</h1>
        <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
          Photograph the facade from where the projector sits. Lumen finds the windows, door, and walls, then warps the picture until it sits on the real house.
        </p>
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          <Button data-testid="open-sample" size="lg" onClick={() => project.loadSample().catch((error) => project.setNotice(String(error)))}>
            Open the sample house
          </Button>
          <Button data-testid="take-photo" size="lg" variant="secondary" onClick={() => cameraRef.current?.click()}>
            Take a photo
          </Button>
          <Button variant="outline" onClick={onUpload}>
            Upload from the gallery
          </Button>
          <Button variant="outline" onClick={onImport}>
            Import a project
          </Button>
        </div>
      </section>
      {project.projects.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-muted-foreground">On this phone</h2>
          <div className="grid gap-2">
            {project.projects.map((item) => (
              <button
                key={item.id}
                onClick={() => project.openProject(item.id)}
                className="rounded-2xl border border-border bg-card px-4 py-3 text-left"
              >
                <span className="block font-semibold">{item.name}</span>
                <span className="text-xs text-muted-foreground">{item.surfaceCount} surfaces</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <input
        ref={cameraRef}
        data-testid="camera-input"
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) project.createFromBlob(file, "House");
        }}
      />
    </main>
  );
}

function HelpDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="How to use Lumen in the car">
          <HelpCircle />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>In the car</DialogTitle>
        <DialogDescription>A Galaxy A15, a projector, and a dark house.</DialogDescription>
        <div className="mt-4 space-y-3 text-sm leading-6 text-muted-foreground">
          <p>Park facing the facade. Put the projector on a stable box or the dash, as square to the house as you can. Brightness up, dynamic contrast off, optical keystone near zero. Lumen does the warp.</p>
          <p>The A15’s USB-C port does not send video, so a plain USB-C to HDMI adapter will stay dark. Use Smart View or a Chromecast / Miracast stick in the projector’s HDMI port. If the phone screen is mirrored, fullscreen Show is the picture the house sees. If the browser can open a second display, the phone stays the controller.</p>
          <p>Charge the phone if you can. Turn off battery saver and auto-rotate before you align. Photograph the house from the projector’s point of view, map the surfaces, then drag the four corners until the outlines sit on the real windows. If the car rolls, use Quick realign. The masks and the playlist stay put.</p>
          <p>On Content, AI scenes restyle a straightened photo of this house with Grok Imagine. The key stays on the phone. If you would rather make the picture elsewhere, export the facade and import the result. The windows, door, and roof each show their own part of that picture.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#1a140c" />
      <path d="M7 22 L12 10 H20 L25 22" fill="none" stroke="#ffb020" strokeWidth="2" />
      <path d="M16 6 V11" stroke="#5ce1c5" strokeWidth="2" />
    </svg>
  );
}
