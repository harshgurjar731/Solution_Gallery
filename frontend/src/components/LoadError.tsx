import type { UseQueryResult } from "@tanstack/react-query";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/format";
import { Button } from "./ui/Button";

/**
 * Reloads whichever of a page's queries failed. A query with no data goes back to "loading" while it
 * reloads, so use `retrying` to keep <LoadError /> on screen (and its button focused) until it's done.
 */
export function useRetry(...queries: Pick<UseQueryResult, "isError" | "refetch">[]) {
  const [retrying, setRetrying] = useState(false);
  // Read isError here, not in retry(): React Query only re-renders for values read during rendering, so
  // otherwise retry() could use an out-of-date value and skip a query that has failed
  const failed = queries.filter((q) => q.isError);
  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    await Promise.all(failed.map((q) => q.refetch()));
    setRetrying(false);
  };
  return { retrying, retry };
}

/** For content that failed to load. Deliberately unlike EmptyState, which means there is nothing to show. */
export function LoadError({ title, retrying, onRetry }: { title: string; retrying: boolean; onRetry: () => void }) {
  return (
    <div className="card flex flex-col items-center px-6 py-16 text-center">
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
        <AlertTriangle className="h-6 w-6" aria-hidden />
      </div>
      <div role="alert">
        <h2 className="text-lg font-bold">{title}</h2>
        <p className="mt-1.5 max-w-md text-sm text-fg-muted">
          Check your connection and try again. If this keeps happening, contact your administrator.
        </p>
      </div>
      {/* aria-disabled, not disabled: disabling a focused button would drop keyboard focus */}
      <Button
        variant="outline"
        className={cn("mt-6", retrying && "cursor-default opacity-60")}
        icon={<RefreshCw className={cn("h-4 w-4", retrying && "animate-spin")} aria-hidden />}
        aria-disabled={retrying}
        onClick={onRetry}
      >
        {retrying ? "Trying again…" : "Try again"}
      </Button>
    </div>
  );
}
