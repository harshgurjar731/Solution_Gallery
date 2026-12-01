import { useQuery } from "@tanstack/react-query";
import { Film, Layers, Paperclip, Rocket, Search, SearchX, UserX } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useLocation, useNavigationType, useSearchParams } from "react-router-dom";
import { LoadError, useRetry } from "@/components/LoadError";
import { ButtonLink } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { Badge, CoverPlaceholder, EmptyState, Skeleton } from "@/components/ui/Misc";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn, timeAgo } from "@/lib/format";
import { useDocumentTitle } from "@/lib/theme";
import type { ProjectBrief, SolutionCard } from "@/lib/types";
import { useViewAs } from "@/lib/viewAs";

export function SolutionTile({ s, to }: { s: SolutionCard; to: string }) {
  return (
    <Link to={to} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface transition hover:border-brand-500">
      <div className="relative aspect-[16/9] overflow-hidden border-b border-line">
        {s.cover_url ? (
          <img src={s.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <CoverPlaceholder name={s.name} color={s.project.color} className="h-full w-full text-5xl" />
        )}
        {s.status === "draft" && (
          <span className="absolute left-3 top-3 rounded-full bg-surface">
            <Badge tone="warning">Draft</Badge>
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <h2 className="line-clamp-2 text-[17px] font-bold text-fg transition group-hover:text-brand-700 dark:group-hover:text-brand-300">{s.name}</h2>
        <p className="mt-1.5 line-clamp-2 min-h-10 text-sm text-fg-muted">{s.tagline || "Explore this solution's demos and resources."}</p>
        <div className="mb-4 mt-3 flex flex-wrap items-center gap-1.5">
          <Badge color={s.project.color}>{s.project.name}</Badge>
          {s.tags.slice(0, 3).map((t) => (
            <span key={t} className="px-1 text-xs font-medium text-fg-muted">
              #{t}
            </span>
          ))}
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-4 text-xs font-medium text-fg-muted [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5 [&>span]:whitespace-nowrap">
          <span>
            <Film className="h-3.5 w-3.5" aria-hidden /> {s.video_count} video{s.video_count === 1 ? "" : "s"}
          </span>
          <span>
            <Paperclip className="h-3.5 w-3.5" aria-hidden /> {s.asset_count} asset{s.asset_count === 1 ? "" : "s"}
          </span>
          {s.has_try_url && (
            <span className="text-emerald-700 dark:text-emerald-400">
              <Rocket className="h-3.5 w-3.5" aria-hidden /> Live demo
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
  const viewAs = useViewAs();
  const [params, setParams] = useSearchParams();
  const project = params.get("project") ?? "";

  // The address also has the search, but it updates too late to be the input's value: the cursor would jump to the
  // end. Typing replaces the address, so any other change (a link, Back or Forward) is a different search to show.
  const location = useLocation();
  const navigation = useNavigationType();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [seen, setSeen] = useState(location.key);
  if (location.key !== seen) {
    setSeen(location.key);
    if (navigation !== "REPLACE") setQ(params.get("q") ?? "");
  }

  const solutions = useQuery({
    queryKey: ["gallery", viewAs.value],
    queryFn: () => api.get<SolutionCard[]>(`/api/gallery/solutions${viewAs.query}`),
    ...viewAs.queryOptions,
  });
  const projects = useQuery({
    queryKey: ["gallery-projects", viewAs.value],
    queryFn: () => api.get<ProjectBrief[]>(`/api/gallery/projects${viewAs.query}`),
    ...viewAs.queryOptions,
  });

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

  const total = solutions.data?.length ?? 0;
  const { retrying, retry } = useRetry(solutions, projects);
  const failed = total === 0 && (solutions.isError || retrying);
  const rejected = viewAs.value !== null && solutions.error instanceof ApiError && [400, 404].includes(solutions.error.status);

  return (
    <div className="animate-fade-in">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold sm:text-[28px]">Solutions</h1>
          {/* Invisible, not removed, until the count is known: "0 solutions" would be wrong, and removing it would shift the page */}
          <p className={cn("mt-1 text-sm text-fg-muted", (failed || !solutions.data) && "invisible")}>
            {total} solution{total === 1 ? "" : "s"} ready to present
          </p>
        </div>
        <div className="w-full sm:max-w-sm">
          <Input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              set("q", e.target.value);
            }}
            placeholder="Search solutions, industries, tags…"
            leading={<Search className="h-4 w-4" />}
            className="h-11"
            aria-label="Search solutions"
          />
        </div>
      </div>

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
                  active ? "border-transparent bg-fg text-bg" : "border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg",
                )}
              >
                {p.color && <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />}
                {p.name}
              </button>
            );
          })}
        </div>
      )}

      {rejected ? (
        <EmptyState icon={UserX} title="We can't show this view" description={solutions.error?.message} action={<ButtonLink to="/">Exit to admin view</ButtonLink>} />
      ) : failed ? (
        <LoadError title="We couldn't load your solutions" retrying={retrying} onRetry={retry} />
      ) : solutions.isLoading ? (
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-2xl border border-line bg-surface">
              <Skeleton className="aspect-video rounded-none" />
              <div className="space-y-3 p-5">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : total === 0 && viewAs.value !== null ? (
        <EmptyState
          icon={Layers}
          title="This audience can't see any solutions"
          description="In the admin console, select solutions and choose Give access. Solutions also need to be published."
          action={<ButtonLink to="/admin/solutions">Go to solutions</ButtonLink>}
        />
      ) : total === 0 && user?.is_admin ? (
        <EmptyState
          icon={Layers}
          title="No published solutions yet"
          description="Create a solution or open a draft, then choose Publish. It will appear here."
          action={<ButtonLink to="/admin/solutions">Go to solutions</ButtonLink>}
        />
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
          {filtered.map((s) => (
            <SolutionTile key={s.id} s={s} to={viewAs.link(`/solutions/${s.id}`)} />
          ))}
        </div>
      )}
    </div>
  );
}
