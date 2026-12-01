import { ChevronDown, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/format";
import { buttonClasses } from "./Button";

/** An action with a `disabledReason` can't be used, but stays in the menu so people can find it and see why. */
type Action = { label: string; icon: LucideIcon; danger?: boolean; disabledReason?: string } & ({ onSelect: () => void; href?: undefined } | { href: string; onSelect?: undefined });

/** Must match the menu's w-60 class: the menu is placed before it's shown, when it can't be measured. */
const WIDTH = 240;

/**
 * A button that opens a menu of less-used actions. `href` actions open in a new tab.
 *
 * The menu is a native popover, so it opens above everything (a card that hides its overflow can't cut it off),
 * and the browser closes it on Escape or a click outside, and returns focus to the button.
 */
export function ActionMenu({ label, actions, size = "md" }: { label: string; actions: Action[]; size?: "sm" | "md" }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  const close = () => menu.current?.hidePopover();

  const place = () => {
    const r = button.current!.getBoundingClientRect();
    const style = menu.current!.style;
    style.left = `${Math.max(8, Math.min(r.right - WIDTH, document.documentElement.clientWidth - WIDTH - 8))}px`;
    style.top = `${r.bottom + 6}px`;
  };

  // It's placed once, so it would drift away from its button
  useEffect(() => {
    if (!open) return;
    const hide = () => menu.current?.hidePopover();
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Tab") return close();
    const all = items();
    const i = all.indexOf(document.activeElement as HTMLElement);
    const next = ({ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 } as Record<string, number>)[e.key];
    if (next === undefined) return;
    e.preventDefault();
    all[(next + all.length) % all.length]?.focus({ preventScroll: true });
  };

  const itemClass = (danger?: boolean) =>
    cn(
      "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition",
      danger ? "text-rose-700 hover:bg-rose-500/10 dark:text-rose-300" : "text-fg hover:bg-surface-2",
    );

  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        className={buttonClasses("outline", size)}
      >
        {label}
        <ChevronDown className="h-4 w-4" aria-hidden />
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        onKeyDown={onKeyDown}
        onBeforeToggle={(e) => e.newState === "open" && place()}
        onToggle={(e) => {
          setOpen(e.newState === "open");
          if (e.newState === "open") items()[0]?.focus({ preventScroll: true });
        }}
        className="fixed inset-auto m-0 w-60 rounded-2xl border border-line bg-surface p-1.5 text-fg shadow-lift"
      >
        {actions.map(({ label: text, icon: Icon, danger, disabledReason, href, onSelect }) =>
          disabledReason ? (
            // aria-disabled, not disabled, so the keyboard can still reach it and its reason
            <div key={text} role="menuitem" aria-disabled="true" tabIndex={-1} className="flex cursor-default items-start gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-fg-muted">
              <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>
                {text}
                <span className="block text-xs font-normal">{disabledReason}</span>
              </span>
            </div>
          ) : href ? (
            <a key={text} role="menuitem" tabIndex={-1} href={href} target="_blank" rel="noopener noreferrer" onClick={close} className={itemClass(danger)}>
              <Icon className="h-4 w-4" aria-hidden /> {text}
            </a>
          ) : (
            <button
              key={text}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                // A dialog the action opens returns focus to whatever had it. Set it here, because Safari
                // doesn't focus a button when it's clicked.
                close();
                button.current?.focus();
                onSelect!();
              }}
              className={itemClass(danger)}
            >
              <Icon className="h-4 w-4" aria-hidden /> {text}
            </button>
          ),
        )}
      </div>
    </>
  );
}
