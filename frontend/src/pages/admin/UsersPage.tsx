import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Eye, KeyRound, Layers, Pencil, Search, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Field, Input, Switch } from "@/components/ui/Field";
import { Avatar, Badge, EmptyState, PageHeader, Skeleton, Spinner } from "@/components/ui/Misc";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn, timeAgo } from "@/lib/format";
import { useDocumentTitle } from "@/lib/theme";
import type { Role, SolutionCard, User } from "@/lib/types";

export function RolePicker({ roles, value, onChange }: { roles: Role[]; value: string[]; onChange: (ids: string[]) => void }) {
  if (!roles.length)
    return (
      <p className="text-sm text-fg-subtle">
        No roles yet. <Link to="/admin/roles" className="font-semibold text-brand-600 hover:underline">Create audiences</Link> to grant access in bulk.
      </p>
    );
  return (
    <div className="flex flex-wrap gap-2">
      {roles.map((r) => {
        const on = value.includes(r.id);
        return (
          <button
            key={r.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== r.id) : [...value, r.id])}
            className={cn(
              "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold transition",
              on ? "border-transparent text-white shadow-sm" : "border-line bg-surface text-fg-muted hover:border-line-strong",
            )}
            style={on ? { background: r.color } : undefined}
          >
            {on ? <Check className="h-3.5 w-3.5" /> : <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />}
            {r.name}
          </button>
        );
      })}
    </div>
  );
}

function TempPassword({ email, password, onClose }: { email: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Modal open onClose={onClose} size="sm" title="Share these credentials" description="This temporary password is shown only once. The user will be asked to change it at first sign-in." footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-3 rounded-2xl border border-line bg-surface-2 p-4 font-mono text-sm">
        <div>
          <div className="text-[11px] font-sans font-semibold uppercase tracking-wide text-fg-subtle">Email</div>
          {email}
        </div>
        <div>
          <div className="text-[11px] font-sans font-semibold uppercase tracking-wide text-fg-subtle">Temporary password</div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-base font-bold tracking-wider">{password}</span>
            <Button
              size="sm"
              variant="outline"
              icon={copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              onClick={async () => {
                await navigator.clipboard.writeText(`Email: ${email}\nTemporary password: ${password}\nSign in: ${window.location.origin}/login`);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function UserForm({ user, roles, onClose, onCreated }: { user: User | null; roles: Role[]; onClose: () => void; onCreated: (email: string, pw: string) => void }) {
  const qc = useQueryClient();
  const { user: me } = useAuth();
  const [form, setForm] = useState({
    full_name: user?.full_name ?? "",
    email: user?.email ?? "",
    organization: user?.organization ?? "",
    job_title: user?.job_title ?? "",
    is_admin: user?.is_admin ?? false,
    is_active: user?.is_active ?? true,
    role_ids: user?.roles.map((r) => r.id) ?? [],
    password: "",
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const isSelf = user?.id === me?.id;
  const locked = isSelf || !!user?.credentials_managed;

  const save = useMutation({
    mutationFn: async () => {
      if (user) {
        const { email: _e, password: _p, ...rest } = form;
        return api.patch(`/api/admin/users/${user.id}`, rest);
      }
      return api.post<{ user: User; temporary_password: string | null }>("/api/admin/users", { ...form, password: form.password || null });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["users"] });
      qc.invalidateQueries({ queryKey: ["roles"] });
      toast.success(user ? "User updated" : "User onboarded");
      onClose();
      const created = res as { temporary_password?: string | null } | undefined;
      if (!user && created?.temporary_password) onCreated(form.email, created.temporary_password);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const valid = form.full_name.trim() && /\S+@\S+\.\S+/.test(form.email);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={user ? "Edit user" : "Onboard a user"}
      description={user ? user.email : "Create an account and assign the audiences this person belongs to."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>
            {user ? "Save changes" : "Create user"}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Full name" htmlFor="fn" required>
          <Input id="fn" value={form.full_name} onChange={(e) => set("full_name", e.target.value)} placeholder="Jane Cooper" />
        </Field>
        <Field label="Email" htmlFor="em" required>
          <Input id="em" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} disabled={!!user} placeholder="jane@customer.com" />
        </Field>
        <Field label="Organisation" htmlFor="org">
          <Input id="org" value={form.organization} onChange={(e) => set("organization", e.target.value)} placeholder="Contoso Ltd." />
        </Field>
        <Field label="Job title" htmlFor="jt">
          <Input id="jt" value={form.job_title} onChange={(e) => set("job_title", e.target.value)} placeholder="Head of Innovation" />
        </Field>
        {!user && (
          <Field label="Initial password" htmlFor="pw" hint="Leave empty to generate a secure temporary password." className="sm:col-span-2">
            <Input id="pw" type="text" autoComplete="off" value={form.password} onChange={(e) => set("password", e.target.value)} placeholder="Auto-generate" />
          </Field>
        )}
        <Field label="Audiences / roles" className="sm:col-span-2" hint="Solutions shared with a role become visible to all its members.">
          <RolePicker roles={roles} value={form.role_ids} onChange={(v) => set("role_ids", v)} />
        </Field>
        <div className="space-y-4 rounded-2xl border border-line bg-surface-2/50 p-4 sm:col-span-2">
          {user?.credentials_managed && (
            <p className="text-xs text-fg-subtle">Email, password, admin rights and status of this account come from ADMIN_EMAIL / ADMIN_PASSWORD in the server's env file.</p>
          )}
          <Switch checked={form.is_admin} onChange={(v) => set("is_admin", v)} disabled={locked} label="Administrator" description="Full access to the admin console and every solution." />
          <Switch checked={form.is_active} onChange={(v) => set("is_active", v)} disabled={locked} label="Active" description="Inactive users cannot sign in." />
        </div>
      </div>
    </Modal>
  );
}

function AccessDrawer({ user, onClose }: { user: User; onClose: () => void }) {
  const { data, isLoading } = useQuery({ queryKey: ["user-solutions", user.id], queryFn: () => api.get<SolutionCard[]>(`/api/admin/users/${user.id}/solutions`) });
  return (
    <Modal open onClose={onClose} title={`What ${user.full_name.split(" ")[0]} can see`} description={user.is_admin ? "Administrators can see every solution." : "Solutions granted directly or through roles."}>
      {isLoading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : !data?.length ? (
        <EmptyState icon={Layers} title="No access yet" description="Grant access from a solution's Access & views tab." className="py-10" />
      ) : (
        <ul className="space-y-2">
          {data.map((s) => (
            <li key={s.id}>
              <Link to={`/admin/solutions/${s.id}`} className="flex items-center justify-between rounded-xl border border-line p-3 transition hover:bg-surface-2" onClick={onClose}>
                <span>
                  <span className="font-semibold">{s.name}</span>
                  <span className="block text-xs text-fg-subtle">{s.project.name}</span>
                </span>
                <Badge tone={s.status === "published" ? "success" : "warning"}>{s.status}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

export default function UsersPage() {
  useDocumentTitle("Users");
  const qc = useQueryClient();
  const { user: me } = useAuth();
  const [q, setQ] = useState("");
  const users = useQuery({ queryKey: ["users"], queryFn: () => api.get<User[]>("/api/admin/users") });
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api.get<Role[]>("/api/admin/roles") });
  const [editing, setEditing] = useState<User | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<User | null>(null);
  const [resetting, setResetting] = useState<User | null>(null);
  const [viewing, setViewing] = useState<User | null>(null);
  const [cred, setCred] = useState<{ email: string; password: string } | null>(null);

  const n = q.trim().toLowerCase();
  const list = (users.data ?? []).filter((u) => !n || [u.full_name, u.email, u.organization].some((v) => v?.toLowerCase().includes(n)));

  return (
    <div className="animate-fade-in">
      <PageHeader
        eyebrow="People"
        title="Users"
        description="Onboard customers, partners and colleagues, and control what each of them can access."
        actions={
          <Button variant="gradient" icon={<UserPlus className="h-4 w-4" />} onClick={() => setEditing(null)}>
            Onboard user
          </Button>
        }
      />
      <div className="mb-5 max-w-sm">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, email or organisation" leading={<Search className="h-4 w-4" />} aria-label="Search users" />
      </div>

      {users.isLoading ? (
        <Skeleton className="h-80 rounded-2xl" />
      ) : !list.length ? (
        <EmptyState icon={Users} title={users.data?.length ? "No matching users" : "No users yet"} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-b border-line bg-surface-2/60 text-xs font-semibold uppercase tracking-wide text-fg-subtle">
              <tr>
                <th className="px-5 py-3">User</th>
                <th className="px-5 py-3">Organisation</th>
                <th className="px-5 py-3">Audiences</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Last sign-in</th>
                <th className="px-5 py-3 text-right">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((u) => (
                <tr key={u.id} className="transition hover:bg-surface-2/50">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-3">
                      <Avatar name={u.full_name} size={36} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold">
                          {u.full_name}
                          {u.is_admin && <ShieldCheck className="h-4 w-4 text-brand-500" aria-label="Administrator" />}
                          {u.credentials_managed && <Badge>env</Badge>}
                        </div>
                        <div className="truncate text-xs text-fg-subtle">{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-fg-muted">
                    {u.organization || "—"}
                    {u.job_title && <div className="text-xs text-fg-subtle">{u.job_title}</div>}
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex flex-wrap gap-1">
                      {u.is_admin && <Badge tone="brand">Admin</Badge>}
                      {u.roles.map((r) => (
                        <Badge key={r.id} color={r.color}>
                          {r.name}
                        </Badge>
                      ))}
                      {!u.is_admin && !u.roles.length && <span className="text-xs text-fg-subtle">—</span>}
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    {u.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Disabled</Badge>}
                    {u.must_change_password && <div className="mt-1 text-[11px] text-amber-600">Pending first sign-in</div>}
                  </td>
                  <td className="px-5 py-3.5 text-fg-muted">{timeAgo(u.last_login_at)}</td>
                  <td className="px-5 py-3.5">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon-sm" title="View access" aria-label={`View access for ${u.full_name}`} onClick={() => setViewing(u)}>
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon-sm" title="Edit" aria-label={`Edit ${u.full_name}`} onClick={() => setEditing(u)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon-sm" title={u.credentials_managed ? "Password is set in the server env file" : "Reset password"} aria-label={`Reset password for ${u.full_name}`} disabled={u.credentials_managed} onClick={() => setResetting(u)}>
                        <KeyRound className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="Delete"
                        aria-label={`Delete ${u.full_name}`}
                        disabled={u.id === me?.id || u.credentials_managed}
                        className="hover:bg-rose-500/10 hover:text-rose-600"
                        onClick={() => setDeleting(u)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing !== undefined && (
        <UserForm user={editing} roles={roles.data ?? []} onClose={() => setEditing(undefined)} onCreated={(email, password) => setCred({ email, password })} />
      )}
      {cred && <TempPassword {...cred} onClose={() => setCred(null)} />}
      {viewing && <AccessDrawer user={viewing} onClose={() => setViewing(null)} />}
      <ConfirmDialog
        open={!!resetting}
        onClose={() => setResetting(null)}
        danger={false}
        confirmLabel="Reset password"
        title={`Reset password for ${resetting?.full_name}?`}
        message="A new temporary password will be generated. Their current password will stop working immediately."
        onConfirm={async () => {
          try {
            const r = await api.post<{ temporary_password: string }>(`/api/admin/users/${resetting!.id}/reset-password`);
            qc.invalidateQueries({ queryKey: ["users"] });
            setCred({ email: resetting!.email, password: r.temporary_password });
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.full_name}?`}
        message="Their account and all direct access grants will be removed."
        onConfirm={async () => {
          try {
            await api.del(`/api/admin/users/${deleting!.id}`);
            qc.invalidateQueries({ queryKey: ["users"] });
            toast.success("User deleted");
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      />
    </div>
  );
}
