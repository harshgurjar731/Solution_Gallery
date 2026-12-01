import { ArrowRight, Eye, EyeOff, Lock, Mail, Play } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Logo } from "@/components/ui/Misc";
import { ThemeToggle } from "@/components/layout/UserMenu";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/format";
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
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Showcase panel: what the gallery holds (a video, a deck and a document) */}
      <div className="hidden border-r border-line bg-surface-2 lg:block">
        <div className="flex h-full flex-col justify-between gap-10 p-12">
          <Logo />
          <div className="w-full max-w-lg">
            <div className="grid grid-cols-2 gap-4" aria-hidden>
              <div className="col-span-2 flex aspect-video items-center justify-center rounded-2xl bg-brand-600 text-white">
                <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-white">
                  <Play className="ml-1 h-7 w-7" fill="currentColor" />
                </span>
              </div>
              <div className="flex aspect-video flex-col justify-between rounded-xl border border-line bg-surface p-4">
                <span className="h-2 w-1/2 rounded-full bg-fg" />
                <span className="flex h-1/2 items-end gap-2">
                  {["40%", "65%", "50%", "100%"].map((height, i) => (
                    <span key={i} className={cn("flex-1 rounded-sm", i === 3 ? "bg-brand-600" : "bg-surface-3")} style={{ height }} />
                  ))}
                </span>
              </div>
              <div className="flex aspect-video flex-col gap-2.5 rounded-xl border border-line bg-surface p-4">
                <span className="mb-1 h-2 w-2/3 rounded-full bg-fg" />
                {["100%", "92%", "97%", "60%"].map((width) => (
                  <span key={width} className="h-1.5 rounded-full bg-surface-3" style={{ width }} />
                ))}
              </div>
            </div>
            <p className="mt-10 text-balance font-display text-3xl font-extrabold leading-tight tracking-tight xl:text-4xl">
              Every demo, deck and asset, ready to present.
            </p>
            <p className="mt-4 text-lg text-fg-muted">One curated home for your solution portfolio. Share the right story with the right customer, every time.</p>
          </div>
          <p className="text-xs text-fg-muted">© {new Date().getFullYear()} Solution Gallery</p>
        </div>
      </div>

      {/* Form */}
      <div className="relative flex items-center justify-center bg-surface px-6 py-12">
        <ThemeToggle className="absolute right-5 top-5" />
        <div className="w-full max-w-sm animate-slide-up">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h1 className="text-[28px] font-extrabold">Welcome back</h1>
          <p className="mt-1.5 text-fg-muted">Sign in to access your solution gallery.</p>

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
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-fg-subtle hover:text-fg"
                  aria-label={show ? "Hide password" : "Show password"}
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            {error && (
              <div role="alert" className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-sm font-medium text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}
            <Button type="submit" size="lg" loading={busy} disabled={!email || !password} className="w-full">
              Sign in <ArrowRight className="h-4 w-4" />
            </Button>
          </form>
          <div className="mt-8 space-y-1 text-center text-sm text-fg-muted">
            <p>
              <b className="font-semibold text-fg">Forgot your password?</b> Ask your administrator to reset it. They'll give you a temporary one.
            </p>
            <p>Need an account? Ask your administrator to create one.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
