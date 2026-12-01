import { useQuery } from "@tanstack/react-query";
import { Activity, AlertTriangle, ArrowRight, Eye, FolderKanban, HardDrive, Layers, Plus, Rocket, UserPlus, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { LoadError, useRetry } from "@/components/LoadError";
import { ButtonLink } from "@/components/ui/Button";
import { Avatar, PageHeader, Skeleton } from "@/components/ui/Misc";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBytes, timeAgo } from "@/lib/format";
import { useDocumentTitle } from "@/lib/theme";
import type { Stats } from "@/lib/types";

function StatCard({ label, value, sub, icon: Icon, accent }: { label: string; value: string | number; sub?: string; icon: typeof Users; accent: string }) {
  return (
    <div className="card relative overflow-hidden p-5">
      <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full opacity-15 blur-2xl" style={{ background: accent }} />
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-semibold text-fg-muted">{label}</span>
        <span className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-sm" style={{ background: accent }}>
          <Icon className="h-[18px] w-[18px]" />
        </span>
      </div>
      <div className="mt-3 font-display text-3xl font-extrabold tabular-nums">{value}</div>
      {sub && <div className="mt-1 text-xs text-fg-subtle">{sub}</div>}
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
        eyebrow="Overview"
        title={`Welcome back, ${user?.full_name.split(" ")[0]}`}
        description="Here's what's happening across your solution portfolio."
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
          className="mb-6 flex items-center gap-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-900 transition hover:bg-amber-500/15 dark:text-amber-100"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
          <span className="flex-1">
            <b>{storage.data.healthy ? "Files are stored on local disk." : "Storage is unreachable."}</b> Connect Azure Blob Storage for faster uploads and reliable file storage.
          </span>
          <span className="inline-flex items-center gap-1 font-semibold">
            Configure <ArrowRight className="h-4 w-4" />
          </span>
        </Link>
      )}

      {!data && (stats.isError || retrying) ? (
        <LoadError title="We couldn't load your dashboard" retrying={retrying} onRetry={retry} />
      ) : !data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Solutions" value={data.solutions} sub={`${data.published} published across ${data.projects} projects`} icon={Layers} accent="linear-gradient(135deg,#6366f1,#8b5cf6)" />
            <StatCard label="Users" value={data.users} sub={`${data.active_users} active · ${data.roles} audiences`} icon={Users} accent="linear-gradient(135deg,#0ea5e9,#2563eb)" />
            <StatCard label="Views (30 days)" value={data.views_30d} sub={`${data.tryouts_30d} live demo launches`} icon={Eye} accent="linear-gradient(135deg,#10b981,#0d9488)" />
            <StatCard label="Assets stored" value={data.assets} sub={data.storage_bytes ? `${formatBytes(data.storage_bytes)}${location}` : "No uploaded files"} icon={HardDrive} accent="linear-gradient(135deg,#f97316,#ef4444)" />
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.1fr_1fr]">
            <section className="card p-6">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-bold">
                  <Rocket className="h-4 w-4 text-brand-500" /> Most viewed solutions
                </h2>
                <span className="text-xs text-fg-subtle">Last 30 days</span>
              </div>
              {data.top_solutions.length === 0 ? (
                <p className="py-10 text-center text-sm text-fg-subtle">No views yet. Share solutions with your audience to see engagement here.</p>
              ) : (
                <ul className="space-y-4">
                  {data.top_solutions.map((t, i) => (
                    <li key={t.id}>
                      <Link to={`/admin/solutions/${t.id}`} className="group block">
                        <div className="mb-1.5 flex items-center justify-between text-sm">
                          <span className="flex items-center gap-2.5 font-semibold group-hover:text-brand-600">
                            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-surface-2 text-[11px] font-bold text-fg-muted">{i + 1}</span>
                            {t.name}
                          </span>
                          <span className="tabular-nums text-fg-muted">{t.views} views</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                          <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${(t.views / maxViews) * 100}%` }} />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-6 grid grid-cols-2 gap-3 border-t border-line pt-5 sm:grid-cols-4">
                {(["video", "presentation", "document", "image"] as const).map((k) => (
                  <div key={k} className="rounded-xl bg-surface-2/70 px-3 py-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{k}s</div>
                    <div className="mt-0.5 font-display text-lg font-bold tabular-nums">{data.asset_kinds[k] ?? 0}</div>
                  </div>
                ))}
              </div>
            </section>

            <section className="card p-6">
              <h2 className="mb-5 flex items-center gap-2 font-bold">
                <Activity className="h-4 w-4 text-brand-500" /> Recent activity
              </h2>
              {data.recent_activity.length === 0 ? (
                <p className="py-10 text-center text-sm text-fg-subtle">Nothing yet.</p>
              ) : (
                <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-line">
                  {data.recent_activity.map((a) => (
                    <li key={a.id} className="relative flex gap-3">
                      <Avatar name={a.user} size={32} />
                      <div className="min-w-0 pt-0.5 text-sm">
                        <span className="font-semibold">{a.user}</span> <span className="text-fg-muted">{a.action}</span>{" "}
                        {a.target && <span className="font-medium">{a.target}</span>}
                        <div className="text-xs text-fg-subtle">{timeAgo(a.created_at)}</div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {[
              { to: "/admin/projects", icon: FolderKanban, title: "Organise projects", text: "Group related solutions and keep storage tidy." },
              { to: "/admin/roles", icon: Users, title: "Define audiences", text: "Create roles like Partners or BFSI customers." },
              { to: "/admin/solutions", icon: Layers, title: "Curate views", text: "Choose exactly which assets each audience sees." },
            ].map((c) => (
              <Link key={c.to} to={c.to} className="card group flex items-start gap-4 p-5 transition hover:-translate-y-0.5 hover:shadow-lift">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400">
                  <c.icon className="h-5 w-5" />
                </span>
                <div className="flex-1">
                  <div className="font-bold">{c.title}</div>
                  <div className="mt-0.5 text-sm text-fg-muted">{c.text}</div>
                </div>
                <ArrowRight className="mt-1 h-4 w-4 text-fg-subtle transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
