import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Field, Select, Switch } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Misc";
import { Modal } from "@/components/ui/Modal";
import { api, errorMessage } from "@/lib/api";
import type { Role, SolutionCard, User } from "@/lib/types";

/** Solution ids. `via_role` is part of `added`. */
interface Result {
  added: string[];
  unchanged: string[];
  via_role: string[];
}

const plural = (n: number) => `${n} solution${n === 1 ? "" : "s"}`;

/** Gives one audience access to several solutions. The summary comes from the same server code that saves it. */
export function BulkAccessDialog({ solutions, onClose }: { solutions: SolutionCard[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [audience, setAudience] = useState("");
  const [options, setOptions] = useState({ show_description: true, show_try_url: true, allow_download: true });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api.get<Role[]>("/api/admin/roles") });
  const users = useQuery({ queryKey: ["users"], queryFn: () => api.get<User[]>("/api/admin/users") });

  const [kind, id] = audience.split(":");
  const target = { solution_ids: solutions.map((s) => s.id), [kind === "user" ? "user_id" : "role_id"]: id };
  const summary = useQuery({
    queryKey: ["access-summary", target],
    queryFn: () => api.post<Result>("/api/admin/solutions/access", { ...target, dry_run: true }),
    enabled: !!audience,
    staleTime: 0,
    gcTime: 0,
  });

  const name = (kind === "user" ? users.data?.find((u) => u.id === id)?.full_name : roles.data?.find((r) => r.id === id)?.name) ?? "This audience";
  const named = (ids: string[]) => solutions.filter((s) => ids.includes(s.id));
  const result = summary.data;
  const ready = !!result && !summary.isFetching && !summary.isError;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const saved = await api.post<Result>("/api/admin/solutions/access", { ...target, ...options });
      for (const key of ["admin-solution", "preview", "gallery", "gallery-solution", "gallery-projects", "stats"]) qc.invalidateQueries({ queryKey: [key] });
      toast.success(`${name} now has access to ${saved.added.length} more solution${saved.added.length === 1 ? "" : "s"}`);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
      summary.refetch();
    }
  }

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={`Give access to ${plural(solutions.length)}`}
      description="This only adds access. Any access people already have stays the same."
      footer={
        <>
          <Button variant="ghost" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} disabled={!ready || result.added.length === 0} onClick={save}>
            {ready && result.added.length > 0 ? `Give access to ${plural(result.added.length)}` : "Give access"}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <Field label="Who should get access?" htmlFor="bulk-audience">
          <Select
            id="bulk-audience"
            value={audience}
            disabled={saving}
            onChange={(e) => {
              setAudience(e.target.value);
              setError(null);
            }}
          >
            <option value="">Choose a role or user…</option>
            <optgroup label="Roles">
              {roles.data?.map((r) => (
                <option key={r.id} value={`role:${r.id}`}>
                  {r.name} ({r.user_count} member{r.user_count === 1 ? "" : "s"})
                </option>
              ))}
            </optgroup>
            <optgroup label="Users">
              {users.data
                ?.filter((u) => !u.is_admin && u.is_active)
                .map((u) => (
                  <option key={u.id} value={`user:${u.id}`}>
                    {u.full_name} — {u.email}
                  </option>
                ))}
            </optgroup>
          </Select>
        </Field>

        <div className="space-y-4">
          <Switch disabled={saving} checked={options.show_description} onChange={(v) => setOptions({ ...options, show_description: v })} label="Show description" />
          <Switch disabled={saving} checked={options.show_try_url} onChange={(v) => setOptions({ ...options, show_try_url: v })} label="Show 'Try out' button" />
          <Switch disabled={saving} checked={options.allow_download} onChange={(v) => setOptions({ ...options, allow_download: v })} label="Allow downloads" />
        </div>

        {audience && (
          <section aria-label="Summary" aria-live="polite" className="rounded-2xl border border-line bg-surface-2 p-4 text-sm">
            {summary.isError ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-rose-700 dark:text-rose-300">{errorMessage(summary.error)}</p>
                <Button variant="outline" size="sm" onClick={() => summary.refetch()}>
                  Try again
                </Button>
              </div>
            ) : !result ? (
              <Skeleton className="h-16" />
            ) : (
              <div className="space-y-4">
                {result.added.length > 0 ? (
                  <Names title={`${name} will get access to ${plural(result.added.length)}`} solutions={named(result.added)}>
                    They'll see all of each solution's assets, including any you add later. They can only see drafts once they're published.
                  </Names>
                ) : (
                  <p className="font-semibold">{name} already has access to all of these, so there's nothing to add.</p>
                )}
                {result.unchanged.length > 0 && result.added.length > 0 && (
                  <Names title={`${plural(result.unchanged.length)} won't change`} solutions={named(result.unchanged)}>
                    {name} already has access to these.
                  </Names>
                )}
                {result.via_role.length > 0 && (
                  <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-900 dark:text-amber-100">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    <Names title={`${name} may see more of ${plural(result.via_role.length)}`} solutions={named(result.via_role)}>
                      They already have access to these through a role. This adds to what the role lets them see or do.
                    </Names>
                  </div>
                )}
              </div>
            )}
          </section>
        )}
        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function Names({ title, solutions, children }: { title: string; solutions: SolutionCard[]; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="font-semibold">{title}</p>
      <ul className="my-1.5 max-h-40 list-disc overflow-y-auto pl-5">
        {solutions.map((s) => (
          <li key={s.id}>
            {s.name}
            {s.status === "draft" && " (draft)"}
          </li>
        ))}
      </ul>
      <p>{children}</p>
    </div>
  );
}
