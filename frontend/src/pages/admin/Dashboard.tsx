import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, FolderKanban, Layers, Plus, UserPlus, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { LoadError, useRetry } from "@/components/LoadError";
import { ButtonLink } from "@/components/ui/Button";
import { Avatar, KIND_META, PageHeader, Skeleton } from "@/components/ui/Misc";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBytes, timeAgo } from "@/lib/format";
import { useDocumentTitle } from "@/lib/theme";
import type { Stats } from "@/lib/types";

/** One cell of the figures row: the label, then the figure in Syne at tabular width, then what it counts */
function Figure({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="plate min-w-0 px-6 py-5">
      <div className="text-[13px] font-medium text-fg-subtle">{label}</div>
      <div className="mt-2 font-display text-[3rem] font-light leading-none tracking-[-0.04em] tabular-nums">{value}</div>
      {sub && <div className="mt-2 text-[13px] text-fg-muted">{sub}</div>}
    </div>
  );
}

export default function Dashboard() {
  useDocumentTitle("Admin dashboard");
  const { user } = useAuth();
  const stats = useQuery({ queryKey: ["stats"], queryFn: () => api.get<Stats>("/api/admin/stats") });
  const { data } = stats;
  const storage = useQuery({
    queryKey: ["storage-settings"],
    queryFn: () => api.get<{ backend: string; healthy: boolean }>("/api/admin/settings/storage"),
  });
  const { retrying, retry } = useRetry(stats, storage);
  // Unknown until it loads, so then only the size is shown
  const location = { azure: " in Azure Blob Storage", local: " on this server" }[storage.data?.backend ?? ""] ?? "";
  const maxViews = Math.max(1, ...(data?.top_solutions.map((t) => t.views) ?? [1]));

  return (
    <div className="animate-fade-in">
      <PageHeader
        title={`Welcome back, ${user?.full_name.split(" ")[0]}`}
        description="Here’s what’s happening across your solution portfolio."
        actions={
          <>
            <ButtonLink to="/admin/users" variant="outline" icon={<UserPlus className="h-4 w-4" />}>
              Onboard user
            </ButtonLink>
            <ButtonLink to="/admin/solutions/new" icon={<Plus className="h-4 w-4" />}>
              New solution
            </ButtonLink>
          </>
        }
      />

      {storage.data && (storage.data.backend !== "azure" || !storage.data.healthy) && (
        <Link
          to="/admin/settings"
          className="group mb-8 flex items-center gap-4 rounded-2xl bg-caution-soft px-5 py-4 text-sm text-fg"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-caution" aria-hidden />
          <span className="flex-1">
            <b>{storage.data.healthy ? "Files are stored on local disk." : "Storage is unreachable."}</b> Connect Azure Blob Storage for faster uploads and reliable file storage.
          </span>
          <span className="font-medium underline decoration-1 underline-offset-[0.2em] group-hover:decoration-brand-600">Configure</span>
        </Link>
      )}

      {!data && (stats.isError || retrying) ? (
        <LoadError title="We couldn’t load your dashboard" retrying={retrying} onRetry={retry} />
      ) : !data ? (
        <div className="grid gap-4 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-[22px]" />
          ))}
        </div>
      ) : (
        <>
          <section aria-label="Figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Figure label="Solutions" value={data.solutions} sub={`${data.published} published across ${data.projects} projects`} />
            <Figure label="Users" value={data.users} sub={`${data.active_users} active, ${data.roles} audiences`} />
            <Figure label="Views, last 30 days" value={data.views_30d} sub={`${data.tryouts_30d} live demo launches`} />
            <Figure label="Assets stored" value={data.assets} sub={data.storage_bytes ? `${formatBytes(data.storage_bytes)}${location}` : "No uploaded files"} />
          </section>

          <div className="mt-12 grid gap-x-12 gap-y-12 xl:grid-cols-[1.1fr_1fr]">
            <section>
              <div className="mb-4 flex items-baseline justify-between gap-4">
                <h2 className="text-xl">Most viewed solutions</h2>
                <span className="text-[13px] text-fg-subtle">Last 30 days</span>
              </div>
              {data.top_solutions.length === 0 ? (
                <p className="spec-rule py-10 text-sm text-fg-muted">No views yet. Share solutions with your audience to see engagement here.</p>
              ) : (
                <ol className="spec-rule">
                  {data.top_solutions.map((t, i) => (
                    <li key={t.id} className="border-b border-line">
                      <Link to={`/admin/solutions/${t.id}`} className="group grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl px-1 py-3 transition-colors duration-[var(--dur-micro)] hover:bg-brand-50">
                        <span className="code pl-1 text-sm text-fg-subtle group-hover:text-brand-600">{String(i + 1).padStart(2, "0")}</span>
                        <span className="truncate font-medium">{t.name}</span>
                        <span className="code pr-1 text-sm text-fg-muted">{t.views} views</span>
                        <span className="col-start-2 col-end-4 mt-2 block h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                          <span className="block h-full origin-left rounded-full bg-brand-600" style={{ transform: `scaleX(${t.views / maxViews})` }} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
              <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(["video", "presentation", "document", "image"] as const).map((k) => (
                  <div key={k} className="rounded-2xl bg-surface-2 px-4 py-3">
                    <dt className="text-[13px] font-medium text-fg-subtle">{KIND_META[k].label}s</dt>
                    <dd className="code mt-1 text-lg">{data.asset_kinds[k] ?? 0}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section>
              <h2 className="mb-4 text-xl">Recent activity</h2>
              {data.recent_activity.length === 0 ? (
                <p className="spec-rule py-10 text-sm text-fg-muted">Nothing yet.</p>
              ) : (
                <ol className="spec-rule">
                  {data.recent_activity.map((a) => (
                    <li key={a.id} className="flex gap-3 border-b border-line py-3">
                      <Avatar name={a.user} size={30} />
                      <div className="min-w-0 flex-1 text-sm">
                        <span className="font-medium">{a.user}</span> <span className="text-fg-muted">{a.action}</span>{" "}
                        {a.target && <span className="font-medium">{a.target}</span>}
                      </div>
                      <span className="shrink-0 text-[13px] text-fg-subtle">{timeAgo(a.created_at)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <div className="mt-14 grid gap-8 md:grid-cols-3">
            {[
              { to: "/admin/projects", icon: FolderKanban, title: "Organise projects", text: "Group related solutions and keep storage tidy." },
              { to: "/admin/roles", icon: Users, title: "Define audiences", text: "Create roles like Partners or BFSI customers." },
              { to: "/admin/solutions", icon: Layers, title: "Curate views", text: "Choose exactly which assets each audience sees." },
            ].map((c) => (
              <Link key={c.to} to={c.to} className="plate flex flex-col gap-3 p-6 transition-[box-shadow,transform] duration-[var(--dur-short)] hover:-translate-y-[3px] hover:shadow-[var(--edge-light),var(--shadow-card-hover)]">
                <c.icon className="h-5 w-5 text-brand-600" strokeWidth={1.75} aria-hidden />
                <div className="font-display text-xl leading-tight">{c.title}</div>
                <div className="text-sm text-fg-muted">{c.text}</div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
