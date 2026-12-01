import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Film, Layers, Paperclip, Plus, Rocket, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LoadError, useRetry } from "@/components/LoadError";
import { ButtonLink } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { Badge, EmptyState, PageHeader, Skeleton, Tabs } from "@/components/ui/Misc";
import { api } from "@/lib/api";
import { gradientFor, timeAgo } from "@/lib/format";
import { useDocumentTitle } from "@/lib/theme";
import type { Project, SolutionCard } from "@/lib/types";

export default function SolutionsPage() {
  useDocumentTitle("Solutions");
  const [params, setParams] = useSearchParams();
  const projectId = params.get("project") ?? "";
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | "published" | "draft">("all");

  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api.get<Project[]>("/api/admin/projects") });
  const list = useQuery({ queryKey: ["admin-solutions"], queryFn: () => api.get<SolutionCard[]>("/api/admin/solutions") });

  const all = list.data ?? [];
  const filtered = useMemo(() => {
    const n = q.trim().toLowerCase();
    return all.filter(
      (s) =>
        (!projectId || s.project.id === projectId) &&
        (status === "all" || s.status === status) &&
        (!n || [s.name, s.tagline, s.industry, ...s.tags].some((v) => v?.toLowerCase().includes(n))),
    );
  }, [all, q, status, projectId]);

  const scoped = all.filter((s) => !projectId || s.project.id === projectId);

  // With no solutions, the projects decide what the empty page says, so it needs both to have loaded
  const { retrying, retry } = useRetry(list, projects);
  const failed = all.length === 0 && (list.isError || projects.isError || retrying);
  const loading = all.length === 0 && (list.isLoading || projects.isLoading);
  const count = (n: number) => (list.data && !failed ? n : undefined);

  return (
    <div className="animate-fade-in">
      <PageHeader
        eyebrow="Portfolio"
        title="Solutions"
        description="Create solutions, upload their assets and decide who sees what."
        actions={
          <ButtonLink to={`/admin/solutions/new${projectId ? `?project=${projectId}` : ""}`} variant="gradient" icon={<Plus className="h-4 w-4" />}>
            New solution
          </ButtonLink>
        }
      />

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center">
        <Tabs
          value={status}
          onChange={setStatus}
          tabs={[
            { value: "all", label: "All", count: count(scoped.length) },
            { value: "published", label: "Published", count: count(scoped.filter((s) => s.status === "published").length) },
            { value: "draft", label: "Drafts", count: count(scoped.filter((s) => s.status === "draft").length) },
          ]}
        />
        <div className="flex flex-1 flex-col gap-3 sm:flex-row lg:justify-end">
          <Select
            value={projectId}
            onChange={(e) => {
              const next = new URLSearchParams(params);
              if (e.target.value) next.set("project", e.target.value);
              else next.delete("project");
              setParams(next, { replace: true });
            }}
            className="sm:w-56"
            aria-label="Filter by project"
          >
            <option value="">All projects</option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <div className="sm:w-72">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search solutions…" leading={<Search className="h-4 w-4" />} aria-label="Search" />
          </div>
        </div>
      </div>

      {failed ? (
        <LoadError title="We couldn't load your solutions" retrying={retrying} onRetry={retry} />
      ) : loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={all.length ? "No solutions match" : "No solutions yet"}
          description={all.length ? "Adjust the filters to see more." : projects.data?.length ? "Create a solution and start uploading demos and decks." : "Create a project first, then add solutions to it."}
          action={
            !all.length && (
              <ButtonLink to={projects.data?.length ? "/admin/solutions/new" : "/admin/projects"} icon={<Plus className="h-4 w-4" />}>
                {projects.data?.length ? "New solution" : "Create a project"}
              </ButtonLink>
            )
          }
        />
      ) : (
        <ul className="card divide-y divide-line overflow-hidden">
          {filtered.map((s) => (
            <li key={s.id}>
              <Link to={`/admin/solutions/${s.id}`} className="group flex items-center gap-4 p-4 transition hover:bg-surface-2/60 sm:px-5">
                <div className="aspect-video w-28 shrink-0 overflow-hidden rounded-xl bg-surface-3 sm:w-36">
                  {s.cover_url ? (
                    <img src={s.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center font-display text-2xl font-extrabold text-white" style={{ background: gradientFor(s.name, s.project.color) }}>
                      {s.name.slice(0, 1)}
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-bold group-hover:text-brand-600 dark:group-hover:text-brand-400">{s.name}</span>
                    <Badge tone={s.status === "published" ? "success" : "warning"}>{s.status === "published" ? "Published" : "Draft"}</Badge>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-sm text-fg-muted">{s.tagline || "No tagline"}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-fg-subtle [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5">
                    <span>
                      <span className="h-2 w-2 rounded-full" style={{ background: s.project.color }} /> {s.project.name}
                    </span>
                    <span>
                      <Film className="h-3.5 w-3.5" /> {s.video_count}
                    </span>
                    <span>
                      <Paperclip className="h-3.5 w-3.5" /> {s.asset_count}
                    </span>
                    {s.has_try_url && (
                      <span>
                        <Rocket className="h-3.5 w-3.5" /> Live demo
                      </span>
                    )}
                    <span>Updated {timeAgo(s.updated_at)}</span>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-fg-subtle transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
