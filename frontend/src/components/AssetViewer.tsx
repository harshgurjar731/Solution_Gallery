import { Download, ExternalLink, FileWarning } from "lucide-react";
import { useEffect, useState } from "react";
import { cn, fileExt, formatBytes } from "@/lib/format";
import type { Asset } from "@/lib/types";
import { Markdown } from "./Markdown";
import { AnchorButton } from "./ui/Button";
import { AssetThumb, Badge, KIND_META, Spinner } from "./ui/Misc";
import { Modal } from "./ui/Modal";

const OFFICE = new Set(["PPT", "PPTX", "PPS", "PPSX", "DOC", "DOCX", "XLS", "XLSX"]);

function isPublicHttps(url: string | null) {
  return !!url && /^https:\/\//i.test(url) && !/localhost|127\.0\.0\.1/.test(url);
}

export function VideoPlayer({ asset, autoPlay, className }: { asset: Asset; autoPlay?: boolean; className?: string }) {
  if (asset.embed_url) {
    return (
      <iframe
        key={asset.id}
        src={asset.embed_url + (autoPlay ? "&autoplay=1" : "")}
        title={asset.title}
        className={cn("aspect-video w-full bg-black", className)}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
      />
    );
  }
  if (asset.url && !asset.external_url) {
    return (
      <video
        key={asset.id}
        src={asset.url}
        poster={asset.thumbnail_url ?? undefined}
        controls
        autoPlay={autoPlay}
        playsInline
        preload="metadata"
        controlsList={asset.download_url ? undefined : "nodownload"}
        onContextMenu={asset.download_url ? undefined : (e) => e.preventDefault()}
        className={cn("aspect-video w-full bg-black", className)}
      />
    );
  }
  return (
    <div className={cn("relative aspect-video w-full", className)}>
      <AssetThumb asset={asset} rounded="rounded-none" className="h-full" />
      <div className="absolute inset-0 flex items-center justify-center bg-black/40">
        <a href={asset.url ?? "#"} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-slate-900 shadow-lg">
          Watch video <ExternalLink className="h-4 w-4" />
        </a>
      </div>
    </div>
  );
}

function TextPreview({ url, markdown }: { url: string; markdown: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then(setText)
      .catch(() => !ctrl.signal.aborted && setFailed(true));
    return () => ctrl.abort();
  }, [url]);
  if (failed) return <iframe src={url} title="Document" className="h-[70vh] w-full rounded-xl border border-line bg-white" />;
  if (text === null)
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner />
      </div>
    );
  return markdown ? (
    <div className="mx-auto max-w-3xl py-2">
      <Markdown>{text}</Markdown>
    </div>
  ) : (
    <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap rounded-xl bg-surface-2 p-5 text-sm">{text}</pre>
  );
}

function Body({ asset }: { asset: Asset }) {
  const ext = fileExt(asset.file_name);
  const ct = asset.content_type ?? "";
  const url = asset.url;

  if (asset.kind === "video") return <VideoPlayer asset={asset} autoPlay className="rounded-2xl" />;
  if (!url) return null;
  if (asset.kind === "image") return <img src={url} alt={asset.title} className="mx-auto max-h-[75vh] rounded-xl object-contain" />;
  if (ct === "application/pdf" || ext === "PDF") return <iframe src={url} title={asset.title} className="h-[75vh] w-full rounded-xl border border-line bg-white" />;
  if (ext === "MD" || ext === "TXT" || ext === "CSV" || ext === "JSON") return <TextPreview url={url} markdown={ext === "MD"} />;
  if (OFFICE.has(ext) && isPublicHttps(url))
    return (
      <iframe
        src={`https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}`}
        title={asset.title}
        className="h-[75vh] w-full rounded-xl border border-line bg-white"
      />
    );

  // Fallback: rich preview card
  const meta = KIND_META[asset.kind];
  return (
    <div className="mx-auto max-w-2xl">
      <AssetThumb asset={asset} className="shadow-lift" />
      <div className="mt-5 flex items-start gap-3 rounded-2xl border border-line bg-surface-2/60 p-4 text-sm text-fg-muted">
        <FileWarning className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
        {asset.kind === "link"
          ? "This resource lives on an external site. Open it in a new tab to continue."
          : `In-browser preview isn't available for this ${meta.label.toLowerCase()} here. Open or download it to view the full file.`}
      </div>
    </div>
  );
}

export function AssetViewer({
  asset,
  onClose,
  onTrack,
}: {
  asset: Asset | null;
  onClose: () => void;
  onTrack?: (action: "download" | "asset_open", asset: Asset) => void;
}) {
  if (!asset) return null;
  const meta = KIND_META[asset.kind];
  const openUrl = asset.external_url || asset.url;
  return (
    <Modal
      open
      onClose={onClose}
      size="full"
      title={
        <span className="flex items-center gap-3">
          {asset.title}
          <Badge tone="brand">{meta.label}</Badge>
        </span>
      }
      description={[asset.file_name, asset.size_bytes ? formatBytes(asset.size_bytes) : null].filter(Boolean).join(" · ") || asset.description}
      footer={
        <>
          {openUrl && (
            <AnchorButton
              href={openUrl}
              target="_blank"
              rel="noopener noreferrer"
              variant="outline"
              icon={<ExternalLink className="h-4 w-4" />}
              onClick={() => onTrack?.("asset_open", asset)}
            >
              Open in new tab
            </AnchorButton>
          )}
          {asset.download_url && (
            <AnchorButton href={asset.download_url} icon={<Download className="h-4 w-4" />} onClick={() => onTrack?.("download", asset)}>
              Download
            </AnchorButton>
          )}
        </>
      }
    >
      {asset.description && asset.file_name && <p className="mb-4 text-sm text-fg-muted">{asset.description}</p>}
      <Body asset={asset} />
    </Modal>
  );
}
