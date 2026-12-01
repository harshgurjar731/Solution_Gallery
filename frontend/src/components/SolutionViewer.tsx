import { Check, Clock, Download, Expand, Eye, Film, Link2, Paperclip, PlayCircle, Rocket, Share2, Tag } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type Ref } from "react";
import { toast } from "sonner";
import { formatBytes, formatDuration, timeAgo } from "@/lib/format";
import type { Asset, SolutionView } from "@/lib/types";
import { AssetViewer, VideoPlayer } from "./AssetViewer";
import { Markdown } from "./Markdown";
import { Button } from "./ui/Button";
import { AssetThumb, Badge, CoverPlaceholder, EmptyState, KIND_META } from "./ui/Misc";

type TrackAction = "try_out" | "asset_open" | "download";

function SidebarSection({ title, icon: Icon, count, ref, children }: { title: string; icon: typeof Film; count: number; ref?: Ref<HTMLElement>; children: React.ReactNode }) {
  return (
    // tabIndex lets the "Resources" shortcut move focus here; scroll-mt leaves room for the sticky header (see AppShell)
    <section ref={ref} tabIndex={-1} className="card scroll-mt-[calc(var(--header-h,64px)+16px)] p-4" aria-label={title}>
      <h2 className="mb-3 flex items-center gap-2 px-1 text-[15px] font-bold">
        <Icon className="h-4 w-4 text-brand-500" />
        {title}
        <span className="ml-auto rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-subtle">{count}</span>
      </h2>
      {children}
    </section>
  );
}

function VideoListItem({ v, onSelect }: { v: Asset; onSelect: () => void }) {
  return (
    <button onClick={onSelect} className="group flex w-full gap-3 rounded-xl p-1.5 text-left transition hover:bg-surface-2">
      <AssetThumb asset={v} showPlay className="w-40 shrink-0" rounded="rounded-lg" />
      <div className="min-w-0 py-0.5">
        <div className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-fg group-hover:text-brand-600 dark:group-hover:text-brand-400">{v.title}</div>
        {v.description && <div className="mt-1 line-clamp-2 text-xs text-fg-subtle">{v.description}</div>}
        {formatDuration(v.duration_seconds) && (
          <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-fg-subtle">
            <Clock className="h-3 w-3" /> {formatDuration(v.duration_seconds)}
          </div>
        )}
      </div>
    </button>
  );
}

function AssetTile({ a, onOpen, allowDownload, onTrack }: { a: Asset; onOpen: () => void; allowDownload: boolean; onTrack: (x: TrackAction, a: Asset) => void }) {
  const meta = KIND_META[a.kind];
  const Icon = meta.icon;
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-line bg-surface transition hover:-translate-y-0.5 hover:border-brand-400/50 hover:shadow-lift">
      <button onClick={onOpen} className="block w-full text-left" aria-label={`Open ${a.title}`}>
        <AssetThumb asset={a} rounded="rounded-none" />
        <div className="p-3">
          <div className="line-clamp-1 text-[13px] font-semibold text-fg">{a.title}</div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-fg-subtle">
            <Icon className="h-3 w-3" />
            {meta.label}
            {a.size_bytes > 0 && <> · {formatBytes(a.size_bytes)}</>}
          </div>
        </div>
      </button>
      {allowDownload && a.download_url && (
        <a
          href={a.download_url}
          onClick={() => onTrack("download", a)}
          className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-lg bg-black/75 text-white opacity-0 transition hover:bg-black focus:opacity-100 group-hover:opacity-100 any-pointer-coarse:h-11 any-pointer-coarse:w-11 any-pointer-coarse:opacity-100"
          aria-label={`Download ${a.title}`}
          title="Download"
        >
          <Download className="h-4 w-4" />
        </a>
      )}
    </div>
  );
}

export function SolutionViewer({ view, onTrack, preview }: { view: SolutionView; onTrack?: (action: TrackAction, assetId?: string) => void; preview?: boolean }) {
  const videos = useMemo(() => [view.featured_video, ...view.other_videos].filter(Boolean) as Asset[], [view]);
  const [currentId, setCurrentId] = useState<string | null>(view.featured_video?.id ?? null);
  const [openAsset, setOpenAsset] = useState<Asset | null>(null);
  const [autoplay, setAutoplay] = useState(false);
  const [copied, setCopied] = useState(false);
  const playerRef = useRef<HTMLDivElement>(null);
  const resourcesRef = useRef<HTMLElement>(null);

  useEffect(() => setCurrentId(view.featured_video?.id ?? null), [view.id, view.featured_video?.id]);

  const current = videos.find((v) => v.id === currentId) ?? videos[0] ?? null;
  const upNext = videos.filter((v) => v.id !== current?.id);
  const track = (action: TrackAction, a?: Asset) => !preview && onTrack?.(action, a?.id);

  const tryOut = () => {
    if (!view.try_url) return;
    track("try_out");
    window.open(view.try_url, "_blank", "noopener,noreferrer");
  };

  const share = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/solutions/${view.id}`);
      setCopied(true);
      toast.success("Link copied — recipients need access to view it");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy link");
    }
  };

  const showResources = () => {
    resourcesRef.current?.scrollIntoView({ block: "start" });
    resourcesRef.current?.focus({ preventScroll: true });
  };

  const present = () => {
    const el = playerRef.current;
    if (el?.requestFullscreen) el.requestFullscreen().catch(() => undefined);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
      {/* ---------------- Main column ---------------- */}
      <div className="min-w-0 space-y-5">
        <div ref={playerRef} className="scroll-mt-[calc(var(--header-h,64px)+16px)] overflow-hidden rounded-3xl border border-line bg-black shadow-lift">
          {current ? (
            <VideoPlayer asset={current} autoPlay={autoplay} />
          ) : view.cover_url ? (
            <img src={view.cover_url} alt="" className="aspect-video w-full object-cover" />
          ) : (
            <CoverPlaceholder name={view.name} color={view.project.color} className="aspect-video w-full text-7xl" />
          )}
        </div>

        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Badge color={view.project.color}>{view.project.name}</Badge>
            {view.industry && <Badge>{view.industry}</Badge>}
            <span className="text-xs text-fg-subtle">Updated {timeAgo(view.updated_at)}</span>
          </div>
          <h1 className="text-2xl font-extrabold leading-tight sm:text-[32px]">{view.name}</h1>
          {view.tagline && <p className="mt-2 text-base text-fg-muted sm:text-lg">{view.tagline}</p>}

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            {view.try_url && (
              <Button size="lg" onClick={tryOut} icon={<Rocket className="h-[18px] w-[18px]" />}>
                Try out solution
              </Button>
            )}
            {current && (
              <Button variant="outline" size="lg" onClick={present} icon={<Expand className="h-[18px] w-[18px]" />}>
                Present
              </Button>
            )}
            <Button variant="outline" size="lg" onClick={share} icon={copied ? <Check className="h-[18px] w-[18px] text-emerald-500" /> : <Share2 className="h-[18px] w-[18px]" />}>
              {copied ? "Copied" : "Share"}
            </Button>
            {/* On smaller screens, resources come after the whole description */}
            {view.assets.length > 0 && (
              <Button variant="outline" size="lg" onClick={showResources} className="lg:hidden" icon={<Paperclip className="h-[18px] w-[18px]" />}>
                Resources ({view.assets.length})
              </Button>
            )}
          </div>
        </div>

        {current && (
          <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface-2/60 px-4 py-3">
            <PlayCircle className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
            <div className="min-w-0 text-sm">
              <span className="font-semibold text-fg">Now playing: {current.title}</span>
              {current.description && <p className="mt-0.5 text-fg-muted">{current.description}</p>}
            </div>
          </div>
        )}

        {view.description_md ? (
          <article className="card p-6 sm:p-8">
            <Markdown>{view.description_md}</Markdown>
            {view.tags.length > 0 && (
              <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-line pt-5">
                <Tag className="h-4 w-4 text-fg-subtle" />
                {view.tags.map((t) => (
                  <span key={t} className="rounded-lg bg-brand-500/10 px-2.5 py-1 text-xs font-semibold text-brand-700 dark:text-brand-300">
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </article>
        ) : (
          <div className="card flex items-center gap-3 p-6 text-sm text-fg-muted">
            <Eye className="h-5 w-5 text-fg-subtle" /> The detailed description isn't part of your view. Explore the demos and resources instead.
          </div>
        )}
      </div>

      {/* ---------------- Sidebar ---------------- */}
      <aside className="space-y-5 lg:sticky lg:top-[calc(var(--header-h,64px)+24px)] lg:max-h-[calc(100vh-var(--header-h,64px)-46px)] lg:self-start lg:overflow-y-auto lg:pb-2 lg:pr-1">
        {upNext.length > 0 && (
          <SidebarSection title="More demo videos" icon={Film} count={upNext.length}>
            <div className="space-y-1">
              {upNext.map((v) => (
                <VideoListItem
                  key={v.id}
                  v={v}
                  onSelect={() => {
                    setAutoplay(true);
                    setCurrentId(v.id);
                    playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                />
              ))}
            </div>
          </SidebarSection>
        )}

        <SidebarSection ref={resourcesRef} title="Resources" icon={Paperclip} count={view.assets.length}>
          {view.assets.length === 0 ? (
            <EmptyState icon={Link2} title="No resources" description="No additional assets are shared for this solution." className="py-8" />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {view.assets.map((a) => (
                <AssetTile
                  key={a.id}
                  a={a}
                  allowDownload={view.allow_download}
                  onTrack={(x, asset) => track(x, asset)}
                  onOpen={() => {
                    if (a.kind === "link" && a.external_url) {
                      track("asset_open", a);
                      window.open(a.external_url, "_blank", "noopener,noreferrer");
                    } else {
                      track("asset_open", a);
                      setOpenAsset(a);
                    }
                  }}
                />
              ))}
            </div>
          )}
        </SidebarSection>

        {view.try_url && (
          <div className="card p-5">
            <div className="flex items-center gap-2 text-[15px] font-bold">
              <Rocket className="h-4 w-4 text-brand-500" aria-hidden /> See it live
            </div>
            <p className="mt-1 text-sm text-fg-muted">Launch the interactive environment in a new window.</p>
            <Button variant="outline" onClick={tryOut} className="mt-4">
              Try out solution
            </Button>
          </div>
        )}
      </aside>

      <AssetViewer asset={openAsset} onClose={() => setOpenAsset(null)} onTrack={(x, a) => track(x, a)} />
    </div>
  );
}
