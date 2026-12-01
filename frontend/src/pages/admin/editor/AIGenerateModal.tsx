import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Check, RotateCcw, Sparkles, Square, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/Markdown";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Badge } from "@/components/ui/Misc";
import { Modal } from "@/components/ui/Modal";
import { api, errorMessage, streamText } from "@/lib/api";

export function useAIStatus() {
  return useQuery({
    queryKey: ["ai-status"],
    queryFn: () => api.get<{ enabled: boolean; model: string; provider: string }>("/api/admin/ai/status"),
    staleTime: 10 * 60_000,
  });
}

interface Props {
  open: boolean;
  onClose: () => void;
  name: string;
  tagline: string;
  existing: string;
  initialMode: "generate" | "improve";
  onApply: (md: string) => void;
}

export function AIGenerateModal({ open, onClose, name, tagline, existing, initialMode, onApply }: Props) {
  const status = useAIStatus();
  const [mode, setMode] = useState(initialMode);
  const [inputs, setInputs] = useState({ problem: "", audience: "", features: "", technology: "", benefits: "", notes: "" });
  const [tone, setTone] = useState("professional");
  const [length, setLength] = useState("medium");
  const [output, setOutput] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const outRef = useRef<HTMLDivElement>(null);

  useEffect(() => setMode(initialMode), [initialMode, open]);
  useEffect(() => {
    if (running && outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight;
  }, [output, running]);
  useEffect(() => () => ctrl.current?.abort(), []);

  const set = (k: keyof typeof inputs, v: string) => setInputs((s) => ({ ...s, [k]: v }));

  async function run() {
    setError(null);
    setOutput("");
    setRunning(true);
    ctrl.current = new AbortController();
    try {
      await streamText(
        "/api/admin/ai/generate",
        { solution_name: name || "Untitled solution", tagline, ...inputs, tone, length, mode, existing_md: mode === "improve" ? existing : null },
        (chunk) => setOutput((o) => o + chunk),
        ctrl.current.signal,
      );
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError(errorMessage(e));
    } finally {
      setRunning(false);
    }
  }

  const disabled = status.data && !status.data.enabled;
  const hasInput = mode === "improve" ? existing.trim().length > 0 : Object.values(inputs).some((v) => v.trim());

  return (
    <Modal
      open={open}
      onClose={() => {
        ctrl.current?.abort();
        onClose();
      }}
      size="full"
      title={
        <span className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-gradient text-white shadow-glow">
            <Sparkles className="h-4 w-4" />
          </span>
          Generate with AI
        </span>
      }
      badge={status.data && <Badge tone="brand">{status.data.provider} · {status.data.model}</Badge>}
      description="Describe the solution in your own words — Mistral AI turns it into a polished, customer-ready description."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="gradient"
            icon={<Check className="h-4 w-4" />}
            disabled={!output || running}
            onClick={() => {
              onApply(output.trim());
              onClose();
            }}
          >
            Use this content
          </Button>
        </>
      }
    >
      {disabled && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <b>Mistral AI isn't configured.</b> Set the <code>MISTRAL_API_KEY</code> environment variable on the server to enable AI generation.
          </div>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <div className="space-y-4">
          <div className="inline-flex w-full rounded-xl border border-line bg-surface-2 p-1">
            {(["generate", "improve"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                disabled={m === "improve" && !existing.trim()}
                className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition disabled:opacity-40 ${mode === m ? "bg-surface shadow-soft" : "text-fg-muted"}`}
              >
                {m === "generate" ? "Write from details" : "Improve existing"}
              </button>
            ))}
          </div>
          <Field label="What problem does it solve?" htmlFor="ai-problem">
            <Textarea id="ai-problem" rows={3} value={inputs.problem} onChange={(e) => set("problem", e.target.value)} placeholder="e.g. Retailers lose 4% of sales to empty shelves they discover too late…" />
          </Field>
          <Field label="Key features" htmlFor="ai-features" hint="One per line works great.">
            <Textarea id="ai-features" rows={4} value={inputs.features} onChange={(e) => set("features", e.target.value)} placeholder={"Real-time shelf monitoring\nPlanogram compliance alerts\nPower BI dashboards"} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Target audience" htmlFor="ai-aud">
              <Input id="ai-aud" value={inputs.audience} onChange={(e) => set("audience", e.target.value)} placeholder="Retail ops leaders" />
            </Field>
            <Field label="Technology" htmlFor="ai-tech">
              <Input id="ai-tech" value={inputs.technology} onChange={(e) => set("technology", e.target.value)} placeholder="Azure, Computer Vision" />
            </Field>
          </div>
          <Field label="Business benefits" htmlFor="ai-ben">
            <Textarea id="ai-ben" rows={2} value={inputs.benefits} onChange={(e) => set("benefits", e.target.value)} placeholder="Reduce out-of-stocks by 30%, faster restocking…" />
          </Field>
          <Field label="Anything else?" htmlFor="ai-notes">
            <Textarea id="ai-notes" rows={2} value={inputs.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Deployment options, integrations, pricing model…" />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Tone" htmlFor="ai-tone">
              <Select id="ai-tone" value={tone} onChange={(e) => setTone(e.target.value)}>
                <option value="professional">Professional</option>
                <option value="persuasive">Persuasive</option>
                <option value="technical">Technical</option>
                <option value="friendly">Friendly</option>
              </Select>
            </Field>
            <Field label="Length" htmlFor="ai-len">
              <Select id="ai-len" value={length} onChange={(e) => setLength(e.target.value)}>
                <option value="short">Short</option>
                <option value="medium">Medium</option>
                <option value="detailed">Detailed</option>
              </Select>
            </Field>
          </div>
          {running ? (
            <Button variant="outline" className="w-full" icon={<Square className="h-4 w-4" />} onClick={() => ctrl.current?.abort()}>
              Stop generating
            </Button>
          ) : (
            <Button variant="gradient" size="lg" className="w-full" disabled={!!disabled || !hasInput} icon={output ? <RotateCcw className="h-4 w-4" /> : <Wand2 className="h-4 w-4" />} onClick={run}>
              {output ? "Regenerate" : mode === "improve" ? "Improve description" : "Generate description"}
            </Button>
          )}
        </div>

        <div ref={outRef} className="relative min-h-[420px] overflow-y-auto rounded-2xl border border-line bg-surface-2/40 p-6 lg:max-h-[68vh]">
          {error ? (
            <div className="flex items-start gap-3 text-sm text-rose-600">
              <AlertCircle className="mt-0.5 h-5 w-5" /> {error}
            </div>
          ) : output ? (
            <>
              <Markdown>{output}</Markdown>
              {running && <span className="ml-1 inline-block h-5 w-2 animate-pulse rounded-sm bg-brand-500 align-middle" />}
            </>
          ) : (
            <div className="flex h-full min-h-[380px] flex-col items-center justify-center text-center">
              <div className="relative mb-4">
                <div className={`absolute inset-0 rounded-2xl bg-brand-gradient blur-xl ${running ? "animate-pulse opacity-60" : "opacity-25"}`} />
                <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-gradient text-white">
                  <Sparkles className="h-6 w-6" />
                </div>
              </div>
              <div className="font-bold">{running ? "Writing your description…" : "Your AI draft appears here"}</div>
              <p className="mt-1 max-w-sm text-sm text-fg-muted">Fill in a few details on the left. You can edit everything before saving.</p>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
