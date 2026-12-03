import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, Film, ImagePlus, Link2, Loader2, Paperclip, Pencil, Star, Trash2, UploadCloud, X } from "lucide-react";
import { useCallback, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { AssetThumb, Badge, EmptyState, KIND_META } from "@/components/ui/Misc";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { useQuery } from "@tanstack/react-query";
import { api, errorMessage } from "@/lib/api";
import { uploadAssetDirect } from "@/lib/blobUpload";
import { cn, formatBytes } from "@/lib/format";
import { makeClientThumbnail } from "@/lib/thumbs";
import type { Asset, AssetKind, SolutionAdmin } from "@/lib/types";

interface QueueItem {
  key: string;
  file: File;
  progress: number;
  status: "queued" | "preparing" | "uploading" | "finalizing" | "done" | "error" | "cancelled";
  error?: string;
}

const PARALLEL_FILES = 2;

function LinkModal({ solutionId, onClose, onDone }: { solutionId: string; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [kind, setKind] = useState<AssetKind>("video");
  const [busy, setBusy] = useState(false);
  const valid = title.trim() && /^https?:\/\/\S+$/i.test(url);
  return (
    <Modal
      open
      onClose={onClose}
      title="Add a link"
      description="Embed a YouTube or Vimeo video, or link to an external resource."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={busy}
            disabled={!valid}
            onClick={async () => {
              setBusy(true);
              try {
                await api.post(`/api/admin/solutions/${solutionId}/assets/link`, { title, url, kind });
                toast.success("Link added");
                onDone();
                onClose();
              } catch (e) {
                toast.error(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Add link
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Type">
          <Select value={kind} onChange={(e) => setKind(e.target.value as AssetKind)}>
            <option value="video">Demo video (YouTube / Vimeo)</option>
            <option value="link">Web link</option>
            <option value="document">Online document</option>
            <option value="presentation">Online presentation</option>
          </Select>
        </Field>
        <Field label="Title" htmlFor="lt" required>
          <Input id="lt" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Product walkthrough" />
        </Field>
        <Field label="URL" htmlFor="lu" required>
          <Input id="lu" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
        </Field>
      </div>
    </Modal>
  );
}

function EditAssetModal({ asset, onClose, onDone }: { asset: Asset; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(asset.title);
  const [description, setDescription] = useState(asset.description ?? "");
  const [kind, setKind] = useState<AssetKind>(asset.kind);
  const [thumb, setThumb] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const preview = thumb ? URL.createObjectURL(thumb) : asset.thumbnail_url;
  return (
    <Modal
      open
      onClose={onClose}
      title="Edit asset"
      description={asset.file_name ?? asset.external_url ?? undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={busy}
            disabled={!title.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await api.patch(`/api/admin/assets/${asset.id}`, { title, description: description || null, kind });
                if (thumb) {
                  const fd = new FormData();
                  fd.append("file", thumb);
                  await api.post(`/api/admin/assets/${asset.id}/thumbnail`, fd);
                }
                toast.success("Asset updated");
                onDone();
                onClose();
              } catch (e) {
                toast.error(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-5 sm:grid-cols-[220px_1fr]">
        <div>
          <AssetThumb asset={{ ...asset, kind, thumbnail_url: preview }} />
          <label className="mt-2 flex cursor-pointer items-center justify-center gap-2 border border-dashed border-line-strong py-2 text-xs font-medium text-fg-muted transition hover:border-brand-400 hover:text-brand-600">
            <ImagePlus className="h-4 w-4" /> Replace thumbnail
            <input type="file" accept="image/*" className="hidden" onChange={(e) => setThumb(e.target.files?.[0] ?? null)} />
          </label>
        </div>
        <div className="space-y-4">
          <Field label="Title" htmlFor="at" required>
            <Input id="at" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Type">
            <Select value={kind} onChange={(e) => setKind(e.target.value as AssetKind)}>
              {(Object.keys(KIND_META) as AssetKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_META[k].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Description" htmlFor="ad">
            <Textarea id="ad" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

const STATUS_LABEL: Record<QueueItem["status"], (p: number) => string> = {
  queued: () => "Waiting…",
  preparing: () => "Generating thumbnail…",
  uploading: (p) => `Uploading ${p}%`,
  finalizing: () => "Finalising…",
  done: () => "Uploaded",
  error: () => "Failed",
  cancelled: () => "Cancelled",
};

export function AssetsTab({ solution, onChange }: { solution: SolutionAdmin; onChange: () => void }) {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [drag, setDrag] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [editing, setEditing] = useState<Asset | null>(null);
  const [deleting, setDeleting] = useState<Asset | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const pending = useRef<QueueItem[]>([]);

  const assets = [...solution.assets].sort((a, b) => a.sort_order - b.sort_order);
  const videos = assets.filter((a) => a.kind === "video");
  const others = assets.filter((a) => a.kind !== "video");

  const patch = (key: string, p: Partial<QueueItem>) => setQueue((q) => q.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const controllers = useRef(new Map<string, AbortController>());
  const storageInfo = useQuery({
    queryKey: ["storage-settings"],
    queryFn: () => api.get<{ backend: string; account_name: string | null; container: string; max_upload_mb: number }>("/api/admin/settings/storage"),
    staleTime: 60_000,
  });

  const maxMb = storageInfo.data?.max_upload_mb;
  const maxSize = maxMb && (maxMb >= 1024 ? `${(maxMb / 1024).toFixed(1).replace(/\.0$/, "")} GB` : `${maxMb} MB`);

  const runOne = useCallback(
    async (item: QueueItem) => {
      const ctrl = new AbortController();
      controllers.current.set(item.key, ctrl);
      try {
        patch(item.key, { status: "preparing" });
        const { thumb, duration } = await makeClientThumbnail(item.file);
        if (ctrl.signal.aborted) throw new DOMException("cancelled", "AbortError");
        await uploadAssetDirect({
          solutionId: solution.id,
          file: item.file,
          title: item.file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "),
          durationSeconds: duration,
          thumbnail: thumb,
          signal: ctrl.signal,
          onPhase: (phase) => patch(item.key, { status: phase }),
          onProgress: (p) => patch(item.key, { progress: p }),
        });
        patch(item.key, { status: "done", progress: 100 });
        onChange();
      } catch (e) {
        if ((e as Error).name === "AbortError") patch(item.key, { status: "cancelled", error: "Cancelled" });
        else patch(item.key, { status: "error", error: errorMessage(e) });
      } finally {
        controllers.current.delete(item.key);
      }
    },
    [solution.id, onChange],
  );

  const pump = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const worker = async () => {
      while (pending.current.length) await runOne(pending.current.shift()!);
    };
    await Promise.all(Array.from({ length: PARALLEL_FILES }, worker));
    busy.current = false;
    setTimeout(() => setQueue((q) => q.filter((i) => i.status !== "done" && i.status !== "cancelled")), 2500);
  }, [runOne]);

  const cancel = (key: string) => {
    pending.current = pending.current.filter((i) => i.key !== key);
    const c = controllers.current.get(key);
    if (c) c.abort();
    else patch(key, { status: "cancelled", error: "Cancelled" });
  };

  const addFiles = (files: FileList | File[]) => {
    const items = Array.from(files).map((file) => ({ key: `${file.name}-${file.size}-${Math.random()}`, file, progress: 0, status: "queued" as const }));
    if (!items.length) return;
    setQueue((q) => [...q, ...items]);
    pending.current.push(...items);
    pump();
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };

  const move = async (list: Asset[], idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    const reordered = [...list];
    [reordered[idx], reordered[target]] = [reordered[target]!, reordered[idx]!];
    const ids = list === videos ? [...reordered, ...others].map((a) => a.id) : [...videos, ...reordered].map((a) => a.id);
    try {
      await api.put(`/api/admin/solutions/${solution.id}/assets/order`, { asset_ids: ids });
      onChange();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const feature = async (a: Asset) => {
    try {
      await api.patch(`/api/admin/assets/${a.id}`, { is_featured: true });
      toast.success(`"${a.title}" is now the main video`);
      onChange();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const RowActions = ({ a, list, i }: { a: Asset; list: Asset[]; i: number }) => (
    <div className="flex items-center gap-0.5">
      <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={i === 0} onClick={() => move(list, i, -1)}>
        <ArrowUp className="h-4 w-4" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Move down" disabled={i === list.length - 1} onClick={() => move(list, i, 1)}>
        <ArrowDown className="h-4 w-4" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Edit ${a.title}`} onClick={() => setEditing(a)}>
        <Pencil className="h-4 w-4" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${a.title}`} className="hover:bg-danger/10 hover:text-danger" onClick={() => setDeleting(a)}>
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Upload zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className={cn(
          "relative overflow-hidden rounded-[22px] border-2 border-dashed p-8 transition-colors duration-[var(--dur-micro)]",
          drag ? "border-brand-600 bg-brand-50" : "shade-ground border-line-strong",
        )}
      >
        <div className="flex max-w-xl flex-col items-start">
          <UploadCloud className="mb-4 h-6 w-6" strokeWidth={1.5} aria-hidden />
          <h3 className="text-xl">Drop demo videos, decks and documents here</h3>
          <p className="mt-2 text-sm text-fg-muted">
            Videos, decks, PDFs, documents, images and more{maxSize && `, up to ${maxSize} per file`}. Thumbnails are created automatically.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button icon={<UploadCloud className="h-4 w-4" />} onClick={() => inputRef.current?.click()}>
              Browse files
            </Button>
            <Button variant="outline" icon={<Link2 className="h-4 w-4" />} onClick={() => setLinkOpen(true)}>
              Add YouTube / link
            </Button>
          </div>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {queue.length > 0 && (
        <ul className="spec-rule divide-y divide-line border-b border-line" aria-live="polite">
          {queue.map((i) => (
            <li key={i.key} className="flex items-center gap-4 py-3">
              {i.status === "done" ? (
                <CheckCircle2 className="h-5 w-5 text-good" />
              ) : i.status === "error" || i.status === "cancelled" ? (
                <AlertCircle className={cn("h-5 w-5", i.status === "error" ? "text-danger" : "text-fg-subtle")} />
              ) : (
                <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate font-medium">{i.file.name}</span>
                  <span className="flex shrink-0 gap-3 text-[13px] text-fg-subtle">
                    <span>{STATUS_LABEL[i.status](i.progress)}</span>
                    <span className="code">{formatBytes(i.file.size)}</span>
                  </span>
                </div>
                {i.status === "error" || i.status === "cancelled" ? (
                  <div className={cn("text-[13px]", i.status === "error" ? "text-danger" : "text-fg-subtle")}>{i.error}</div>
                ) : (
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                    <div className="h-full origin-left rounded-full bg-brand-600 transition-transform duration-[var(--dur-short)]" style={{ transform: `scaleX(${i.progress / 100})` }} />
                  </div>
                )}
              </div>
              {i.status === "error" || i.status === "cancelled" ? (
                <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={() => setQueue((q) => q.filter((x) => x.key !== i.key))}>
                  <X className="h-4 w-4" />
                </Button>
              ) : i.status !== "done" && i.status !== "finalizing" ? (
                <Button variant="ghost" size="sm" onClick={() => cancel(i.key)}>
                  Cancel
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {/* Videos */}
      <section className="spec-rule pt-4">
        <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-xl">Demo videos</h2>
          <span className="code text-sm text-fg-subtle">{videos.length}</span>
          <p className="w-full text-sm text-fg-muted sm:ml-auto sm:w-auto">
            <Star className="mr-1 inline h-3.5 w-3.5 fill-caution text-caution" />
            The main video plays centre-stage; the rest appear under “More demo videos”.
          </p>
        </div>
        {videos.length === 0 ? (
          <EmptyState icon={Film} title="No demo videos yet" description="Upload an MP4 or add a YouTube link." className="py-10" />
        ) : (
          <ul className="space-y-2">
            {videos.map((v, i) => (
              <li key={v.id} className={cn("flex items-center gap-4 rounded-2xl border p-2.5 pr-3 transition-colors duration-[var(--dur-micro)]", v.is_featured ? "border-brand-600 bg-brand-50" : "border-line hover:bg-surface-2")}>
                <AssetThumb asset={v} className="w-36 shrink-0 rounded-xl sm:w-44" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">{v.title}</span>
                    {v.is_featured && (
                      <Badge tone="warning">
                        <Star className="h-3 w-3 fill-current" /> Main video
                      </Badge>
                    )}
                    {v.external_url && <Badge>Embedded</Badge>}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-[13px] text-fg-subtle">
                    {v.file_name ? (
                      <>
                        <span className="truncate">{v.file_name}</span>
                        <span className="code">{formatBytes(v.size_bytes)}</span>
                      </>
                    ) : (
                      <span className="truncate">{v.external_url}</span>
                    )}
                  </div>
                  {!v.is_featured && (
                    <button onClick={() => feature(v)} className="link mt-2 inline-flex items-center gap-1 text-[13px] font-medium">
                      <Star className="h-3.5 w-3.5" /> Set as main video
                    </button>
                  )}
                </div>
                <RowActions a={v} list={videos} i={i} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Other assets */}
      <section className="spec-rule pt-4">
        <div className="mb-4 flex items-baseline gap-3">
          <h2 className="text-xl">Presentations, documents & other assets</h2>
          <span className="code text-sm text-fg-subtle">{others.length}</span>
        </div>
        {others.length === 0 ? (
          <EmptyState icon={Paperclip} title="No other assets" description="Upload pitch decks, PDFs, architecture diagrams…" className="py-10" />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {others.map((a, i) => (
              <div key={a.id} className="overflow-hidden rounded-2xl bg-glass p-1.5 shadow-[var(--edge-light),0_0_0_1px_var(--color-rule-2),var(--shadow-soft)]">
                <AssetThumb asset={a} className="rounded-xl" />
                <div className="p-3">
                  <div className="truncate text-sm font-medium">{a.title}</div>
                  <div className="mt-0.5 flex gap-3 text-[13px] text-fg-subtle">
                    {KIND_META[a.kind].label}
                    {a.size_bytes > 0 && <span className="code ml-auto">{formatBytes(a.size_bytes)}</span>}
                  </div>
                  <div className="mt-2 flex justify-end border-t border-line pt-2">
                    <RowActions a={a} list={others} i={i} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <details className="card px-5 py-4 text-sm text-fg-muted">
        <summary className="cursor-pointer font-medium text-fg">Storage details</summary>
        <dl className="mt-3 grid gap-x-6 gap-y-1 sm:grid-cols-[auto_1fr]">
          {storageInfo.data && (
            <>
              <dt>Stored in</dt>
              <dd className="text-fg">{storageInfo.data.backend === "local" ? "This server" : "Azure Blob Storage"}</dd>
            </>
          )}
          <dt>Folder</dt>
          <dd className="break-all text-fg">
            <code>
              {storageInfo.data?.account_name ? `${storageInfo.data.account_name}/` : ""}
              {storageInfo.data?.backend === "azure" ? `${storageInfo.data.container}/` : ""}
              {solution.storage_prefix}/
            </code>
          </dd>
        </dl>
      </details>

      {linkOpen && <LinkModal solutionId={solution.id} onClose={() => setLinkOpen(false)} onDone={onChange} />}
      {editing && <EditAssetModal asset={editing} onClose={() => setEditing(null)} onDone={onChange} />}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete "${deleting?.title}"?`}
        message="It will be permanently deleted, and no audience will be able to see it."
        onConfirm={async () => {
          try {
            await api.del(`/api/admin/assets/${deleting!.id}`);
            toast.success("Asset deleted");
            onChange();
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      />
    </div>
  );
}
