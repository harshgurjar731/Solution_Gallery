import { useQuery } from "@tanstack/react-query";
import { EyeOff, MonitorPlay } from "lucide-react";
import { useState } from "react";
import { SolutionViewer } from "@/components/SolutionViewer";
import { Select } from "@/components/ui/Field";
import { EmptyState, Skeleton } from "@/components/ui/Misc";
import { api } from "@/lib/api";
import type { Role, SolutionAdmin, SolutionView, User } from "@/lib/types";

export function PreviewTab({ solution }: { solution: SolutionAdmin }) {
  const [audience, setAudience] = useState("");
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api.get<Role[]>("/api/admin/roles") });
  const users = useQuery({ queryKey: ["users"], queryFn: () => api.get<User[]>("/api/admin/users") });

  const [type, id] = audience ? audience.split(":") : ["", ""];
  const qs = type === "r" ? `?role_id=${id}` : type === "u" ? `?user_id=${id}` : "";
  const preview = useQuery({
    queryKey: ["preview", solution.id, audience, solution.updated_at, solution.grants.length, solution.assets.length],
    queryFn: () => api.get<SolutionView>(`/api/admin/solutions/${solution.id}/preview${qs}`),
    retry: false,
  });

  const grantedRoles = new Set(solution.grants.map((g) => g.role_id).filter(Boolean));
  return (
    <div>
      <div className="card mb-6 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400">
            <MonitorPlay className="h-5 w-5" />
          </span>
          <div>
            <div className="font-bold">Preview as</div>
            <div className="text-xs text-fg-subtle">See exactly what each audience will experience.</div>
          </div>
        </div>
        <Select value={audience} onChange={(e) => setAudience(e.target.value)} className="sm:ml-auto sm:w-80" aria-label="Preview audience">
          <option value="">Administrator (everything)</option>
          <optgroup label="Roles">
            {roles.data?.map((r) => (
              <option key={r.id} value={`r:${r.id}`}>
                {r.name}
                {grantedRoles.has(r.id) ? "" : " — no access"}
              </option>
            ))}
          </optgroup>
          <optgroup label="Users">
            {users.data
              ?.filter((u) => !u.is_admin)
              .map((u) => (
                <option key={u.id} value={`u:${u.id}`}>
                  {u.full_name}
                </option>
              ))}
          </optgroup>
        </Select>
      </div>
      {preview.isLoading ? (
        <Skeleton className="aspect-video max-h-[60vh] w-full rounded-3xl" />
      ) : preview.isError || !preview.data ? (
        <EmptyState icon={EyeOff} title="No access" description="This audience can't see the solution. Grant access in the Access & views tab." />
      ) : (
        <div className="rounded-[28px] border border-dashed border-line-strong bg-mesh p-4 sm:p-6">
          <SolutionViewer view={preview.data} preview />
        </div>
      )}
    </div>
  );
}
