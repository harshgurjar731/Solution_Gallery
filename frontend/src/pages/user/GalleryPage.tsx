import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Film, Layers, Paperclip, Rocket, Search, SearchX, Sparkles } from "lucide-react";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LoadError, useRetry } from "@/components/LoadError";
import { Input } from "@/components/ui/Field";
import { Badge, EmptyState, Skeleton } from "@/components/ui/Misc";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn, gradientFor, timeAgo } from "@/lib/format";
import { useDocumentTitle } from "@/lib/theme";
import type { ProjectBrief, SolutionCard } from "@/lib/types";

export function SolutionTile({ s, to }: { s: SolutionCard; to: string }) {
  return (
    <Link
      to={to}
      className="group flex flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-soft transition duration-300 hover:-translate-y-1 hover:border-brand-400/50 hover:shadow-lift"
    >
      <div className="relative aspect-[16/9] overflow-hidden">
        {s.cover_url ? (
          <img src={s.cover_url} alt="" loading="lazy" className="h-full w-full object-cover transition duration-700 group-hover:scale-105" />
        ) : (
          <div className="relative h-full w-full" style={{ background: gradientFor(s.name, s.project.color) }}>
            <div className="grid-dots absolute inset-0 opacity-30" />
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="font-display text-5xl font-extrabold text-white/90 drop-shadow">{s.name.slice(0, 1).toUpperCase()}</span>
            </div>
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/50 to-transparent opacity-0 transition group-hover:opacity-100" />
        <div className="absolute left-3 top-3 flex gap-1.5">
          <span className="glass inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold text-fg">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.project.color }} />
            {s.project.name}
          </span>
          {s.status === "draft" && <Badge tone="warning" className="glass">Draft</Badge>}
        </div>
        <span className="absolute right-3 top-3 flex h-9 w-9 translate-y-1 items-center justify-center rounded-full bg-white text-slate-900 opacity-0 shadow-lg transition group-hover:translate-y-0 group-hover:opacity-100">
          <ArrowUpRight className="h-4 w-4" />
        </span>
      </div>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="line-clamp-1 text-[17px] font-bold text-fg transition group-hover:text-brand-600 dark:group-hover:text-brand-400">{s.name}</h3>
        <p className="mt-1.5 line-clamp-2 min-h-10 text-sm text-fg-muted">{s.tagline || "Explore this solution's demos and resources."}</p>
        {s.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {s.tags.slice(0, 3).map((t) => (
              <span key={t} className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted">
                #{t}
              </span>
            ))}
          </div>
        )}
        <div className="mt-auto flex items-center gap-4 border-t border-line pt-4 text-xs font-medium text-fg-subtle [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5">
          <span>
            <Film className="h-3.5 w-3.5" /> {s.video_count} video{s.video_count === 1 ? "" : "s"}
          </span>
          <span>
            <Paperclip className="h-3.5 w-3.5" /> {s.asset_count} asset{s.asset_count === 1 ? "" : "s"}
          </span>
          {s.has_try_url && (
            <span className="text-emerald-600 dark:text-emerald-400">
              <Rocket className="h-3.5 w-3.5" /> Live demo
            </span>
          )}
          <span className="ml-auto">{timeAgo(s.updated_at)}</span>
        </div>
      </div>
    </Link>
  );
}

export default function GalleryPage() {
  useDocumentTitle("Gallery");
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const project = params.get("project") ?? "";

  const solutions = useQuery({ queryKey: ["gallery"], queryFn: () => api.get<SolutionCard[]>("/api/gallery/solutions") });
  const projects = useQuery({ queryKey: ["gallery-projects"], queryFn: () => api.get<ProjectBrief[]>("/api/gallery/projects") });

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (solutions.data ?? []).filter((s) => {
      if (project && s.project.slug !== project) return false;
      if (!needle) return true;
      return [s.name, s.tagline, s.industry, s.project.name, ...s.tags].some((v) => v?.toLowerCase().includes(needle));
    });
  }, [solutions.data, q, project]);

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const firstName = user?.full_name.split(" ")[0];
  const total = solutions.data?.length ?? 0;
  const { retrying, retry } = useRetry(solutions, projects);
  const failed = total === 0 && (solutions.isError || retrying);

  return (
    <div className="animate-fade-in">
      {/* Hero */}
      <section className="relative mb-8 overflow-hidden rounded-[28px] border border-line bg-surface px-6 py-10 shadow-soft sm:px-10 sm:py-12">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-1/3 h-72 w-72 rounded-full bg-fuchsia-500/15 blur-3xl" />
        <div className="relative max-w-3xl">
          {/* Invisible, not removed, until the count is known: "0 solutions" would be wrong, and removing it would shift the page */}
          <div
            className={cn(
              "mb-4 inline-flex items-center gap-2 rounded-full border border-brand-500/20 bg-brand-500/10 px-3 py-1 text-xs font-bold text-brand-700 dark:text-brand-300",
              (failed || !solutions.data) && "invisible",
            )}
          >
            <Sparkles className="h-3.5 w-3.5" /> {total} solution{total === 1 ? "" : "s"} curated for you
          </div>
          <h1 className="text-3xl font-extrabold leading-tight sm:text-[40px]">
            Hi {firstName}, <span className="text-brand-gradient">what will you showcase today?</span>
          </h1>
          <p className="mt-3 text-[15px] text-fg-muted sm:text-base">Browse demos, decks and resources — ready to present to your next customer.</p>
          <div className="mt-6 max-w-xl">
            <Input
              type="search"
              value={q}
              onChange={(e) => set("q", e.target.value)}
              placeholder="Search solutions, industries, tags…"
              leading={<Search className="h-4 w-4" />}
              className="h-12 rounded-2xl text-[15px] shadow-soft"
              aria-label="Search solutions"
            />
          </div>
        </div>
      </section>

      {/* Filters */}
      {(projects.data?.length ?? 0) > 1 && (
        <div className="mb-6 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter by project">
          {[{ slug: "", name: "All projects", color: "" }, ...(projects.data ?? [])].map((p) => {
            const active = project === p.slug;
            return (
              <button
                key={p.slug || "all"}
                onClick={() => set("project", p.slug)}
                aria-pressed={active}
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition",
                  active ? "border-transparent bg-fg text-bg shadow-soft" : "border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg",
                )}
              >
                {p.color && <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />}
                {p.name}
              </button>
            );
          })}
        </div>
      )}

      {failed ? (
        <LoadError title="We couldn't load your solutions" retrying={retrying} onRetry={retry} />
      ) : solutions.isLoading ? (
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-3xl border border-line bg-surface">
              <Skeleton className="aspect-video rounded-none" />
              <div className="space-y-3 p-5">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : total === 0 ? (
        <EmptyState
          icon={Layers}
          title="No solutions shared with you yet"
          description="Once an administrator grants you access, your solutions will appear here."
        />
      ) : filtered.length === 0 ? (
        <EmptyState icon={SearchX} title="No matches" description="Try a different search term or clear the filters." />
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {filtered.map((s, i) => (
            <div key={s.id} className="animate-slide-up" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
              <SolutionTile s={s} to={`/solutions/${s.id}`} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
