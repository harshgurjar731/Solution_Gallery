import { useMutation, useQuery } from "@tanstack/react-query";
import { Columns2, Eye, FileUp, Pencil, Rocket, Sparkles, Tags, Wand2, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Markdown } from "@/components/Markdown";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { ConfirmDialog } from "@/components/ui/Modal";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/format";
import type { Project, SolutionAdmin } from "@/lib/types";
import { AIGenerateModal, useAIStatus } from "./AIGenerateModal";

function TagInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const parts = raw
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (parts.length) onChange(Array.from(new Set([...value, ...parts])).slice(0, 20));
    setDraft("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(draft);
    } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
  };
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-xl border border-line bg-surface px-2 py-1.5 shadow-[var(--edge-light)] transition-colors duration-[var(--dur-micro)] hover:border-line-strong focus-within:border-brand-600 focus-within:outline-2 focus-within:outline-brand-600/40">
      {value.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-0.5 pl-2.5 pr-1 text-[13px] font-medium text-brand-700">
          #{t}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== t))} className="rounded-full p-0.5 transition-colors duration-[var(--dur-micro)] hover:bg-brand-600 hover:text-on-brand" aria-label={`Remove ${t}`}>
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => draft && add(draft)}
        placeholder={value.length ? "" : "Add tags and press Enter"}
        className="min-w-28 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-fg-subtle"
        aria-label="Add tag"
      />
    </div>
  );
}

function toForm(s: SolutionAdmin | null, defaultProject = "") {
  return {
    project_id: s?.project.id ?? defaultProject,
    name: s?.name ?? "",
    tagline: s?.tagline ?? "",
    industry: s?.industry ?? "",
    tags: s?.tags ?? [],
    try_url: s?.try_url ?? "",
    description_md: s?.description_md ?? "",
  };
}

type Form = ReturnType<typeof toForm>;

/** Takes `next` for every field that still matches `base`, and keeps the fields edited since then. */
function rebase(form: Form, base: Form, next: Form): Form {
  const edited = (Object.keys(next) as (keyof Form)[]).filter((k) => JSON.stringify(form[k]) !== JSON.stringify(base[k]));
  return { ...next, ...Object.fromEntries(edited.map((k) => [k, form[k]])) };
}

export function DetailsTab({
  solution,
  onSaved,
  onDirtyChange,
}: {
  solution: SolutionAdmin | null;
  onSaved: (s: SolutionAdmin, created: boolean) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [params] = useSearchParams();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api.get<Project[]>("/api/admin/projects") });
  const ai = useAIStatus();

  // `saved` is the latest version on the server: unsaved edits are measured against it, and Discard returns to it
  const [saved, setSaved] = useState(() => toForm(solution, params.get("project") ?? ""));
  const [form, setForm] = useState(saved);
  const [source, setSource] = useState(solution);
  if (solution && solution !== source) {
    // The solution was saved or reloaded while this tab was open (or hidden)
    const next = toForm(solution);
    setSource(solution);
    setSaved(next);
    setForm((f) => rebase(f, saved, next));
  }
  // Only once we know: if the check fails, the AI dialog explains any problem
  const aiOff = ai.data && !ai.data.enabled ? "Your server isn’t set up for AI yet" : undefined;
  const [view, setView] = useState<"write" | "split" | "preview">("split");
  const [aiOpen, setAiOpen] = useState<null | "generate" | "improve">(null);
  const [pendingImport, setPendingImport] = useState<{ name: string; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const projectId = form.project_id || (projects.data?.length === 1 ? projects.data[0]!.id : "");
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  useLayoutEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  const urlError = form.try_url && !/^https?:\/\/\S+$/i.test(form.try_url) ? "Enter a full URL starting with https://" : null;

  const save = useMutation({
    mutationFn: async (submitted: Form) => {
      const body = { ...submitted, tagline: submitted.tagline || null, industry: submitted.industry || null, try_url: submitted.try_url || null };
      if (solution) {
        const { project_id: _p, ...rest } = body;
        return api.patch<SolutionAdmin>(`/api/admin/solutions/${solution.id}`, rest);
      }
      return api.post<SolutionAdmin>("/api/admin/solutions", { ...body, project_id: projectId });
    },
    onSuccess: (d, submitted) => {
      // Use the server's version of what was sent (it tidies tags), but keep anything typed during the save
      const next = toForm(d);
      setSaved(next);
      setForm((f) => rebase(f, submitted, next));
      toast.success(solution ? "Changes saved" : "Solution created. Now add your demo videos and assets.");
      onSaved(d, !solution);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const suggest = useMutation({
    mutationFn: () => api.post<{ tagline: string; industry: string; tags: string[] }>("/api/admin/ai/suggest", { name: form.name, description_md: form.description_md }),
    onSuccess: (r) => {
      setForm((f) => ({
        ...f,
        tagline: f.tagline || r.tagline,
        industry: f.industry || r.industry,
        tags: Array.from(new Set([...f.tags, ...r.tags])),
      }));
      toast.success("Suggestions applied to empty fields and tags");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  async function importMarkdown(file: File) {
    if (file.size > 2 * 1024 * 1024) return toast.error("This file is too large (max 2 MB)");
    const imported = { name: file.name, text: await file.text() };
    if (form.description_md.trim()) setPendingImport(imported);
    else applyImport(imported);
  }

  function applyImport({ name, text }: { name: string; text: string }) {
    set("description_md", text);
    // Pull the first H1 as name if empty
    const h1 = text.match(/^#\s+(.+)$/m)?.[1];
    if (!form.name && h1) set("name", h1.trim());
    toast.success(`Imported ${name}`);
  }

  const canSave = form.name.trim() && projectId && !urlError && (dirty || !solution);

  return (
    <div className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
      {/* Meta */}
      <div className="card h-fit space-y-5 p-6">
        <h2 className="text-lg">Solution details</h2>
        <Field label="Project" htmlFor="proj" required hint={solution ? "You can’t change the project after creating the solution." : undefined}>
          <Select id="proj" value={projectId} onChange={(e) => set("project_id", e.target.value)} disabled={!!solution}>
            <option value="" disabled>
              Select a project…
            </option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Solution name" htmlFor="sname" required>
          <Input id="sname" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Smart Shelf Analytics" maxLength={200} />
        </Field>
        <Field label="Tagline" htmlFor="stag" hint="One line that sells it. Shown under the title.">
          <Input id="stag" value={form.tagline} onChange={(e) => set("tagline", e.target.value)} placeholder="Never miss an empty shelf again" maxLength={300} />
        </Field>
        <Field label="Industry" htmlFor="sind">
          <Input id="sind" value={form.industry} onChange={(e) => set("industry", e.target.value)} placeholder="Retail & CPG" maxLength={120} />
        </Field>
        <Field label="Tags">
          <TagInput value={form.tags} onChange={(v) => set("tags", v)} />
        </Field>
        <Field label="Try-out link" htmlFor="stry" error={urlError} hint="Opens in a new window from the 'Try out solution' button.">
          <Input id="stry" value={form.try_url} onChange={(e) => set("try_url", e.target.value)} placeholder="https://demo.yourcompany.com" leading={<Rocket className="h-4 w-4" />} aria-invalid={!!urlError} />
        </Field>
        {ai.data?.enabled && (
          <Button variant="outline" className="w-full" icon={<Tags className="h-4 w-4" />} loading={suggest.isPending} disabled={form.description_md.trim().length < 20 || !form.name} onClick={() => suggest.mutate()}>
            Suggest tagline, industry & tags
          </Button>
        )}
      </div>

      {/* Description */}
      <div className="card flex min-w-0 flex-col overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <h2 className="mr-auto text-lg">Description</h2>
          <input
            ref={fileRef}
            type="file"
            accept=".md,.markdown,.txt,text/markdown,text/plain"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importMarkdown(f);
              e.target.value = "";
            }}
          />
          <ActionMenu
            size="sm"
            label="Add or improve"
            actions={[
              { label: "Upload a text file", icon: FileUp, onSelect: () => fileRef.current?.click() },
              { label: "Generate with AI", icon: Sparkles, disabledReason: aiOff, onSelect: () => setAiOpen("generate") },
              ...(form.description_md.trim() ? [{ label: "Improve with AI", icon: Wand2, disabledReason: aiOff, onSelect: () => setAiOpen("improve") }] : []),
            ]}
          />
          <div className="ml-1 hidden border border-line bg-surface-2 p-0.5 sm:flex" role="group" aria-label="Editor layout">
            {[
              { v: "write" as const, icon: Pencil, label: "Write" },
              { v: "split" as const, icon: Columns2, label: "Split" },
              { v: "preview" as const, icon: Eye, label: "Preview" },
            ].map(({ v, icon: Icon, label }) => (
              <button
                key={v}
                onClick={() => setView(v)}
                aria-pressed={view === v}
                title={label}
                className={cn("p-1.5 transition", view === v ? "bg-surface text-fg" : "text-fg-subtle hover:text-fg")}
              >
                <Icon className="h-4 w-4" />
                <span className="sr-only">{label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className={cn("grid min-h-[560px] flex-1", view === "split" && "lg:grid-cols-2")}>
          {view !== "preview" && (
            <Textarea
              value={form.description_md}
              onChange={(e) => set("description_md", e.target.value)}
              placeholder={"## Overview\nDescribe the solution in Markdown…\n\n## Key Features\n- **Feature**: what it does"}
              className="min-h-[560px] resize-none border-0 bg-transparent font-mono text-[13px] leading-6 shadow-none focus:ring-0"
              aria-label="Description markdown"
            />
          )}
          {view !== "write" && (
            <div className={cn("overflow-y-auto bg-surface-2/30 p-6", view === "split" && "border-t border-line lg:border-l lg:border-t-0")}>
              {form.description_md.trim() ? (
                <Markdown>{form.description_md}</Markdown>
              ) : (
                <p className="text-sm text-fg-subtle">Your preview appears here as you write.{!aiOff && " You can also upload a text file or draft it with AI."}</p>
              )}
            </div>
          )}
        </div>
        <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-line bg-surface/95 px-4 py-3">
          <span className="text-xs text-fg-subtle">
            {form.description_md.trim().split(/\s+/).filter(Boolean).length} words
          </span>
          <div className="flex gap-2">
            {dirty && solution && (
              <Button variant="ghost" onClick={() => setForm(saved)}>
                Discard
              </Button>
            )}
            <Button loading={save.isPending} disabled={!canSave} onClick={() => save.mutate(form)}>
              {solution ? "Save changes" : "Create solution"}
            </Button>
          </div>
        </div>
      </div>

      <AIGenerateModal
        open={!!aiOpen}
        initialMode={aiOpen ?? "generate"}
        onClose={() => setAiOpen(null)}
        name={form.name}
        tagline={form.tagline}
        existing={form.description_md}
        onApply={(md) => set("description_md", md)}
      />
      <ConfirmDialog
        open={!!pendingImport}
        onClose={() => setPendingImport(null)}
        onConfirm={() => applyImport(pendingImport!)}
        title="Replace the description?"
        message={`The current description will be replaced with ${pendingImport?.name}.`}
        confirmLabel="Replace"
      />
    </div>
  );
}
