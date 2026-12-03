import { useQuery } from "@tanstack/react-query";
import { Layers, Search, SearchX, UserX } from "lucide-react";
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

/** A sample-drawer plate: the cover edge to edge in an ink frame, the name and counts beneath like a catalogue caption */
export function SolutionTile({ s, to }: { s: SolutionCard; to: string }) {
  return (
    <Link
      to={to}
      className="plate group flex h-full flex-col overflow-hidden transition-[box-shadow,transform] duration-[var(--dur-short)] hover:-translate-y-[3px] hover:shadow-[var(--edge-light),var(--shadow-card-hover)] focus-visible:shadow-[var(--edge-light),var(--shadow-card-hover)]"
    >
      <div className="relative mx-2 mt-2 aspect-[16/10] overflow-hidden rounded-[15px]">
        {s.cover_url ? (
          <img src={s.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <CoverPlaceholder name={s.name} color={s.project.color} className="h-full w-full text-6xl" />
        )}
        {s.status === "draft" && (
          <span className="absolute left-2.5 top-2.5">
            <Badge tone="warning">Draft</Badge>
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col px-5 pb-5 pt-4">
        <h2 className="line-clamp-2 text-[21px] leading-tight text-fg">{s.name}</h2>
        <p className="mt-1.5 line-clamp-2 text-sm text-fg-muted">{s.tagline || "Explore this solution’s demos and resources."}</p>
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-4 text-[13px] text-fg-subtle">
          <Badge color={s.project.color}>{s.project.name}</Badge>
          {s.tags.slice(0, 3).map((t) => (
            <span key={t}>#{t}</span>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[13px] text-fg-muted">
          <span className="code">
            {s.video_count} video{s.video_count === 1 ? "" : "s"}
          </span>
          <span className="code">
            {s.asset_count} asset{s.asset_count === 1 ? "" : "s"}
          </span>
          {s.has_try_url && <span className="font-medium text-good">Live demo</span>}
          <span className="ml-auto text-fg-subtle">{timeAgo(s.updated_at)}</span>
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
      <div className="shade-ground mb-7 flex flex-col gap-5 rounded-[22px] px-6 py-10 sm:flex-row sm:items-end sm:justify-between sm:px-12 sm:py-14">
        <div>
          <h1 className="text-[clamp(2.6rem,1.8rem+2.8vw,4.4rem)] leading-none">Solutions</h1>
          {/* Invisible, not removed, until the count is known: "0 solutions" would be wrong, and removing it would shift the page */}
          <p className={cn("mt-3 text-[15px] text-fg-muted", (failed || !solutions.data) && "invisible")}>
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
        <div className="mb-10 flex overflow-x-auto p-1" role="group" aria-label="Filter by project">
          <div className="flex gap-2">
          {[{ slug: "", name: "All projects", color: "" }, ...(projects.data ?? [])].map((p) => {
            const active = project === p.slug;
            return (
              <button
                key={p.slug || "all"}
                onClick={() => set("project", p.slug)}
                aria-pressed={active}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium transition-[background-color,color,box-shadow] duration-[var(--dur-micro)]",
                  active ? "bg-brand-600 text-on-brand" : "bg-glass text-fg shadow-[var(--edge-light),0_0_0_1px_var(--color-rule)] hover:shadow-[var(--edge-light),0_0_0_1px_var(--color-shade)]",
                )}
              >
                {p.color && <span className="h-2 w-2 rounded-full" style={{ background: p.color }} aria-hidden />}
                {p.name}
              </button>
            );
          })}
          </div>
        </div>
      )}

      {rejected ? (
        <EmptyState icon={UserX} title="We can’t show this view" description={solutions.error?.message} action={<ButtonLink to="/">Exit to admin view</ButtonLink>} />
      ) : failed ? (
        <LoadError title="We couldn’t load your solutions" retrying={retrying} onRetry={retry} />
      ) : solutions.isLoading ? (
        <div className="grid gap-x-7 gap-y-8 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="plate overflow-hidden p-2">
              <Skeleton className="aspect-[16/10] rounded-[15px]" />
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
          title="This audience can’t see any solutions"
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
        <div className="grid gap-x-7 gap-y-8 pb-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {filtered.map((s) => (
            <SolutionTile key={s.id} s={s} to={viewAs.link(`/solutions/${s.id}`)} />
          ))}
        </div>
      )}
    </div>
  );
}
