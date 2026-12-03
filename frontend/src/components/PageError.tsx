import { useState } from "react";
import { LoadError } from "./LoadError";

/**
 * Shown instead of the app when a page crashes, or its code can't be downloaded: the server is down, or a
 * new version was deployed and this tab still asks for the old files. Only a full reload fixes the last one.
 */
export function PageError() {
  const [retrying, setRetrying] = useState(false);

  async function retry() {
    if (retrying) return;
    setRetrying(true);
    try {
      // Reloading while the server is down would replace this page with the browser's own error
      const res = await fetch("/api/health", { cache: "no-store" });
      if (res.ok) return window.location.reload();
    } catch {
      /* still unreachable: stay here */
    }
    setRetrying(false);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg p-6">
      <div className="w-full max-w-xl">
        <LoadError title="We couldn’t load this page" retrying={retrying} onRetry={retry} />
      </div>
    </main>
  );
}
