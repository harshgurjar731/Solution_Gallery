import { FolderKanban, LayoutDashboard, Layers, Menu, Settings, Shield, Users, X } from "lucide-react";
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
      <div className="px-5 pb-2 pt-6 text-[13px] font-medium text-fg-subtle">Manage</div>
      <nav className="flex-1 px-3" aria-label="Admin">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "group flex items-center gap-3 rounded-full px-3.5 py-2.5 text-[15px] font-medium transition-colors duration-[var(--dur-micro)]",
                isActive ? "bg-surface text-fg shadow-soft" : "text-fg-muted hover:bg-surface-3 hover:text-fg",
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon className={cn("h-[18px] w-[18px]", isActive ? "text-brand-600" : "text-fg-subtle group-hover:text-fg")} strokeWidth={1.75} aria-hidden />
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="m-3 rounded-3xl bg-surface p-4 shadow-[var(--edge-light),0_0_0_1px_var(--color-rule-2)]">
        <div className="text-sm font-medium">Admin view</div>
        <p className="mt-1 text-[13px] text-fg-muted">Shows every published solution. To see what an audience sees, choose it under View as.</p>
        <Link
          to="/"
          onClick={onNavigate}
          className="link mt-3 inline-block text-sm font-medium"
        >
          Open gallery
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
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-line bg-surface-2 lg:block">
        <Sidebar />
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-backdrop" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 animate-slide-up rounded-r-3xl bg-surface-2 shadow-lift">
            <button className="absolute right-3 top-4 rounded-full p-2 text-fg-muted transition-colors duration-[var(--dur-micro)] hover:bg-surface-3 hover:text-fg" onClick={() => setOpen(false)} aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-bg/90 px-4 sm:px-6 lg:px-10">
          <button className="rounded-full p-2 text-fg-muted transition-colors duration-[var(--dur-micro)] hover:bg-surface-2 hover:text-fg lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className="text-sm font-medium text-fg-subtle">
            <span className="hidden sm:inline">Admin console</span>
          </div>
          <div className="flex-1" />
          <ThemeToggle />
          <UserMenu />
        </header>
        <main id="main" className="mx-auto max-w-[1280px] px-4 pb-24 pt-10 sm:px-6 lg:px-10">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
