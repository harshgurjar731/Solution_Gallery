/**
 * Direct browser-to-storage uploads.
 *
 * 1. Ask the API for an upload session (validates the file, returns a short-lived write SAS URL).
 * 2. Upload the bytes straight to Azure Blob Storage in parallel blocks (Put Block + Put Block List),
 *    or with a single PUT when the server uses local disk storage.
 * 3. Tell the API the upload is complete; it verifies the blob and registers the asset.
 */
import { ApiError, api } from "./api";
import type { Asset } from "./types";

interface UploadSession {
  token: string;
  asset_id: string;
  mode: "azure-blocks" | "single-put";
  upload_url: string;
  block_size: number;
  content_type: string;
  kind: string;
  blob_path: string;
}

export type UploadPhase = "preparing" | "uploading" | "finalizing";

export interface DirectUploadOptions {
  solutionId: string;
  file: File;
  title?: string;
  durationSeconds?: number | null;
  thumbnail?: Blob | null;
  onProgress?: (pct: number) => void;
  onPhase?: (phase: UploadPhase) => void;
  signal?: AbortSignal;
}

const PARALLEL_BLOCKS = 4;
const MAX_ATTEMPTS = 4;

export class StorageUploadError extends Error {}

function azureMessage(xml: string): string | null {
  const m = xml.match(/<Message>([\s\S]*?)<\/Message>/);
  return m ? m[1]!.split("\n")[0]!.trim() : null;
}

function xhrPut(url: string, body: Blob, headers: Record<string, string>, onProgress?: (loaded: number) => void, signal?: AbortSignal, sameOrigin = false) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Upload cancelled", "AbortError"));
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.withCredentials = sameOrigin;
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    if (onProgress) xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = azureMessage(xhr.responseText);
      if (!msg) {
        try {
          msg = JSON.parse(xhr.responseText)?.detail;
        } catch {
          /* not JSON */
        }
      }
      const err = new StorageUploadError(msg || `Storage rejected the upload (HTTP ${xhr.status})`);
      (err as StorageUploadError & { status?: number }).status = xhr.status;
      reject(err);
    };
    xhr.onerror = () =>
      reject(
        new StorageUploadError(
          sameOrigin
            ? "Network error while uploading"
            : `Could not reach Blob Storage. Make sure CORS on the storage account allows ${window.location.origin} (Admin → Settings → Storage).`,
        ),
      );
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn: () => Promise<void>, signal?: AbortSignal) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const status = (e as { status?: number }).status ?? 0;
      const retriable = status === 0 || status === 408 || status === 429 || status >= 500;
      if (signal?.aborted || (e as Error).name === "AbortError" || attempt >= MAX_ATTEMPTS || !retriable) throw e;
      await sleep(400 * 2 ** attempt);
    }
  }
}

async function uploadBlocks(s: UploadSession, file: File, onProgress: (pct: number) => void, signal?: AbortSignal) {
  const size = s.block_size || 8 * 1024 * 1024;
  const count = Math.max(1, Math.ceil(file.size / size));
  const ids = Array.from({ length: count }, (_, i) => btoa(`sg-block-${String(i).padStart(6, "0")}`));
  const loaded = new Array<number>(count).fill(0);
  const report = () => onProgress(Math.min(99, Math.round((loaded.reduce((a, b) => a + b, 0) / file.size) * 100)));
  let next = 0;

  const worker = async () => {
    while (next < count) {
      const i = next++;
      const chunk = file.slice(i * size, Math.min(file.size, (i + 1) * size));
      await withRetry(async () => {
        loaded[i] = 0;
        await xhrPut(`${s.upload_url}&comp=block&blockid=${encodeURIComponent(ids[i]!)}`, chunk, {}, (l) => {
          loaded[i] = l;
          report();
        }, signal);
        loaded[i] = chunk.size;
        report();
      }, signal);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_BLOCKS, count) }, worker));

  const xml = `<?xml version="1.0" encoding="utf-8"?><BlockList>${ids.map((id) => `<Latest>${id}</Latest>`).join("")}</BlockList>`;
  await withRetry(
    () => xhrPut(`${s.upload_url}&comp=blocklist`, new Blob([xml], { type: "application/xml" }), { "x-ms-blob-content-type": s.content_type }, undefined, signal),
    signal,
  );
  onProgress(100);
}

async function uploadSingle(s: UploadSession, file: File, onProgress: (pct: number) => void, signal?: AbortSignal) {
  await xhrPut(s.upload_url, file, { "Content-Type": s.content_type }, (l) => onProgress(Math.min(99, Math.round((l / file.size) * 100))), signal, true);
  onProgress(100);
}

export async function uploadAssetDirect(o: DirectUploadOptions): Promise<Asset> {
  const progress = o.onProgress ?? (() => undefined);
  const session = await api.post<UploadSession>(`/api/admin/solutions/${o.solutionId}/assets/upload-session`, {
    file_name: o.file.name,
    content_type: o.file.type || null,
    size_bytes: o.file.size,
  });

  let uploaded = false;
  try {
    o.onPhase?.("uploading");
    if (session.mode === "azure-blocks") await uploadBlocks(session, o.file, progress, o.signal);
    else await uploadSingle(session, o.file, progress, o.signal);
    uploaded = true;

    o.onPhase?.("finalizing");
    const fd = new FormData();
    fd.append("token", session.token);
    if (o.title) fd.append("title", o.title);
    if (o.durationSeconds) fd.append("duration_seconds", String(Math.round(o.durationSeconds)));
    if (o.thumbnail) fd.append("thumbnail", o.thumbnail, "thumbnail.jpg");
    return await api.post<Asset>(`/api/admin/solutions/${o.solutionId}/assets/complete`, fd);
  } catch (e) {
    // Best-effort cleanup of the orphaned blob (uncommitted blocks expire on their own)
    if (uploaded || session.mode === "single-put") api.post("/api/admin/uploads/abort", { token: session.token }).catch(() => undefined);
    if (e instanceof ApiError || e instanceof StorageUploadError || (e as Error).name === "AbortError") throw e;
    throw new StorageUploadError((e as Error).message || "Upload failed");
  }
}
