import { ExternalLink, FolderKanban, LayoutDashboard, Layers, Menu, Settings, Shield, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { cn } from "@/lib/format";
import { Logo } from "../ui/Misc";
import { ThemeToggle, UserMenu } from "./UserMenu";

const NAV = [
  { to: "/admin", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/admin/projects", label: "Projects", icon: FolderKanban },
  { to: "/admin/solutions", label: "Solutions", icon: Layers },
  { to: "/admin/users", label: "Users", icon: Users },
  { to: "/admin/roles", label: "Roles & audiences", icon: Shield },
  { to: "/admin/settings", label: "Settings", icon: Settings },
];

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-5">
        <Link to="/admin" onClick={onNavigate}>
          <Logo />
        </Link>
      </div>
      <div className="px-5 pb-2 pt-4 text-[11px] font-bold uppercase tracking-[0.14em] text-fg-subtle">Manage</div>
      <nav className="flex-1 space-y-0.5 px-3" aria-label="Admin">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition",
                isActive ? "bg-brand-500/10 text-brand-700 dark:text-brand-300" : "text-fg-muted hover:bg-surface-2 hover:text-fg",
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon className={cn("h-[18px] w-[18px]", isActive ? "text-brand-600 dark:text-brand-400" : "text-fg-subtle group-hover:text-fg")} />
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="m-3 rounded-2xl border border-line bg-surface-2 p-4">
        <div className="text-sm font-bold">Admin view</div>
        <p className="mt-1 text-xs text-fg-muted">Shows every published solution. To check what an audience sees, use a solution's Preview tab.</p>
        <Link
          to="/"
          onClick={onNavigate}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-semibold text-fg transition hover:border-brand-400"
        >
          Open gallery <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}

export function AdminLayout() {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  return (
    <div className="min-h-screen bg-bg">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-line bg-surface lg:block">
        <Sidebar />
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-slate-950/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 animate-slide-up border-r border-line bg-surface shadow-2xl">
            <button className="absolute right-3 top-4 rounded-lg p-2 text-fg-muted hover:bg-surface-2" onClick={() => setOpen(false)} aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-surface px-4 sm:px-6 lg:px-8">
          <button className="rounded-lg p-2 text-fg-muted hover:bg-surface-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className="text-sm font-semibold text-fg-muted">
            <span className="hidden sm:inline">Admin console</span>
          </div>
          <div className="flex-1" />
          <ThemeToggle />
          <UserMenu />
        </header>
        <main id="main" className="mx-auto max-w-[1400px] px-4 pb-20 pt-8 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
