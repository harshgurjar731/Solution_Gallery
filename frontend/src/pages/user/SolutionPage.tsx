import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";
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
      <Link to={viewAs.link("/")} className="link mb-6 inline-block py-1 text-sm font-medium">
        All solutions
      </Link>
      {q.isLoading ? (
        <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-4">
            <Skeleton className="aspect-video rounded-[22px]" />
            <Skeleton className="h-9 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-64" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-72" />
            <Skeleton className="h-64" />
          </div>
        </div>
      ) : q.isError || !q.data ? (
        <EmptyState
          icon={Lock}
          title="Solution unavailable"
          description={
            viewAs.value === null
              ? "It may have been removed, or you don’t have access. Contact your administrator if you think this is a mistake."
              : "The audience you’re viewing as can’t see this solution."
          }
          action={<ButtonLink to={viewAs.link("/")}>Back to gallery</ButtonLink>}
        />
      ) : (
        <SolutionViewer view={q.data} onTrack={track} preview={viewAs.value !== null} />
      )}
    </div>
  );
}
