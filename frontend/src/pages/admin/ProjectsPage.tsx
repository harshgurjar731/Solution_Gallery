import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderKanban, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { ColorPicker, Field, Input, Textarea } from "@/components/ui/Field";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/Misc";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { api, errorMessage } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useDocumentTitle } from "@/lib/theme";
import type { Project } from "@/lib/types";

function ProjectForm({ project, onClose }: { project: Project | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [color, setColor] = useState(project?.color ?? "#6366f1");
  const save = useMutation({
    mutationFn: () =>
      project ? api.patch(`/api/admin/projects/${project.id}`, { name, description, color }) : api.post("/api/admin/projects", { name, description, color }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["projects"] });
      toast.success(project ? "Project updated" : "Project created");
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={project ? "Edit project" : "New project"}
      description="Projects group related solutions."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>
            {project ? "Save changes" : "Create project"}
          </Button>
        </>
      }
    >
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) save.mutate();
        }}
      >
        <Field label="Project name" htmlFor="pname" required>
          <Input id="pname" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Retail Intelligence" maxLength={200} />
        </Field>
        <Field label="Description" htmlFor="pdesc" hint="A short summary shown to administrators.">
          <Textarea id="pdesc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
        </Field>
        <Field label="Accent colour">
          <ColorPicker value={color} onChange={setColor} />
        </Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

export default function ProjectsPage() {
  useDocumentTitle("Projects");
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["projects"], queryFn: () => api.get<Project[]>("/api/admin/projects") });
  const [editing, setEditing] = useState<Project | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<Project | null>(null);
  const [menu, setMenu] = useState<string | null>(null);

  return (
    <div className="animate-fade-in" onClick={() => menu && setMenu(null)}>
      <PageHeader
       
        title="Projects"
        description="Organise your solutions into projects."
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>
            New project
          </Button>
        }
      />
      {isLoading ? (
        <div className="grid gap-6 pb-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-48" />
          ))}
        </div>
      ) : !data?.length ? (
        <EmptyState
          icon={FolderKanban}
          title="Create your first project"
          description="Projects are the top-level containers for your solutions and their assets."
          action={
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>
              New project
            </Button>
          }
        />
      ) : (
        <div className="grid gap-6 pb-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((p) => (
            <div key={p.id} className="plate group relative flex flex-col transition-[box-shadow,transform] duration-[var(--dur-short)] hover:-translate-y-[3px] hover:shadow-[var(--edge-light),var(--shadow-card-hover)]">
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-start gap-3">
                  <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <Link to={`/admin/solutions?project=${p.id}`} className="line-clamp-1 font-display text-xl leading-tight after:absolute after:inset-0 focus-visible:outline-none">
                      {p.name}
                    </Link>
                  </div>
                  <div className="relative z-10">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Project actions"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenu(menu === p.id ? null : p.id);
                      }}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                    {menu === p.id && (
                      <div className="absolute right-0 top-9 z-20 w-40 animate-scale-in rounded-2xl bg-surface p-1.5 shadow-lift">
                        <button className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm transition-colors duration-[var(--dur-micro)] hover:bg-surface-2" onClick={() => setEditing(p)}>
                          <Pencil className="h-4 w-4" /> Edit
                        </button>
                        <button className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-danger transition-colors duration-[var(--dur-micro)] hover:bg-danger-soft" onClick={() => setDeleting(p)}>
                          <Trash2 className="h-4 w-4" /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <p className="mb-5 mt-3 line-clamp-2 min-h-10 text-sm text-fg-muted">{p.description || "No description"}</p>
                <div className="mt-auto flex items-center gap-4 border-t border-line pt-3 text-[13px] text-fg-subtle">
                  <span>
                    <span className="code text-fg">{p.solution_count}</span> solutions
                  </span>
                  <span>
                    <span className="code text-fg">{p.published_count}</span> published
                  </span>
                  <span className="ml-auto">Updated {timeAgo(p.updated_at)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing !== undefined && <ProjectForm project={editing} onClose={() => setEditing(undefined)} />}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete "${deleting?.name}"?`}
        message="All solutions in this project, their assets and stored files will be permanently removed. This cannot be undone."
        onConfirm={async () => {
          try {
            await api.del(`/api/admin/projects/${deleting!.id}`);
            qc.invalidateQueries({ queryKey: ["projects"] });
            qc.invalidateQueries({ queryKey: ["admin-solutions"] });
            toast.success("Project deleted");
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      />
    </div>
  );
}
