import { useMutation, useQuery } from "@tanstack/react-query";
import { Columns2, Eye, FileUp, Pencil, Rocket, Sparkles, Tags, Wand2, X } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Markdown } from "@/components/Markdown";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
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
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-xl border border-line bg-surface px-2 py-1.5 focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15">
      {value.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-lg bg-brand-500/10 py-0.5 pl-2 pr-1 text-xs font-semibold text-brand-700 dark:text-brand-300">
          #{t}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== t))} className="rounded p-0.5 hover:bg-brand-500/20" aria-label={`Remove ${t}`}>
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

export function DetailsTab({ solution, onSaved }: { solution: SolutionAdmin | null; onSaved: (s: SolutionAdmin, created: boolean) => void }) {
  const [params] = useSearchParams();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api.get<Project[]>("/api/admin/projects") });
  const ai = useAIStatus();

  const initial = useMemo(
    () => ({
      project_id: solution?.project.id ?? params.get("project") ?? "",
      name: solution?.name ?? "",
      tagline: solution?.tagline ?? "",
      industry: solution?.industry ?? "",
      tags: solution?.tags ?? [],
      try_url: solution?.try_url ?? "",
      description_md: solution?.description_md ?? "",
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [solution?.id],
  );
  const [form, setForm] = useState(initial);
  const [view, setView] = useState<"write" | "split" | "preview">("split");
  const [aiOpen, setAiOpen] = useState<null | "generate" | "improve">(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const projectId = form.project_id || (projects.data?.length === 1 ? projects.data[0]!.id : "");
  const dirty = JSON.stringify({ ...form, project_id: projectId }) !== JSON.stringify(initial);
  const urlError = form.try_url && !/^https?:\/\/\S+$/i.test(form.try_url) ? "Enter a full URL starting with https://" : null;

  const save = useMutation({
    mutationFn: async () => {
      const body = { ...form, tagline: form.tagline || null, industry: form.industry || null, try_url: form.try_url || null };
      if (solution) {
        const { project_id: _p, ...rest } = body;
        return api.patch<SolutionAdmin>(`/api/admin/solutions/${solution.id}`, rest);
      }
      return api.post<SolutionAdmin>("/api/admin/solutions", { ...body, project_id: projectId });
    },
    onSuccess: (d) => {
      toast.success(solution ? "Changes saved" : "Solution created — now add your demo videos and assets");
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
    if (file.size > 2 * 1024 * 1024) return toast.error("Markdown file is too large (max 2 MB)");
    const text = await file.text();
    if (form.description_md.trim() && !window.confirm("Replace the current description with the uploaded file?")) return;
    set("description_md", text);
    // Pull the first H1 as name if empty
    const h1 = text.match(/^#\s+(.+)$/m)?.[1];
    if (!form.name && h1) set("name", h1.trim());
    toast.success(`Imported ${file.name}`);
  }

  const canSave = form.name.trim() && projectId && !urlError && (dirty || !solution);

  return (
    <div className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
      {/* Meta */}
      <div className="card h-fit space-y-5 p-6">
        <h2 className="font-bold">Solution details</h2>
        <Field label="Project" htmlFor="proj" required hint={solution ? "Project can't be changed after creation (it defines the storage folder)." : undefined}>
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
          <h2 className="mr-auto font-bold">Description</h2>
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
          <Button size="sm" variant="outline" icon={<FileUp className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>
            Upload .md
          </Button>
          {form.description_md.trim() && (
            <Button size="sm" variant="outline" icon={<Wand2 className="h-4 w-4" />} onClick={() => setAiOpen("improve")}>
              Improve with AI
            </Button>
          )}
          <Button size="sm" variant="gradient" icon={<Sparkles className="h-4 w-4" />} onClick={() => setAiOpen("generate")}>
            Generate with AI
          </Button>
          <div className="ml-1 hidden rounded-lg border border-line bg-surface-2 p-0.5 sm:flex" role="group" aria-label="Editor layout">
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
                className={cn("rounded-md p-1.5 transition", view === v ? "bg-surface text-fg shadow-sm" : "text-fg-subtle hover:text-fg")}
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
              placeholder={"## Overview\nDescribe the solution in Markdown…\n\n## Key Features\n- **Feature** — what it does"}
              className="min-h-[560px] resize-none rounded-none border-0 bg-transparent font-mono text-[13px] leading-6 shadow-none focus:ring-0"
              aria-label="Description markdown"
            />
          )}
          {view !== "write" && (
            <div className={cn("overflow-y-auto bg-surface-2/30 p-6", view === "split" && "border-t border-line lg:border-l lg:border-t-0")}>
              {form.description_md.trim() ? (
                <Markdown>{form.description_md}</Markdown>
              ) : (
                <p className="text-sm text-fg-subtle">Live preview appears here. Upload a markdown file or let AI draft one for you.</p>
              )}
            </div>
          )}
        </div>
        <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur">
          <span className="text-xs text-fg-subtle">
            {form.description_md.trim().split(/\s+/).filter(Boolean).length} words · stored as <code>content/description.md</code>
          </span>
          <div className="flex gap-2">
            {dirty && solution && (
              <Button variant="ghost" onClick={() => setForm(initial)}>
                Discard
              </Button>
            )}
            <Button loading={save.isPending} disabled={!canSave} onClick={() => save.mutate()}>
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
    </div>
  );
}
