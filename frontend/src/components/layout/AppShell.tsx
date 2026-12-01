import { ShieldCheck } from "lucide-react";
import { Link, Outlet } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { ButtonLink } from "../ui/Button";
import { Logo } from "../ui/Misc";
import { ThemeToggle, UserMenu } from "./UserMenu";

export function AppShell() {
  const { user } = useAuth();
  return (
    <div className="min-h-screen bg-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/" aria-label="Solution Gallery home">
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
      <main id="main" className="mx-auto max-w-[1600px] px-4 pb-20 pt-6 sm:px-6 lg:px-8">
        <Outlet />
      </main>
    </div>
  );
}
