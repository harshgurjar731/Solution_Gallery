import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Check, Plus, Shield, ShieldCheck, Trash2, User as UserIcon } from "lucide-react";
import { useLayoutEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Select, Switch } from "@/components/ui/Field";
import { AssetThumb, Avatar, Badge, EmptyState } from "@/components/ui/Misc";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/format";
import type { Grant, Role, SolutionAdmin, User } from "@/lib/types";

const defaults = { show_description: true, show_try_url: true, allow_download: true, asset_mode: "all" as const, asset_ids: [] as string[] };

function GrantCard({
  grant,
  solution,
  role,
  user,
  onChange,
  onRemove,
}: {
  grant: Grant;
  solution: SolutionAdmin;
  role?: Role;
  user?: User;
  onChange: (g: Grant) => void;
  onRemove: () => void;
}) {
  const set = <K extends keyof Grant>(k: K, v: Grant[K]) => onChange({ ...grant, [k]: v });
  const toggleAsset = (id: string) => set("asset_ids", grant.asset_ids.includes(id) ? grant.asset_ids.filter((x) => x !== id) : [...grant.asset_ids, id]);
  const visibleCount = grant.asset_mode === "all" ? solution.assets.length : grant.asset_ids.length;

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line bg-surface-2/40 px-5 py-4">
        {role ? (
          <span className="flex h-10 w-10 items-center justify-center rounded-xl text-white" style={{ background: role.color }}>
            <Shield className="h-5 w-5" />
          </span>
        ) : (
          <Avatar name={user?.full_name ?? grant.principal_name ?? "?"} size={40} />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 font-bold">
            {role?.name ?? user?.full_name ?? grant.principal_name}
            <Badge tone={role ? "brand" : "neutral"}>{role ? `Role · ${role.user_count} member${role.user_count === 1 ? "" : "s"}` : "User"}</Badge>
          </div>
          <div className="truncate text-xs text-fg-subtle">{user?.email ?? role?.description ?? ""}</div>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Remove access" className="hover:bg-rose-500/10 hover:text-rose-600" onClick={onRemove}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      <div className="grid gap-6 p-5 lg:grid-cols-[280px_1fr]">
        <div className="space-y-4">
          <Switch checked={grant.show_description} onChange={(v) => set("show_description", v)} label="Show description" description="Full markdown write-up" />
          <Switch checked={grant.show_try_url} onChange={(v) => set("show_try_url", v)} label="Show 'Try out' button" description={solution.try_url ? "Opens the live demo" : "No try-out link configured"} disabled={!solution.try_url} />
          <Switch checked={grant.allow_download} onChange={(v) => set("allow_download", v)} label="Allow downloads" description="Otherwise view-only" />
        </div>
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">Visible assets</span>
            <div className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5 text-xs font-semibold">
              {(["all", "selected"] as const).map((m) => (
                <button key={m} onClick={() => set("asset_mode", m)} className={cn("rounded-md px-2.5 py-1 transition", grant.asset_mode === m ? "bg-surface shadow-sm" : "text-fg-muted")}>
                  {m === "all" ? "All (incl. future)" : "Hand-pick"}
                </button>
              ))}
            </div>
            <span className="ml-auto text-xs text-fg-subtle">
              {visibleCount} of {solution.assets.length} visible
            </span>
          </div>
          {solution.assets.length === 0 ? (
            <p className="text-sm text-fg-subtle">Upload assets first to curate this view.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
              {solution.assets.map((a) => {
                const on = grant.asset_mode === "all" || grant.asset_ids.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    disabled={grant.asset_mode === "all"}
                    onClick={() => toggleAsset(a.id)}
                    aria-pressed={on}
                    className={cn(
                      "group relative overflow-hidden rounded-xl border-2 text-left transition disabled:cursor-default",
                      on ? "border-brand-500" : "border-transparent opacity-55 grayscale hover:opacity-80",
                    )}
                  >
                    <AssetThumb asset={a} rounded="rounded-none" />
                    <div className="truncate bg-surface px-2 py-1.5 text-[11.5px] font-semibold">
                      {a.is_featured && "★ "}
                      {a.title}
                    </div>
                    {on && (
                      <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-white shadow">
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function AccessTab({
  solution,
  onSaved,
  onDirtyChange,
}: {
  solution: SolutionAdmin;
  onSaved: (grants: Grant[]) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api.get<Role[]>("/api/admin/roles") });
  const users = useQuery({ queryKey: ["users"], queryFn: () => api.get<User[]>("/api/admin/users") });
  const [grants, setGrants] = useState<Grant[]>(() => solution.grants.map((g) => ({ ...g })));
  const [source, setSource] = useState(solution);
  if (solution !== source) {
    // The solution changed while this tab was open (or hidden). Keep unsaved access changes, minus deleted assets.
    const assetIds = new Set(solution.assets.map((a) => a.id));
    setSource(solution);
    setGrants((all) =>
      sameGrants(all, source.grants)
        ? solution.grants.map((g) => ({ ...g }))
        : all.map((g) => ({ ...g, asset_ids: g.asset_ids.filter((x) => assetIds.has(x)) })),
    );
  }
  const [adding, setAdding] = useState("");
  const [saving, setSaving] = useState(false);

  const roleMap = useMemo(() => new Map((roles.data ?? []).map((r) => [r.id, r])), [roles.data]);
  const userMap = useMemo(() => new Map((users.data ?? []).map((u) => [u.id, u])), [users.data]);
  const dirty = !sameGrants(grants, solution.grants);
  useLayoutEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  const availableRoles = (roles.data ?? []).filter((r) => !grants.some((g) => g.role_id === r.id));
  const availableUsers = (users.data ?? []).filter((u) => !u.is_admin && u.is_active && !grants.some((g) => g.user_id === u.id));

  const add = () => {
    if (!adding) return;
    const [type, id] = adding.split(":");
    setGrants((g) => [...g, { ...defaults, user_id: type === "u" ? id! : null, role_id: type === "r" ? id! : null }]);
    setAdding("");
  };

  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.put<Grant[]>(`/api/admin/solutions/${solution.id}/grants`, { grants: grants.map(strip) });
      toast.success("Access & views saved");
      onSaved(saved);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const reach = new Set<string>();
  grants.forEach((g) => {
    if (g.user_id) reach.add(g.user_id);
    if (g.role_id) (users.data ?? []).forEach((u) => u.roles.some((r) => r.id === g.role_id) && reach.add(u.id));
  });

  return (
    <div className="space-y-5">
      {solution.status === "draft" && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>
            This solution is a <b>draft</b>. Audiences below will only see it after you publish.
          </span>
        </div>
      )}

      <div className="card flex flex-col gap-4 p-5 lg:flex-row lg:items-center">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-600 dark:text-brand-400">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <div className="font-bold">Who can see this solution</div>
            <div className="text-sm text-fg-muted">
              {grants.length} audience{grants.length === 1 ? "" : "s"} · reaches {reach.size} user{reach.size === 1 ? "" : "s"} (plus all admins)
            </div>
          </div>
        </div>
        <div className="flex flex-1 gap-2 lg:justify-end">
          <Select value={adding} onChange={(e) => setAdding(e.target.value)} className="lg:w-72" aria-label="Choose audience to add">
            <option value="">Add a role or user…</option>
            {availableRoles.length > 0 && (
              <optgroup label="Roles">
                {availableRoles.map((r) => (
                  <option key={r.id} value={`r:${r.id}`}>
                    {r.name} ({r.user_count})
                  </option>
                ))}
              </optgroup>
            )}
            {availableUsers.length > 0 && (
              <optgroup label="Individual users">
                {availableUsers.map((u) => (
                  <option key={u.id} value={`u:${u.id}`}>
                    {u.full_name} — {u.email}
                  </option>
                ))}
              </optgroup>
            )}
          </Select>
          <Button variant="outline" icon={<Plus className="h-4 w-4" />} disabled={!adding} onClick={add}>
            Add
          </Button>
        </div>
      </div>

      {grants.length === 0 ? (
        <EmptyState icon={UserIcon} title="Only admins can see this solution" description="Add a role or an individual user, then tailor exactly what they see." />
      ) : (
        grants.map((g, i) => (
          <GrantCard
            key={(g.role_id ?? "") + (g.user_id ?? "")}
            grant={g}
            solution={solution}
            role={g.role_id ? roleMap.get(g.role_id) : undefined}
            user={g.user_id ? userMap.get(g.user_id) : undefined}
            onChange={(ng) => setGrants((all) => all.map((x, j) => (j === i ? ng : x)))}
            onRemove={() => setGrants((all) => all.filter((_, j) => j !== i))}
          />
        ))
      )}

      <div className="sticky bottom-4 z-10 flex justify-end">
        <div className={cn("flex items-center gap-3 rounded-2xl border border-line bg-surface p-2 pl-4 shadow-lift transition", !dirty && "opacity-0 pointer-events-none translate-y-2")}>
          <span className="text-sm font-medium text-fg-muted">Unsaved access changes</span>
          <Button variant="ghost" onClick={() => setGrants(solution.grants.map((g) => ({ ...g })))}>
            Reset
          </Button>
          <Button loading={saving} onClick={save}>
            Save access
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Ignores order: the server may not return grants in the order they were saved. */
function sameGrants(a: Grant[], b: Grant[]) {
  const key = (all: Grant[]) => JSON.stringify(all.map((g) => JSON.stringify(strip(g))).sort());
  return key(a) === key(b);
}

function strip(g: Grant) {
  return {
    user_id: g.user_id,
    role_id: g.role_id,
    show_description: g.show_description,
    show_try_url: g.show_try_url,
    allow_download: g.allow_download,
    asset_mode: g.asset_mode,
    asset_ids: [...g.asset_ids].sort(),
  };
}
