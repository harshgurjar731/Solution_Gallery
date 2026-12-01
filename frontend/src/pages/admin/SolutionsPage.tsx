import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronRight, Film, Layers, Paperclip, Plus, Rocket, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { LoadError, useRetry } from "@/components/LoadError";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { Badge, CoverPlaceholder, EmptyState, FilterButtons, PageHeader, Skeleton } from "@/components/ui/Misc";
import { ConfirmDialog } from "@/components/ui/Modal";
import { api, ApiError, errorMessage } from "@/lib/api";
import { cn, timeAgo } from "@/lib/format";
import { useDocumentTitle } from "@/lib/theme";
import type { Project, SolutionCard } from "@/lib/types";
import { BulkAccessDialog } from "./BulkAccessDialog";

type Status = SolutionCard["status"];

const byName = (a: SolutionCard, b: SolutionCard) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
const byUpdated = (a: SolutionCard, b: SolutionCard) => Date.parse(a.updated_at) - Date.parse(b.updated_at);

const SORTS = {
  newest: { label: "Recently updated", compare: (a: SolutionCard, b: SolutionCard) => byUpdated(b, a) || byName(a, b) },
  oldest: { label: "Least recently updated", compare: (a: SolutionCard, b: SolutionCard) => byUpdated(a, b) || byName(a, b) },
  name: { label: "Name (A to Z)", compare: byName },
  nameReversed: { label: "Name (Z to A)", compare: (a: SolutionCard, b: SolutionCard) => byName(b, a) },
};

function updateError(e: unknown) {
  if (!(e instanceof ApiError)) return "Couldn't reach the server";
  return e.status === 404 ? "It no longer exists" : errorMessage(e);
}

const plural = (n: number) => `${n} solution${n === 1 ? "" : "s"}`;

function SelectAll({ checked, some, onChange }: { checked: boolean; some: boolean; onChange: (checked: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some && !checked;
  }, [some, checked]);
  return (
    <label className="flex cursor-pointer items-center gap-3 px-4 py-3 text-sm font-semibold text-fg-muted sm:px-5">
      <input ref={ref} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 cursor-pointer accent-brand-600" />
      Select all shown
    </label>
  );
}

/** Asks first, then updates the solutions one by one, so that one failure doesn't stop the rest. */
function useBulkStatus(onDone: (failedIds: string[]) => void) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<{ status: Status; targets: SolutionCard[]; skipped: number } | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const [failures, setFailures] = useState<{ status: Status; items: { id: string; name: string; message: string }[] } | null>(null);

  async function run() {
    const { status, targets } = confirm!;
    const items: NonNullable<typeof failures>["items"] = [];
    setFailures(null);
    for (const [i, s] of targets.entries()) {
      setDone(i);
      try {
        await api.patch(`/api/admin/solutions/${s.id}`, { status });
      } catch (e) {
        items.push({ id: s.id, name: s.name, message: updateError(e) });
      }
    }
    for (const key of ["admin-solutions", "admin-solution", "projects", "gallery", "gallery-solution", "gallery-projects", "stats"]) {
      qc.invalidateQueries({ queryKey: [key] });
    }
    setDone(null);
    const ok = targets.length - items.length;
    if (ok) toast.success(`${plural(ok)} ${status === "published" ? "published" : "unpublished"}`);
    if (items.length) setFailures({ status, items });
    onDone(items.map((x) => x.id));
  }

  return { confirm, setConfirm, done, failures, setFailures, run };
}

export default function SolutionsPage() {
  useDocumentTitle("Solutions");
  const [params, setParams] = useSearchParams();
  const projectId = params.get("project") ?? "";
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | Status>("all");
  const [sort, setSort] = useState<keyof typeof SORTS>("newest");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [givingAccess, setGivingAccess] = useState<SolutionCard[] | null>(null);
  const bulk = useBulkStatus((failedIds) => setPicked(new Set(failedIds)));

  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api.get<Project[]>("/api/admin/projects") });
  const list = useQuery({ queryKey: ["admin-solutions"], queryFn: () => api.get<SolutionCard[]>("/api/admin/solutions") });

  const all = list.data ?? [];
  const filtered = useMemo(() => {
    const n = q.trim().toLowerCase();
    return all
      .filter(
        (s) =>
          (!projectId || s.project.id === projectId) &&
          (status === "all" || s.status === status) &&
          (!n || [s.name, s.tagline, s.industry, ...s.tags].some((v) => v?.toLowerCase().includes(n))),
      )
      .sort(SORTS[sort].compare);
  }, [all, q, status, projectId, sort]);

  // Only what's shown: an action must never change solutions that a filter or search is hiding
  const selected = filtered.filter((s) => picked.has(s.id));
  const toChange = (to: Status) => selected.filter((s) => s.status !== to);
  const ask = (to: Status) => {
    const targets = toChange(to);
    bulk.setConfirm({ status: to, targets, skipped: selected.length - targets.length });
  };
  const pick = (solutions: SolutionCard[], on: boolean) => {
    const next = new Set(picked);
    for (const s of solutions) {
      if (on) next.add(s.id);
      else next.delete(s.id);
    }
    setPicked(next);
  };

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
          <ButtonLink to={`/admin/solutions/new${projectId ? `?project=${projectId}` : ""}`} icon={<Plus className="h-4 w-4" />}>
            New solution
          </ButtonLink>
        }
      />

      <div className="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center">
        <FilterButtons
          label="Filter by status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All", count: count(scoped.length) },
            { value: "published", label: "Published", count: count(scoped.filter((s) => s.status === "published").length) },
            { value: "draft", label: "Drafts", count: count(scoped.filter((s) => s.status === "draft").length) },
          ]}
        />
        <div className="flex flex-1 flex-col gap-3 sm:flex-row xl:justify-end">
          <Select
            value={projectId}
            onChange={(e) => {
              const next = new URLSearchParams(params);
              if (e.target.value) next.set("project", e.target.value);
              else next.delete("project");
              setParams(next, { replace: true });
            }}
            className="sm:max-w-52"
            aria-label="Filter by project"
          >
            <option value="">All projects</option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)} className="sm:max-w-56" aria-label="Sort by">
            {Object.entries(SORTS).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <div className="sm:min-w-0 sm:flex-1 xl:max-w-72">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search solutions…" leading={<Search className="h-4 w-4" />} aria-label="Search" />
          </div>
        </div>
      </div>

      {bulk.failures && (
        <div role="alert" className="mb-5 flex items-start gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-900 dark:text-rose-100">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              {plural(bulk.failures.items.length)} couldn't be {bulk.failures.status === "published" ? "published" : "unpublished"}
            </p>
            <ul className="mt-1.5 list-disc pl-5">
              {bulk.failures.items.map((f) => (
                <li key={f.id}>
                  <b>{f.name}:</b> {f.message}
                </li>
              ))}
            </ul>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={() => bulk.setFailures(null)}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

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
        <div className="card divide-y divide-line overflow-hidden">
          <SelectAll checked={selected.length === filtered.length} some={selected.length > 0} onChange={(on) => pick(filtered, on)} />
          <ul className="divide-y divide-line">
            {filtered.map((s) => (
              <li key={s.id} className={cn("flex items-stretch", picked.has(s.id) && "bg-brand-500/5")}>
                <label className="flex cursor-pointer items-center py-4 pl-4 pr-3 sm:pl-5">
                  <input type="checkbox" checked={picked.has(s.id)} onChange={(e) => pick([s], e.target.checked)} aria-label={`Select ${s.name}`} className="h-5 w-5 cursor-pointer accent-brand-600" />
                </label>
                <Link to={`/admin/solutions/${s.id}`} className="group flex min-w-0 flex-1 items-center gap-4 py-4 pr-4 transition hover:bg-surface-2/60 sm:pr-5">
                  <div className="aspect-video w-28 shrink-0 overflow-hidden rounded-xl bg-surface-3 sm:w-36">
                    {s.cover_url ? (
                      <img src={s.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <CoverPlaceholder name={s.name} color={s.project.color} className="h-full w-full text-2xl" />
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
        </div>
      )}

      <div role="status" className="sr-only">
        {selected.length > 0 && `${plural(selected.length)} selected`}
      </div>
      {selected.length > 0 && (
        <section aria-label="Selected solutions" className="sticky bottom-4 z-10 mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-line-strong bg-surface p-3 pl-4 shadow-lift">
          {/* On the left, so messages in the bottom-right corner don't cover the buttons */}
          <span className="mr-2 text-sm font-semibold">{selected.length} selected</span>
          <Button variant="outline" disabled={!toChange("published").length} onClick={() => ask("published")}>
            Publish
          </Button>
          <Button variant="outline" disabled={!toChange("draft").length} onClick={() => ask("draft")}>
            Unpublish
          </Button>
          <Button onClick={() => setGivingAccess(selected)}>Give access</Button>
          <Button variant="ghost" onClick={() => setPicked(new Set())}>
            Clear
          </Button>
        </section>
      )}

      <ConfirmDialog
        open={!!bulk.confirm}
        // Closing it wouldn't stop the updates, so it stays open until they finish
        onClose={() => bulk.done === null && bulk.setConfirm(null)}
        onConfirm={bulk.run}
        danger={bulk.confirm?.status === "draft"}
        title={`${bulk.confirm?.status === "published" ? "Publish" : "Unpublish"} ${plural(bulk.confirm?.targets.length ?? 0)}?`}
        message={
          bulk.done !== null ? (
            `Updating ${bulk.done + 1} of ${bulk.confirm?.targets.length}…`
          ) : (
            <>
              {bulk.confirm?.status === "published"
                ? "Everyone who has been given access will be able to see them."
                : "They'll become drafts, so customers won't be able to see them."}
              {!!bulk.confirm?.skipped && ` ${plural(bulk.confirm.skipped)} won't change: already ${bulk.confirm.status === "published" ? "published" : "a draft"}.`}
            </>
          )
        }
        confirmLabel={bulk.confirm?.status === "published" ? "Publish" : "Unpublish"}
      />
      {givingAccess && <BulkAccessDialog solutions={givingAccess} onClose={() => setGivingAccess(null)} />}
    </div>
  );
}
