import { useLayoutEffect } from "react";
import { useBlocker } from "react-router-dom";
import { hasUnsavedChanges, setUnsavedChanges } from "@/lib/unsaved";
import { Button } from "./ui/Button";
import { Modal } from "./ui/Modal";

/**
 * Warns before in-app navigation, refreshing or closing the tab while `dirty` is true.
 *
 * `dirty` must be reported and applied in layout effects, not effects: they run in the same update as the
 * edit, so a click straight after typing can't get in before the warning is on.
 */
export function UnsavedChangesGuard({ dirty }: { dirty: boolean }) {
  useLayoutEffect(() => {
    setUnsavedChanges(dirty);
    return () => setUnsavedChanges(false);
  }, [dirty]);

  useLayoutEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges()) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const blocker = useBlocker(({ currentLocation, nextLocation }) => hasUnsavedChanges() && currentLocation.pathname !== nextLocation.pathname);
  const stay = () => blocker.reset?.();

  return (
    <Modal
      open={blocker.state === "blocked"}
      onClose={stay}
      size="sm"
      title="Leave without saving?"
      footer={
        <>
          <Button variant="ghost" onClick={() => blocker.proceed?.()}>
            Leave without saving
          </Button>
          <Button data-autofocus onClick={stay}>
            Keep editing
          </Button>
        </>
      }
    >
      <p className="text-sm text-fg-muted">Your unsaved changes to this solution will be lost.</p>
    </Modal>
  );
}
