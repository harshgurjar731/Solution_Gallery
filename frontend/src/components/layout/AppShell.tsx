import { ShieldCheck } from "lucide-react";
import type { CSSProperties } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { useViewAs } from "@/lib/viewAs";
import { ViewAsBar } from "../ViewAsBar";
import { ButtonLink } from "../ui/Button";
import { Logo } from "../ui/Misc";
import { ThemeToggle, UserMenu } from "./UserMenu";

export function AppShell() {
  const { user } = useAuth();
  const viewAs = useViewAs();
  const { pathname } = useLocation();
  const showViewAs = user?.is_admin && pathname !== "/account";
  return (
    // --header-h is how much of the screen the sticky header covers, including the bar while viewing as someone
    <div className="min-h-screen bg-bg" style={{ "--header-h": showViewAs && viewAs.value !== null ? "136px" : "80px" } as CSSProperties}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-surface focus:px-4 focus:py-2 focus:shadow-lift">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 px-3 pt-3 sm:px-6">
        <div className="mx-auto flex h-16 max-w-[1360px] items-center gap-3 rounded-full bg-glass px-4 shadow-[var(--edge-light),var(--shadow-float)] sm:px-6">
          <Link to={viewAs.link("/")} aria-label="Solution Gallery home">
            <Logo />
          </Link>
          <div className="flex-1" />
          {user?.is_admin && (
            // Hidden by a wrapper, because the button's own inline-flex overrides "hidden". On phones it's in the account menu.
            <div className="hidden sm:block">
              <ButtonLink to="/admin" variant="outline" size="sm" icon={<ShieldCheck className="h-4 w-4" />}>
                Admin console
              </ButtonLink>
            </div>
          )}
          <ThemeToggle />
          <UserMenu />
        </div>
      </header>
      {showViewAs && <ViewAsBar />}
      <main id="main" className="mx-auto max-w-[1360px] px-4 pb-24 pt-8 sm:px-6 lg:px-10">
        <Outlet />
      </main>
    </div>
  );
}
