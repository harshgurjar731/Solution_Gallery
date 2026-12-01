import { AlertTriangle, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/format";
import { Button } from "./Button";

/** Screen readers need a name for every dialog: a `title`, or the id of a heading in its content. */
type ModalName = { title: Exclude<ReactNode, boolean | null | undefined>; labelledBy?: undefined } | { title?: undefined; labelledBy: string };

export function Modal({
  open,
  onClose,
  title,
  labelledBy,
  badge,
  description,
  describedBy,
  children,
  footer,
  size = "md",
}: ModalName & {
  open: boolean;
  onClose: () => void;
  /** Shown beside the title, but not part of the dialog's name: screen readers could run the two together. */
  badge?: ReactNode;
  description?: ReactNode;
  /** The id of text in the content that explains the dialog, if it has no `description`. */
  describedBy?: string;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "full";
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // A layout effect, so focus moves in the same update that opens the dialog: an early key press
  // can't reach the page behind it
  useLayoutEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key === "Tab" && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])',
        );
        if (!f.length) return;
        const first = f[0]!;
        const last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const target = panel.current?.querySelector<HTMLElement>("[data-autofocus], input, textarea, select") ?? panel.current;
    target?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const widths = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl", xl: "max-w-5xl", full: "max-w-[min(1400px,96vw)]" };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6" role="presentation">
      <div className="absolute inset-0 animate-fade-in bg-slate-950/55 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy ?? `${id}-title`}
        aria-describedby={describedBy ?? (description ? `${id}-description` : undefined)}
        tabIndex={-1}
        className={cn(
          "relative flex max-h-[92vh] w-full animate-scale-in flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl outline-none sm:rounded-3xl",
          widths[size],
        )}
      >
        {title && (
          <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <h2 id={`${id}-title`} className="text-lg font-bold text-fg">
                  {title}
                </h2>
                {badge}
              </div>
              {description && (
                <p id={`${id}-description`} className="mt-1 text-sm text-fg-muted">
                  {description}
                </p>
              )}
            </div>
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close dialog">
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-line bg-surface-2/50 px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Cancel has focus first, whatever the action, so an extra Enter press never confirms it. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "Delete",
  danger = true,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<unknown> | void;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      labelledBy={`${id}-title`}
      describedBy={`${id}-message`}
      footer={
        <>
          <Button variant="ghost" data-autofocus onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-4 pt-1">
        <div className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl", danger ? "bg-rose-500/10 text-rose-600" : "bg-brand-500/10 text-brand-600")}>
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div>
          <h2 id={`${id}-title`} className="text-base font-bold">
            {title}
          </h2>
          <div id={`${id}-message`} className="mt-1 text-sm text-fg-muted">
            {message}
          </div>
        </div>
      </div>
    </Modal>
  );
}
