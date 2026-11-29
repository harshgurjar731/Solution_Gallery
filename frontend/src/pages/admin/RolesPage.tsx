import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Shield, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { ColorPicker, Field, Input, Textarea } from "@/components/ui/Field";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/Misc";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { api, errorMessage } from "@/lib/api";
import { useDocumentTitle } from "@/lib/theme";
import type { Role } from "@/lib/types";

function RoleForm({ role, onClose }: { role: Role | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [color, setColor] = useState(role?.color ?? "#6366f1");
  const save = useMutation({
    mutationFn: () => (role ? api.patch(`/api/admin/roles/${role.id}`, { name, description, color }) : api.post("/api/admin/roles", { name, description, color })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["roles"] });
      toast.success(role ? "Role updated" : "Role created");
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={role ? "Edit role" : "New role"}
      description="Roles represent audiences. Configure a tailored view of each solution per role."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>
            {role ? "Save" : "Create role"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Name" htmlFor="rn" required>
          <Input id="rn" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. BFSI Customers" />
        </Field>
        <Field label="Description" htmlFor="rd">
          <Textarea id="rd" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="Who belongs to this audience?" />
        </Field>
        <Field label="Colour">
          <ColorPicker value={color} onChange={setColor} />
        </Field>
      </div>
    </Modal>
  );
}

export default function RolesPage() {
  useDocumentTitle("Roles");
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["roles"], queryFn: () => api.get<Role[]>("/api/admin/roles") });
  const [editing, setEditing] = useState<Role | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<Role | null>(null);

  return (
    <div className="animate-fade-in">
      <PageHeader
        eyebrow="Access"
        title="Roles & audiences"
        description="Group users into audiences — Sales, Partners, a specific customer — and tailor what each one sees."
        actions={
          <Button variant="gradient" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>
            New role
          </Button>
        }
      />
      {isLoading ? (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-40 rounded-3xl" />
          ))}
        </div>
      ) : !data?.length ? (
        <EmptyState
          icon={Shield}
          title="No roles yet"
          description="Create roles to grant solution access to many users at once, each with its own curated view."
          action={
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>
              New role
            </Button>
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {data.map((r) => (
            <div key={r.id} className="card group p-5 transition hover:shadow-lift">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl text-white" style={{ background: r.color }}>
                  <Shield className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-bold">{r.name}</div>
                  <div className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-fg-subtle">
                    <Users className="h-3.5 w-3.5" /> {r.user_count} member{r.user_count === 1 ? "" : "s"}
                  </div>
                </div>
                <div className="flex gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                  <Button variant="ghost" size="icon-sm" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Delete ${r.name}`} className="hover:bg-rose-500/10 hover:text-rose-600" onClick={() => setDeleting(r)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <p className="mt-3 line-clamp-2 text-sm text-fg-muted">{r.description || "No description"}</p>
            </div>
          ))}
        </div>
      )}
      {editing !== undefined && <RoleForm role={editing} onClose={() => setEditing(undefined)} />}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete role "${deleting?.name}"?`}
        message="Members keep their accounts, but lose any solution access granted through this role."
        onConfirm={async () => {
          try {
            await api.del(`/api/admin/roles/${deleting!.id}`);
            qc.invalidateQueries({ queryKey: ["roles"] });
            qc.invalidateQueries({ queryKey: ["users"] });
            toast.success("Role deleted");
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      />
    </div>
  );
}
