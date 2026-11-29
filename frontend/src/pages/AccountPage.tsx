import { KeyRound, ServerCog } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Avatar, Badge, PageHeader } from "@/components/ui/Misc";
import { Modal } from "@/components/ui/Modal";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useDocumentTitle } from "@/lib/theme";

function PasswordForm({ onDone, submitLabel = "Update password" }: { onDone?: () => void; submitLabel?: string }) {
  const { refresh } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mismatch = confirm.length > 0 && next !== confirm;
  const weak = next.length > 0 && (next.length < 8 || !/\d/.test(next) || !/[a-z]/i.test(next));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mismatch || weak) return;
    setBusy(true);
    setError(null);
    try {
      await api.post("/api/auth/change-password", { current_password: current, new_password: next });
      toast.success("Password updated");
      setCurrent("");
      setNext("");
      setConfirm("");
      await refresh();
      onDone?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Current password" htmlFor="cur">
        <Input id="cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      </Field>
      <Field label="New password" htmlFor="new" hint="At least 8 characters, with letters and numbers." error={weak ? "Use 8+ characters including letters and numbers" : null}>
        <Input id="new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} aria-invalid={weak} required />
      </Field>
      <Field label="Confirm new password" htmlFor="conf" error={mismatch ? "Passwords do not match" : null}>
        <Input id="conf" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={mismatch} required />
      </Field>
      {error && <p className="text-sm font-medium text-rose-600">{error}</p>}
      <Button type="submit" loading={busy} disabled={!current || !next || mismatch || weak}>
        {submitLabel}
      </Button>
    </form>
  );
}

export function ForcePasswordChange() {
  return (
    <Modal open onClose={() => undefined} size="sm" title="Set a new password" description="For your security, please replace the temporary password you were given.">
      <PasswordForm submitLabel="Save & continue" />
    </Modal>
  );
}

export default function AccountPage() {
  useDocumentTitle("Account");
  const { user } = useAuth();
  if (!user) return null;
  return (
    <div className="mx-auto max-w-3xl animate-slide-up">
      <PageHeader eyebrow="Account" title="Your profile" description="Manage your sign-in details." />
      <div className="card mb-6 flex items-center gap-5 p-6">
        <Avatar name={user.full_name} size={64} />
        <div className="min-w-0">
          <div className="text-lg font-bold">{user.full_name}</div>
          <div className="text-sm text-fg-muted">{user.email}</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {user.is_admin && <Badge tone="brand">Administrator</Badge>}
            {user.credentials_managed && <Badge>Managed by env file</Badge>}
            {user.roles.map((r) => (
              <Badge key={r.id} color={r.color}>
                {r.name}
              </Badge>
            ))}
          </div>
        </div>
      </div>
      <div className="card p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/10 text-brand-600">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-bold">Change password</h2>
            <p className="text-sm text-fg-muted">Choose a strong password you don't use elsewhere.</p>
          </div>
        </div>
        {user.credentials_managed ? (
          <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface-2/60 p-4 text-sm text-fg-muted">
            <ServerCog className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
            <div>
              <div className="font-semibold text-fg">Managed by the server configuration</div>
              This administrator's email and password are set by <code>ADMIN_EMAIL</code> and <code>ADMIN_PASSWORD</code> in the env file
              (<code>deploy/.env</code> on the VM). To change them, edit the file and run <code>bash deploy/azure/deploy.sh</code>.
            </div>
          </div>
        ) : (
          <div className="max-w-sm">
            <PasswordForm />
          </div>
        )}
      </div>
    </div>
  );
}
