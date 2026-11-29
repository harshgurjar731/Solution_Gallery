import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Database,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  MinusCircle,
  Plus,
  RotateCcw,
  ShieldCheck,
  Plug,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/Field";
import { Badge, PageHeader, PageLoader } from "@/components/ui/Misc";
import { ConfirmDialog } from "@/components/ui/Modal";
import { api, errorMessage } from "@/lib/api";
import { cn, timeAgo } from "@/lib/format";
import { useDocumentTitle } from "@/lib/theme";

interface StorageSettings {
  source: "ui" | "environment";
  backend: "azure" | "local";
  auth_mode: "connection_string" | "managed_identity";
  has_connection_string: boolean;
  account_name: string | null;
  endpoint: string | null;
  account_url: string | null;
  container: string;
  public_endpoint: string | null;
  sas_expiry_minutes: number;
  max_upload_mb: number;
  cors_origins: string[];
  healthy: boolean;
  secret_error: string | null;
  updated_at: string | null;
  updated_by: string | null;
}

interface TestStep {
  name: string;
  status: "ok" | "error" | "warning" | "skipped";
  detail: string | null;
}

interface FormState {
  backend: "azure" | "local";
  auth_mode: "connection_string" | "managed_identity";
  connection_string: string;
  account_url: string;
  container: string;
  public_endpoint: string;
  sas_expiry_minutes: number;
  max_upload_mb: number;
  cors_origins: string[];
  apply_cors: boolean;
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; icon: typeof Cloud; hint?: string }[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2" role="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex items-start gap-3 rounded-2xl border-2 p-4 text-left transition",
              on ? "border-brand-500 bg-brand-500/5" : "border-line bg-surface hover:border-line-strong",
            )}
          >
            <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", on ? "bg-brand-gradient text-white shadow-glow" : "bg-surface-2 text-fg-muted")}>
              <o.icon className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-sm font-bold">{o.label}</span>
              {o.hint && <span className="mt-0.5 block text-xs text-fg-subtle">{o.hint}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function StepIcon({ status }: { status: TestStep["status"] }) {
  if (status === "ok") return <CheckCircle2 className="h-5 w-5 text-emerald-500" />;
  if (status === "error") return <XCircle className="h-5 w-5 text-rose-500" />;
  if (status === "warning") return <AlertTriangle className="h-5 w-5 text-amber-500" />;
  return <MinusCircle className="h-5 w-5 text-fg-subtle" />;
}

function OriginsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim().replace(/\/+$/, "");
    if (v && !value.includes(v)) onChange([...value, v]);
    setDraft("");
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {value.map((o) => (
          <span key={o} className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 py-1 pl-2.5 pr-1 font-mono text-xs">
            {o}
            <button type="button" className="rounded p-0.5 hover:bg-surface-3" aria-label={`Remove ${o}`} onClick={() => onChange(value.filter((x) => x !== o))}>
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        {!value.length && <span className="text-xs text-fg-subtle">No origins - browser uploads will be blocked.</span>}
      </div>
      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder="https://gallery.contoso.com"
          className="font-mono text-[13px]"
        />
        <Button variant="outline" icon={<Plus className="h-4 w-4" />} onClick={add} disabled={!draft.trim()}>
          Add
        </Button>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <span className="text-fg-subtle">{label}</span>
      <span className="min-w-0 truncate text-right font-medium">{children}</span>
    </div>
  );
}

async function saveStorage(body: FormState): Promise<{ ok: boolean; steps: TestStep[]; message?: string }> {
  const res = await fetch("/api/admin/settings/storage", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload(body)),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, steps: data.test?.steps ?? [] };
  return { ok: false, steps: data.steps ?? [], message: typeof data.detail === "string" ? data.detail : `Save failed (${res.status})` };
}

function payload(f: FormState) {
  return {
    ...f,
    connection_string: f.connection_string.trim() || null,
    account_url: f.account_url.trim() || null,
    public_endpoint: f.public_endpoint.trim() || null,
  };
}

export default function SettingsPage() {
  useDocumentTitle("Settings");
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["storage-settings"], queryFn: () => api.get<StorageSettings>("/api/admin/settings/storage") });
  const [form, setForm] = useState<FormState | null>(null);
  const [steps, setSteps] = useState<TestStep[] | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!q.data || form) return;
    const d = q.data;
    setForm({
      backend: d.backend,
      auth_mode: d.auth_mode,
      connection_string: "",
      account_url: d.account_url ?? "",
      container: d.container,
      public_endpoint: d.public_endpoint ?? "",
      sas_expiry_minutes: d.sas_expiry_minutes,
      max_upload_mb: d.max_upload_mb,
      cors_origins: d.cors_origins.length ? d.cors_origins : [window.location.origin],
      apply_cors: true,
    });
  }, [q.data, form]);

  const reset = useMutation({
    mutationFn: () => api.del<StorageSettings>("/api/admin/settings/storage"),
    onSuccess: (d) => {
      qc.setQueryData(["storage-settings"], d);
      setForm(null);
      setSteps(null);
      toast.success("Storage reset to environment configuration");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isLoading || !form || !q.data) return <PageLoader />;
  const s = q.data;
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => (f ? { ...f, [k]: v } : f));
    setSteps(null);
  };

  const test = async () => {
    setTesting(true);
    setSteps(null);
    try {
      const r = await api.post<{ ok: boolean; steps: TestStep[] }>("/api/admin/settings/storage/test", payload(form));
      setSteps(r.steps);
      r.ok ? toast.success("Connection test passed") : toast.error("Connection test failed");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const r = await saveStorage(form);
      setSteps(r.steps);
      if (r.ok) {
        toast.success("Storage connection saved and applied");
        setForm(null);
        await qc.invalidateQueries({ queryKey: ["storage-settings"] });
        qc.invalidateQueries({ queryKey: ["admin-solution"] });
      } else toast.error(r.message ?? "Could not save");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const isAzure = form.backend === "azure";
  const statusTone = !s.healthy ? "danger" : s.backend === "local" ? "warning" : "success";

  return (
    <div className="animate-fade-in">
      <PageHeader eyebrow="Platform settings" title="Storage connection" description="Connect the Azure Blob Storage account where every demo video, deck and document is stored. Changes apply to all app instances within seconds." />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* ---------------- Form ---------------- */}
        <div className="space-y-6">
          {s.secret_error && (
            <div className="flex items-start gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-800 dark:text-rose-200">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
              <span>
                <b>The saved credentials can't be decrypted</b> (the server's SECRET_KEY changed). Re-enter the connection string and save. Until then the environment
                configuration is used.
              </span>
            </div>
          )}

          <section className="card space-y-5 p-6">
            <h2 className="font-bold">Provider</h2>
            <Segmented
              value={form.backend}
              onChange={(v) => set("backend", v)}
              options={[
                { value: "azure", label: "Azure Blob Storage", icon: Cloud, hint: "Recommended for production. Direct browser uploads, SAS-secured streaming." },
                { value: "local", label: "Local disk", icon: HardDrive, hint: "Development only - files stay on this server's disk." },
              ]}
            />
          </section>

          {isAzure ? (
            <section className="card space-y-5 p-6">
              <h2 className="font-bold">Authentication</h2>
              <Segmented
                value={form.auth_mode}
                onChange={(v) => set("auth_mode", v)}
                options={[
                  { value: "connection_string", label: "Connection string", icon: KeyRound, hint: "Account key - simplest; stored encrypted." },
                  { value: "managed_identity", label: "Managed identity", icon: ShieldCheck, hint: "No secrets. Requires Azure-hosted app with RBAC roles." },
                ]}
              />
              {form.auth_mode === "connection_string" ? (
                <Field
                  label="Connection string"
                  htmlFor="cs"
                  hint={
                    s.has_connection_string && s.backend === "azure"
                      ? `A connection string for '${s.account_name}' is saved. Leave blank to keep it.`
                      : "Azure portal → Storage account → Security + networking → Access keys → Connection string."
                  }
                >
                  <Textarea
                    id="cs"
                    rows={3}
                    autoComplete="off"
                    spellCheck={false}
                    value={form.connection_string}
                    onChange={(e) => set("connection_string", e.target.value)}
                    placeholder={s.has_connection_string ? "••••••••••••  (saved)" : "DefaultEndpointsProtocol=https;AccountName=…;AccountKey=…;EndpointSuffix=core.windows.net"}
                    className="font-mono text-[12.5px] [-webkit-text-security:disc] focus:[-webkit-text-security:none]"
                  />
                </Field>
              ) : (
                <>
                  <Field label="Blob service URL" htmlFor="au" required>
                    <Input id="au" value={form.account_url} onChange={(e) => set("account_url", e.target.value)} placeholder="https://mystorage.blob.core.windows.net" className="font-mono text-[13px]" />
                  </Field>
                  <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface-2/60 p-4 text-xs text-fg-muted">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                    <span>
                      Assign the app's managed identity the <b>Storage Blob Data Contributor</b> and <b>Storage Blob Delegator</b> roles on the storage account. CORS must then be
                      configured in the Azure portal (or here, if the identity has Storage Account Contributor).
                    </span>
                  </div>
                </>
              )}
              <Field label="Container" htmlFor="ct" hint="Created automatically if it doesn't exist. Lowercase letters, numbers and hyphens.">
                <Input id="ct" value={form.container} onChange={(e) => set("container", e.target.value.toLowerCase())} className="font-mono text-[13px]" />
              </Field>
            </section>
          ) : (
            <section className="card flex items-start gap-3 p-6 text-sm text-fg-muted">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
              <span>
                Local disk storage keeps files inside the server/container. They are lost when a container is recreated unless a volume is mounted. Use Azure Blob Storage for
                production.
              </span>
            </section>
          )}

          {isAzure && (
            <section className="card space-y-4 p-6">
              <div>
                <h2 className="font-bold">Browser access (CORS)</h2>
                <p className="mt-1 text-sm text-fg-muted">Assets are uploaded straight from the admin's browser to Blob Storage, so the storage account must accept requests from this site's address.</p>
              </div>
              <OriginsInput value={form.cors_origins} onChange={(v) => set("cors_origins", v)} />
              <Checkbox checked={form.apply_cors} onChange={(v) => set("apply_cors", v)} label="Configure these CORS rules on the storage account automatically" />
            </section>
          )}

          <section className="card overflow-hidden">
            <button className="flex w-full items-center justify-between px-6 py-4 text-left font-bold" onClick={() => setAdvanced((a) => !a)} aria-expanded={advanced}>
              Advanced
              <ChevronDown className={cn("h-4 w-4 transition", advanced && "rotate-180")} />
            </button>
            {advanced && (
              <div className="grid gap-5 border-t border-line p-6 sm:grid-cols-2">
                <Field label="Signed link lifetime (minutes)" htmlFor="sas" hint="How long viewing/download links stay valid.">
                  <Input id="sas" type="number" min={5} max={1440} value={form.sas_expiry_minutes} onChange={(e) => set("sas_expiry_minutes", Number(e.target.value))} />
                </Field>
                <Field label="Maximum upload size (MB)" htmlFor="max" hint="Per file. Direct uploads support very large videos.">
                  <Input id="max" type="number" min={1} value={form.max_upload_mb} onChange={(e) => set("max_upload_mb", Number(e.target.value))} />
                </Field>
                {isAzure && (
                  <Field label="Public endpoint override" htmlFor="pe" hint="Only for emulators/proxies, e.g. http://localhost:10000 for Azurite." className="sm:col-span-2">
                    <Input id="pe" value={form.public_endpoint} onChange={(e) => set("public_endpoint", e.target.value)} placeholder="(none)" className="font-mono text-[13px]" />
                  </Field>
                )}
              </div>
            )}
          </section>

          {steps && (
            <section className="card animate-slide-up p-6" aria-live="polite">
              <h2 className="mb-4 font-bold">Connection test</h2>
              <ol className="space-y-3">
                {steps.map((st) => (
                  <li key={st.name} className="flex items-start gap-3">
                    <StepIcon status={st.status} />
                    <div className="min-w-0 text-sm">
                      <div className="font-semibold">{st.name}</div>
                      {st.detail && <div className={cn("break-words text-fg-muted", st.status === "error" && "text-rose-600 dark:text-rose-300")}>{st.detail}</div>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <div className="glass sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-line p-3 shadow-lift">
            {s.source === "ui" && (
              <Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} className="mr-auto" onClick={() => setConfirmReset(true)}>
                Use environment defaults
              </Button>
            )}
            <Button variant="outline" icon={testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />} disabled={testing || saving} onClick={test}>
              Test connection
            </Button>
            <Button loading={saving} disabled={testing} onClick={save}>
              Save & apply
            </Button>
          </div>
        </div>

        {/* ---------------- Status ---------------- */}
        <aside className="space-y-6 xl:sticky xl:top-24 xl:self-start">
          <section className="card overflow-hidden">
            <div className={cn("p-6 text-white", statusTone === "success" ? "bg-gradient-to-br from-emerald-500 to-teal-600" : statusTone === "warning" ? "bg-gradient-to-br from-amber-500 to-orange-600" : "bg-gradient-to-br from-rose-500 to-red-600")}>
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/20 backdrop-blur">
                  {s.backend === "azure" ? <Cloud className="h-5 w-5" /> : <HardDrive className="h-5 w-5" />}
                </span>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-white/80">Active storage</div>
                  <div className="text-lg font-bold">{s.backend === "azure" ? "Azure Blob Storage" : "Local disk"}</div>
                </div>
              </div>
              <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold backdrop-blur">
                <span className={cn("h-2 w-2 rounded-full", s.healthy ? "bg-white" : "animate-pulse bg-white")} />
                {s.healthy ? "Connected" : "Unreachable"}
              </div>
            </div>
            <div className="divide-y divide-line px-6 py-2">
              <Row label="Configured in">
                <Badge tone={s.source === "ui" ? "brand" : "neutral"}>{s.source === "ui" ? "Admin console" : "Environment variables"}</Badge>
              </Row>
              {s.backend === "azure" && <Row label="Account">{s.account_name ?? "—"}</Row>}
              {s.backend === "azure" && <Row label="Auth">{s.auth_mode === "connection_string" ? "Account key" : "Managed identity"}</Row>}
              <Row label="Container">
                <code className="text-xs">{s.container}</code>
              </Row>
              {s.endpoint && (
                <Row label="Endpoint">
                  <code className="text-xs" title={s.endpoint}>
                    {s.endpoint}
                  </code>
                </Row>
              )}
              <Row label="CORS origins">{s.cors_origins.length ? s.cors_origins.length : "—"}</Row>
              {s.updated_at && (
                <Row label="Last changed">
                  {timeAgo(s.updated_at)}
                  {s.updated_by && <span className="text-fg-subtle"> · {s.updated_by}</span>}
                </Row>
              )}
            </div>
          </section>

          <section className="card p-6 text-sm text-fg-muted">
            <div className="mb-3 flex items-center gap-2 font-bold text-fg">
              <Database className="h-4 w-4 text-brand-500" /> Folder structure
            </div>
            <pre className="overflow-x-auto rounded-xl bg-surface-2 p-3 text-[11.5px] leading-5">{`${s.container}/
└─ projects/<project>/
   └─ solutions/<solution>/
      ├─ content/description.md
      ├─ videos/  presentations/
      ├─ documents/  images/
      └─ thumbnails/`}</pre>
            <p className="mt-3 text-xs">
              Switching accounts doesn't move existing files. Copy the container with <code>azcopy</code> first so existing assets keep working.
            </p>
          </section>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        danger={false}
        confirmLabel="Reset"
        title="Use environment configuration?"
        message="The connection saved in the admin console is removed and the server falls back to its environment variables."
        onConfirm={() => reset.mutateAsync()}
      />
    </div>
  );
}
