import type { MediaAsset, ProjectData, ProjectRecord, ProjectSummary } from "./types";

const DB_NAME = "lumen";
const DB_VERSION = 1;

type MetaRecord = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  surfaceCount: number;
  data: ProjectData;
  thumb?: Blob;
};

type BlobRecord = {
  key: string;
  projectId: string;
  role: "photo" | "media";
  blob: Blob;
  mime: string;
  name: string;
  mediaId?: string;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "id" });
      if (!db.objectStoreNames.contains("blobs")) {
        const store = db.createObjectStore("blobs", { keyPath: "key" });
        store.createIndex("projectId", "projectId");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local storage"));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Storage request failed"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Storage transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("Storage transaction aborted"));
  });
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const db = await openDb();
  const rows = await requestToPromise(db.transaction("meta").objectStore("meta").getAll() as IDBRequest<MetaRecord[]>);
  db.close();
  return rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      surfaceCount: row.surfaceCount,
      thumb: row.thumb,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadProject(id: string): Promise<ProjectRecord | null> {
  const db = await openDb();
  const meta = await requestToPromise(db.transaction("meta").objectStore("meta").get(id) as IDBRequest<MetaRecord | undefined>);
  if (!meta) {
    db.close();
    return null;
  }
  const blobs = await requestToPromise(
    db.transaction("blobs").objectStore("blobs").index("projectId").getAll(id) as IDBRequest<BlobRecord[]>,
  );
  db.close();
  const photo = blobs.find((item) => item.role === "photo");
  if (!photo) return null;
  return {
    data: meta.data,
    photo: photo.blob,
    thumb: meta.thumb,
    media: blobs
      .filter((item) => item.role === "media" && item.mediaId)
      .map((item) => ({ id: item.mediaId as string, name: item.name, mime: item.mime, blob: item.blob })),
  };
}

export async function saveProject(record: ProjectRecord, options: { blobs?: boolean; thumb?: Blob } = {}): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["meta", "blobs"], "readwrite");
  const meta: MetaRecord = {
    id: record.data.id,
    name: record.data.name,
    createdAt: record.data.createdAt,
    updatedAt: record.data.updatedAt,
    surfaceCount: record.data.surfaces.length,
    data: record.data,
    thumb: options.thumb ?? record.thumb,
  };
  tx.objectStore("meta").put(meta);
  if (options.blobs !== false) {
    const store = tx.objectStore("blobs");
    store.put({
      key: `${record.data.id}:photo`,
      projectId: record.data.id,
      role: "photo",
      blob: record.photo,
      mime: record.photo.type || "image/jpeg",
      name: "photo",
    } satisfies BlobRecord);
    for (const asset of record.media) store.put(mediaRecord(record.data.id, asset));
  }
  await txDone(tx);
  db.close();
}

function mediaRecord(projectId: string, asset: MediaAsset): BlobRecord {
  return {
    key: `${projectId}:media:${asset.id}`,
    projectId,
    role: "media",
    blob: asset.blob,
    mime: asset.mime,
    name: asset.name,
    mediaId: asset.id,
  };
}

export async function saveMedia(projectId: string, asset: MediaAsset): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("blobs", "readwrite");
  tx.objectStore("blobs").put(mediaRecord(projectId, asset));
  await txDone(tx);
  db.close();
}

export async function deleteMedia(projectId: string, mediaId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("blobs", "readwrite");
  tx.objectStore("blobs").delete(`${projectId}:media:${mediaId}`);
  await txDone(tx);
  db.close();
}

export async function deleteProject(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["meta", "blobs"], "readwrite");
  tx.objectStore("meta").delete(id);
  const index = tx.objectStore("blobs").index("projectId");
  const keys = await requestToPromise(index.getAllKeys(id));
  for (const key of keys) tx.objectStore("blobs").delete(key);
  await txDone(tx);
  db.close();
}
