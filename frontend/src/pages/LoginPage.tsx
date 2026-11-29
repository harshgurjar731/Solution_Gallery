import { ArrowRight, Eye, EyeOff, Film, Lock, Mail, Presentation, ShieldCheck, Sparkles } from "lucide-react";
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
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Showcase panel */}
      <div className="relative hidden overflow-hidden bg-slate-950 lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(99,102,241,0.55),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(217,70,239,0.4),transparent_55%)]" />
        <div className="grid-dots absolute inset-0 opacity-20" />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          <div className="[&_span]:!text-white">
            <Logo />
          </div>
          <div className="max-w-lg">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold backdrop-blur">
              <Sparkles className="h-3.5 w-3.5" /> Your solutions, beautifully showcased
            </div>
            <h1 className="text-4xl font-extrabold leading-[1.1] xl:text-5xl">
              Every demo, deck and asset — <span className="bg-gradient-to-r from-indigo-300 via-fuchsia-300 to-pink-300 bg-clip-text text-transparent">ready to present.</span>
            </h1>
            <p className="mt-5 text-lg text-white/70">
              One curated home for your solution portfolio. Share the right story with the right customer, every time.
            </p>
            <div className="mt-10 grid grid-cols-3 gap-3">
              {[
                { icon: Film, label: "Demo videos" },
                { icon: Presentation, label: "Pitch decks" },
                { icon: ShieldCheck, label: "Granular access" },
              ].map(({ icon: Icon, label }) => (
                <div key={label} className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur">
                  <Icon className="h-5 w-5 text-indigo-300" />
                  <div className="mt-3 text-sm font-semibold">{label}</div>
                </div>
              ))}
            </div>
          </div>
          <p className="text-xs text-white/40">© {new Date().getFullYear()} Solution Gallery</p>
        </div>
      </div>

      {/* Form */}
      <div className="relative flex items-center justify-center bg-mesh px-6 py-12">
        <ThemeToggle className="absolute right-5 top-5" />
        <div className="w-full max-w-sm animate-slide-up">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h2 className="text-[28px] font-extrabold">Welcome back</h2>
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
            <Button type="submit" variant="gradient" size="lg" loading={busy} disabled={!email || !password} className="w-full">
              Sign in <ArrowRight className="h-4 w-4" />
            </Button>
          </form>
          <p className="mt-8 text-center text-xs text-fg-subtle">Accounts are provisioned by your administrator.</p>
        </div>
      </div>
    </div>
  );
}
