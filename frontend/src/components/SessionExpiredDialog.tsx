import { Lock } from "lucide-react";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { setUnsavedChanges } from "@/lib/unsaved";
import { Button } from "./ui/Button";
import { Field, Input } from "./ui/Field";
import { Logo } from "./ui/Misc";

/**
 * Asks the same user to sign in again while their page, and its unsaved edits, stays mounted underneath.
 *
 * It's a native modal <dialog>: it sits above everything (including other open dialogs) and makes the rest
 * of the page inert. It fills the screen with a solid background, so the edits can't be seen until then.
 */
export function SessionExpiredDialog() {
  const { user, reauthenticate, logout } = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const [switching, setSwitching] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useLayoutEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);

  // After showModal(), which moves focus itself. Cancel first, so an extra Enter press doesn't lose the edits.
  useLayoutEffect(() => {
    (switching ? cancelButton : passwordInput).current?.focus();
  }, [switching]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await reauthenticate(password);
    } catch (err) {
      setError(errorMessage(err));
      setPassword("");
      passwordInput.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  async function switchAccount() {
    setBusy(true);
    setUnsavedChanges(false);
    await logout();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="session-expired-title"
      aria-describedby="session-expired-text"
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto border-0 bg-bg p-0 text-fg"
      // Escape must not reveal the page, or close another dialog that's open underneath. It only cancels switching.
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        if (!busy) setSwitching(false);
      }}
      onCancel={(e) => e.preventDefault()}
      onClose={() => {
        if (dialog.current && !dialog.current.open) dialog.current.showModal();
      }}
    >
      <div className="flex min-h-full items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <Logo className="mb-8" />
          <h2 id="session-expired-title" className="text-2xl font-extrabold">
            {switching ? "Use a different account?" : "Your session expired"}
          </h2>
          <p id="session-expired-text" className="mt-1.5 text-fg-muted">
            {switching ? "Your unsaved changes will be lost." : "Your unsaved changes are still here. Sign in again, then save them."}
          </p>
          {switching ? (
            <div className="mt-8 flex flex-wrap gap-2">
              <Button ref={cancelButton} variant="outline" disabled={busy} onClick={() => setSwitching(false)}>
                Cancel
              </Button>
              <Button variant="danger" loading={busy} onClick={switchAccount}>
                Discard and switch account
              </Button>
            </div>
          ) : (
            <>
              <form onSubmit={submit} className="mt-8 space-y-5">
                <Field label="Work email" htmlFor="session-email">
                  <Input id="session-email" type="email" autoComplete="username" value={user?.email ?? ""} readOnly className="h-11" />
                </Field>
                <Field label="Password" htmlFor="session-password" error={error}>
                  <Input
                    ref={passwordInput}
                    id="session-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    leading={<Lock className="h-4 w-4" />}
                    aria-invalid={!!error}
                    className="h-11"
                  />
                </Field>
                <Button type="submit" size="lg" loading={busy} disabled={!password} className="w-full">
                  Sign in and continue
                </Button>
              </form>
              <Button variant="ghost" onClick={() => setSwitching(true)} disabled={busy} className="mt-3 w-full">
                Use a different account
              </Button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
