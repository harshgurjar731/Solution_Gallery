import { Eye, EyeOff, Lock, Mail } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Logo } from "@/components/ui/Misc";
import { ThemeToggle } from "@/components/layout/UserMenu";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useDocumentTitle } from "@/lib/theme";

export function LoginPage() {
  useDocumentTitle("Sign in");
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const from = (loc.state as { from?: string } | null)?.from;
  if (user) return <Navigate to={from || (user.is_admin ? "/admin" : "/")} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const u = await login(email.trim(), password);
      navigate(from || (u.is_admin ? "/admin" : "/"), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* What the gallery is for, in its own words, on plain paper */}
      <div className="hidden lg:block">
        <div className="flex h-full flex-col justify-between gap-10 px-14 py-12">
          <Logo />
          <div>
            <p className="max-w-[14ch] text-balance font-display text-[clamp(2.8rem,1.4rem+3vw,4.6rem)] font-normal leading-[1.02] tracking-[-0.032em]">
              Every demo, deck and asset, ready to present.
            </p>
            <p className="mt-6 max-w-md text-lg text-fg-muted">One curated home for your solution portfolio. Share the right story with the right customer, every time.</p>
          </div>
          <p className="text-[13px] text-fg-subtle">© {new Date().getFullYear()} Solution Gallery</p>
        </div>
      </div>

      {/* The form, floating on the light */}
      <div className="shade-ground relative flex items-center justify-center px-6 py-16 lg:m-3 lg:rounded-[28px]">
        <ThemeToggle className="absolute right-5 top-5" />
        <div className="w-full max-w-[26rem]">
          <div className="mb-10 lg:hidden">
            <Logo />
          </div>
          <div className="plate p-8 shadow-[var(--edge-light),var(--shadow-cast)]">
          <h1 className="text-[2.1rem] leading-none">Welcome back</h1>
          <p className="mt-3 text-fg-muted">Sign in to access your solution gallery.</p>

          <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
            <Field label="Work email" htmlFor="email">
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                leading={<Mail className="h-4 w-4" />}
                className="h-11"
              />
            </Field>
            <Field label="Password" htmlFor="password">
              <div className="relative">
                <Input
                  id="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  leading={<Lock className="h-4 w-4" />}
                  className="h-11 pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-fg-subtle transition-colors duration-[var(--dur-micro)] hover:text-fg"
                  aria-label={show ? "Hide password" : "Show password"}
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            {error && (
              <div role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger">
                {error}
              </div>
            )}
            <Button type="submit" size="lg" loading={busy} disabled={!email || !password} className="w-full">
              Sign in
            </Button>
          </form>
          </div>
          <div className="mt-8 space-y-2 px-2 text-sm text-fg-muted">
            <p>
              <b className="font-medium text-fg">Forgot your password?</b> Ask your administrator to reset it. They’ll give you a temporary one.
            </p>
            <p>Need an account? Ask your administrator to create one.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
