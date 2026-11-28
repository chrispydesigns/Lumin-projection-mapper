import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { MediaAsset, ProjectData, ProjectRecord } from "./types";

type ExportJson = {
  version: 1;
  data: ProjectData;
  photo: { name: string; mime: string };
  media: { id: string; name: string; mime: string; file: string }[];
};

export async function exportProjectFile(record: ProjectRecord): Promise<Blob> {
  const media = record.media.map((asset) => ({
    id: asset.id,
    name: asset.name,
    mime: asset.mime,
    file: `media/${asset.id}`,
  }));
  const json: ExportJson = {
    version: 1,
    data: record.data,
    photo: { name: "photo", mime: record.photo.type || "image/jpeg" },
    media,
  };
  const files: Record<string, Uint8Array> = {
    "project.json": strToU8(JSON.stringify(json)),
    "photo.bin": new Uint8Array(await record.photo.arrayBuffer()),
  };
  for (const asset of record.media) {
    files[`media/${asset.id}`] = new Uint8Array(await asset.blob.arrayBuffer());
  }
  const zipped = zipSync(files, { level: 6 });
  return new Blob([zipped], { type: "application/zip" });
}

export async function importProjectFile(file: File): Promise<ProjectRecord> {
  const archive = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const raw = archive["project.json"];
  if (!raw) throw new Error("That file is not a Lumen project");
  const parsed = JSON.parse(strFromU8(raw)) as ExportJson;
  if (!parsed?.data || parsed.version !== 1) throw new Error("This project file is from a newer Lumen");
  const photoBytes = archive["photo.bin"];
  if (!photoBytes) throw new Error("The project photo is missing");
  const photo = new Blob([photoBytes.slice()], { type: parsed.photo?.mime || "image/jpeg" });
  const media: MediaAsset[] = [];
  for (const item of parsed.media ?? []) {
    const bytes = archive[item.file];
    if (!bytes) continue;
    media.push({
      id: item.id,
      name: item.name,
      mime: item.mime,
      blob: new Blob([bytes.slice()], { type: item.mime }),
    });
  }
  return { data: parsed.data, photo, media };
}
