import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import { useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "@/lib/api";
import { cn } from "@/lib/format";
import type { Role, User } from "@/lib/types";
import { useViewAs, VIEW_AS } from "@/lib/viewAs";
import { Button } from "./ui/Button";
import { Select } from "./ui/Field";

/** For admins: shows whose view of the gallery this is, and changes it. It stays on screen while viewing as someone else. */
export function ViewAsBar() {
  const { value } = useViewAs();
  const [, setParams] = useSearchParams();
  const select = useRef<HTMLSelectElement>(null);
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api.get<Role[]>("/api/admin/roles") });
  const users = useQuery({ queryKey: ["users"], queryFn: () => api.get<User[]>("/api/admin/users") });
  const viewers = users.data?.filter((u) => !u.is_admin && u.is_active);
  const active = value !== null;

  const change = (next: string) =>
    setParams((params) => {
      if (next) params.set(VIEW_AS, next);
      else params.delete(VIEW_AS);
      params.delete("project"); // they may not see this project, and its filter could be hidden
      return params;
    });

  // Anything not listed (even a blank value) needs its own option. Otherwise the select would show "Admin".
  const listed = roles.data?.some((r) => `role:${r.id}` === value) || viewers?.some((u) => `user:${u.id}` === value);
  const selected = !active ? "" : listed ? value : "unlisted";
  const unlisted = users.data?.find((u) => `user:${u.id}` === value)?.full_name ?? (roles.isLoading || users.isLoading ? "Loading…" : "Unknown audience");

  return (
    <section aria-label="Whose view this is" className={cn("border-b", active ? "sticky top-16 z-20 border-brand-700 bg-brand-600 text-white" : "border-line bg-surface-2 text-fg-muted")}>
      <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Eye className="h-4 w-4 shrink-0" aria-hidden />
        {/* On the smallest phones, the audience's name needs this space more */}
        <label htmlFor="view-as" className="shrink-0 text-sm font-semibold max-[359px]:sr-only">
          {active ? "Viewing as" : "View as"}
        </label>
        <div className="min-w-0 flex-1 sm:max-w-xs">
          <Select ref={select} id="view-as" value={selected} onChange={(e) => change(e.target.value)}>
            <option value="">Admin (every solution)</option>
            {selected === "unlisted" && <option value="unlisted">{unlisted}</option>}
            <optgroup label="Roles">
              {roles.data?.map((r) => (
                <option key={r.id} value={`role:${r.id}`}>
                  {r.name} (role)
                </option>
              ))}
            </optgroup>
            <optgroup label="Users">
              {viewers?.map((u) => (
                <option key={u.id} value={`user:${u.id}`}>
                  {u.full_name} (user)
                </option>
              ))}
            </optgroup>
          </Select>
        </div>
        {active && (
          <Button
            variant="secondary"
            onClick={() => {
              select.current?.focus(); // this button is about to go
              change("");
            }}
          >
            Exit
          </Button>
        )}
      </div>
    </section>
  );
}
