import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Eye, FileText, FolderTree, Paperclip, ShieldCheck, Trash2, UploadCloud } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Badge, EmptyState, PageLoader, Tabs } from "@/components/ui/Misc";
import { ConfirmDialog } from "@/components/ui/Modal";
import { api, errorMessage } from "@/lib/api";
import { useDocumentTitle } from "@/lib/theme";
import type { SolutionAdmin } from "@/lib/types";
import { AccessTab } from "./editor/AccessTab";
import { AssetsTab } from "./editor/AssetsTab";
import { DetailsTab } from "./editor/DetailsTab";
import { PreviewTab } from "./editor/PreviewTab";

type Tab = "details" | "assets" | "access" | "preview";

export default function SolutionEditor() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("details");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const q = useQuery({ queryKey: ["admin-solution", id], queryFn: () => api.get<SolutionAdmin>(`/api/admin/solutions/${id}`), enabled: !isNew });
  const s = q.data;
  useDocumentTitle(isNew ? "New solution" : s?.name);

  const setData = (next: SolutionAdmin) => {
    qc.setQueryData(["admin-solution", next.id], next);
    qc.invalidateQueries({ queryKey: ["admin-solutions"] });
    qc.invalidateQueries({ queryKey: ["projects"] });
    qc.invalidateQueries({ queryKey: ["gallery"] });
  };
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin-solution", id] });
    qc.invalidateQueries({ queryKey: ["admin-solutions"] });
    qc.invalidateQueries({ queryKey: ["gallery"] });
  };

  const publish = useMutation({
    mutationFn: (status: "draft" | "published") => api.patch<SolutionAdmin>(`/api/admin/solutions/${id}`, { status }),
    onSuccess: (d) => {
      setData(d);
      toast.success(d.status === "published" ? "Solution published — visible to granted audiences" : "Moved back to draft");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (!isNew && q.isLoading) return <PageLoader />;
  if (!isNew && !s)
    return <EmptyState icon={FileText} title="Solution not found" action={<ButtonLink to="/admin/solutions">Back to solutions</ButtonLink>} />;

  return (
    <div className="animate-fade-in">
      <Link to="/admin/solutions" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-fg-muted hover:text-fg">
        <ChevronLeft className="h-4 w-4" /> Solutions
      </Link>

      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {s ? (
              <>
                <Badge color={s.project.color}>{s.project.name}</Badge>
                <Badge tone={s.status === "published" ? "success" : "warning"}>{s.status === "published" ? "Published" : "Draft"}</Badge>
              </>
            ) : (
              <Badge tone="brand">New</Badge>
            )}
          </div>
          <h1 className="truncate text-2xl font-extrabold sm:text-[28px]">{s?.name ?? "Create a solution"}</h1>
          {s && (
            <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-fg-subtle">
              <FolderTree className="h-3.5 w-3.5" />
              <code>{s.storage_prefix}/</code>
            </div>
          )}
        </div>
        {s && (
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} className="hover:bg-rose-500/10 hover:text-rose-600" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
            <ButtonLink to={`/solutions/${s.id}`} target="_blank" variant="outline" icon={<Eye className="h-4 w-4" />}>
              Open in gallery
            </ButtonLink>
            {s.status === "published" ? (
              <Button variant="outline" loading={publish.isPending} onClick={() => publish.mutate("draft")}>
                Unpublish
              </Button>
            ) : (
              <Button variant="gradient" loading={publish.isPending} icon={<UploadCloud className="h-4 w-4" />} onClick={() => publish.mutate("published")}>
                Publish
              </Button>
            )}
          </div>
        )}
      </div>

      {s && (
        <div className="mb-6 overflow-x-auto">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "details", label: "Details", icon: FileText },
              { value: "assets", label: "Assets", icon: Paperclip, count: s.assets.length },
              { value: "access", label: "Access & views", icon: ShieldCheck, count: s.grants.length },
              { value: "preview", label: "Preview", icon: Eye },
            ]}
          />
        </div>
      )}

      {(isNew || tab === "details") && (
        <DetailsTab
          key={s?.id ?? "new"}
          solution={s ?? null}
          onSaved={(d, created) => {
            setData(d);
            if (created) {
              navigate(`/admin/solutions/${d.id}`, { replace: true });
              setTab("assets");
            }
          }}
        />
      )}
      {s && tab === "assets" && <AssetsTab solution={s} onChange={refresh} />}
      {s && tab === "access" && <AccessTab solution={s} onSaved={refresh} />}
      {s && tab === "preview" && <PreviewTab solution={s} />}

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete "${s?.name}"?`}
        message="The solution, all of its assets and stored files will be permanently deleted."
        onConfirm={async () => {
          try {
            await api.del(`/api/admin/solutions/${s!.id}`);
            qc.invalidateQueries({ queryKey: ["admin-solutions"] });
            qc.invalidateQueries({ queryKey: ["projects"] });
            toast.success("Solution deleted");
            navigate("/admin/solutions");
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      />
    </div>
  );
}
