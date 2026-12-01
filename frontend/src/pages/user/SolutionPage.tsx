import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Lock } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { SolutionViewer } from "@/components/SolutionViewer";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState, Skeleton } from "@/components/ui/Misc";
import { api } from "@/lib/api";
import { useDocumentTitle } from "@/lib/theme";
import type { SolutionView } from "@/lib/types";
import { useViewAs } from "@/lib/viewAs";

export default function SolutionPage() {
  const { id } = useParams<{ id: string }>();
  const viewAs = useViewAs();
  const q = useQuery({
    queryKey: ["gallery-solution", id, viewAs.value],
    queryFn: () => api.get<SolutionView>(`/api/gallery/solutions/${id}${viewAs.query}`),
    enabled: !!id,
    ...viewAs.queryOptions,
  });
  useDocumentTitle(q.data?.name);

  const track = (action: string, assetId?: string) => {
    api.post(`/api/gallery/solutions/${id}/events`, { action, asset_id: assetId ?? null }).catch(() => undefined);
  };

  return (
    <div className="animate-fade-in">
      <Link to={viewAs.link("/")} className="mb-4 inline-flex items-center gap-1 rounded-lg py-1 pr-2 text-sm font-semibold text-fg-muted transition hover:text-fg">
        <ChevronLeft className="h-4 w-4" /> All solutions
      </Link>
      {q.isLoading ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="space-y-4">
            <Skeleton className="aspect-video rounded-3xl" />
            <Skeleton className="h-9 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-64 rounded-3xl" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-72 rounded-3xl" />
            <Skeleton className="h-64 rounded-3xl" />
          </div>
        </div>
      ) : q.isError || !q.data ? (
        <EmptyState
          icon={Lock}
          title="Solution unavailable"
          description={
            viewAs.value === null
              ? "It may have been removed, or you don't have access. Contact your administrator if you think this is a mistake."
              : "The audience you're viewing as can't see this solution."
          }
          action={<ButtonLink to={viewAs.link("/")}>Back to gallery</ButtonLink>}
        />
      ) : (
        <SolutionViewer view={q.data} onTrack={track} preview={viewAs.value !== null} />
      )}
    </div>
  );
}
