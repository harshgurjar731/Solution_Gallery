import { KeyRound, LayoutGrid, LogOut, Moon, ShieldCheck, Sun } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import { hasUnsavedChanges, setUnsavedChanges } from "@/lib/unsaved";
import { useViewAs } from "@/lib/viewAs";
import { Avatar } from "../ui/Misc";
import { ConfirmDialog } from "../ui/Modal";

export function ThemeToggle({ className }: { className?: string }) {
  const { dark, toggle } = useTheme();
  return (
    <button
      onClick={toggle}
      className={cn("flex h-10 w-10 items-center justify-center rounded-full text-fg-muted transition-colors duration-[var(--dur-micro)] hover:bg-surface-2 hover:text-fg", className)}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Light mode" : "Dark mode"}
    >
      {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
    </button>
  );
}

export function UserMenu({ compact }: { compact?: boolean }) {
  const { user, logout } = useAuth();
  const viewAs = useViewAs();
  const [open, setOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const signOut = async () => {
    setUnsavedChanges(false);
    await logout();
    navigate("/login");
  };

  if (!user) return null;
  const item = "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-fg transition-colors duration-[var(--dur-micro)] hover:bg-surface-2";

  return (
    <div className="relative" ref={ref}>
      <button
        ref={trigger}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2.5 rounded-full p-1 pr-3 transition-colors duration-[var(--dur-micro)] hover:bg-surface-2"
      >
        <Avatar name={user.full_name} size={32} />
        {!compact && (
          <span className="hidden text-left md:block">
            <span className="block max-w-36 truncate text-sm font-medium leading-tight text-fg">{user.full_name}</span>
            <span className="block text-xs leading-tight text-fg-subtle">{user.is_admin ? "Administrator" : user.organization || "Member"}</span>
          </span>
        )}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-3 w-64 animate-scale-in rounded-2xl bg-surface p-1.5 shadow-lift">
          <div className="px-3 py-2.5">
            <div className="truncate text-sm font-medium">{user.full_name}</div>
            <div className="truncate text-xs text-fg-subtle">{user.email}</div>
          </div>
          <div className="my-1 h-px bg-line" />
          <Link to={viewAs.link("/")} className={item} onClick={() => setOpen(false)} role="menuitem">
            <LayoutGrid className="h-4 w-4" /> Solution gallery
          </Link>
          {user.is_admin && (
            <Link to="/admin" className={item} onClick={() => setOpen(false)} role="menuitem">
              <ShieldCheck className="h-4 w-4" /> Admin console
            </Link>
          )}
          <Link to={viewAs.link("/account")} className={item} onClick={() => setOpen(false)} role="menuitem">
            <KeyRound className="h-4 w-4" /> Account & password
          </Link>
          <div className="my-1 h-px bg-line" />
          <button
            role="menuitem"
            className={cn(item, "hover:bg-danger-soft hover:text-danger")}
            onClick={() => {
              if (!hasUnsavedChanges()) return void signOut();
              setOpen(false);
              trigger.current?.focus(); // this menu item is about to go, so the dialog needs somewhere to return focus to
              setConfirmSignOut(true);
            }}
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
      <ConfirmDialog
        open={confirmSignOut}
        onClose={() => setConfirmSignOut(false)}
        onConfirm={signOut}
        title="Sign out without saving?"
        message="Your unsaved changes will be lost."
        confirmLabel="Sign out"
      />
    </div>
  );
}
