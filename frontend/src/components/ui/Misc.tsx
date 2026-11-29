import {
  File,
  FileImage,
  FileText,
  Film,
  Link2,
  Loader2,
  Play,
  Presentation,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn, fileExt, formatDuration, gradientFor, initials } from "@/lib/format";
import type { Asset, AssetKind } from "@/lib/types";

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-brand-gradient shadow-glow">
        <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="currentColor" aria-hidden>
          <rect x="4" y="4" width="7" height="7" rx="1.6" />
          <rect x="13" y="4" width="7" height="7" rx="1.6" opacity=".85" />
          <rect x="4" y="13" width="7" height="7" rx="1.6" opacity=".85" />
          <path d="M13 13h7v7.2l-3.5-2.4-3.5 2.4z" opacity=".65" />
        </svg>
      </span>
      {!compact && (
        <span className="font-display text-[17px] font-extrabold tracking-tight text-fg">
          Solution<span className="text-brand-gradient">Gallery</span>
        </span>
      )}
    </span>
  );
}

export function Badge({
  children,
  color,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  color?: string;
  tone?: "neutral" | "brand" | "success" | "warning" | "danger";
  className?: string;
}) {
  const tones = {
    neutral: "bg-surface-2 text-fg-muted border-line",
    brand: "bg-brand-500/10 text-brand-700 border-brand-500/20 dark:text-brand-300",
    success: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-300",
    warning: "bg-amber-500/10 text-amber-700 border-amber-500/25 dark:text-amber-300",
    danger: "bg-rose-500/10 text-rose-700 border-rose-500/20 dark:text-rose-300",
  };
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold", !color && tones[tone], className)}
      style={color ? { backgroundColor: `${color}18`, color, borderColor: `${color}33` } : undefined}
    >
      {color && <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />}
      {children}
    </span>
  );
}

export function Avatar({ name, size = 36, className }: { name: string; size?: number; className?: string }) {
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white ring-2 ring-surface", className)}
      style={{ width: size, height: size, fontSize: size * 0.38, background: gradientFor(name) }}
      aria-hidden
    >
      {initials(name) || "?"}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-5 w-5 animate-spin text-brand-500", className)} aria-label="Loading" />;
}

export function PageLoader() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <Spinner className="h-7 w-7" />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-xl", className)} aria-hidden />;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-3xl border border-dashed border-line-strong bg-surface/60 px-6 py-16 text-center", className)}>
      <div className="relative mb-5">
        <div className="absolute inset-0 rounded-2xl bg-brand-gradient opacity-25 blur-xl" />
        <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-gradient text-white shadow-glow">
          <Icon className="h-6 w-6" />
        </div>
      </div>
      <h3 className="text-lg font-bold">{title}</h3>
      {description && <p className="mt-1.5 max-w-md text-sm text-fg-muted">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-brand-600 dark:text-brand-400">{eyebrow}</div>}
        <h1 className="text-2xl font-extrabold text-fg sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[15px] text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: { value: T; label: ReactNode; icon?: LucideIcon; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={cn("inline-flex gap-1 rounded-2xl border border-line bg-surface-2 p-1", className)}>
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition",
              active ? "bg-surface text-fg shadow-soft" : "text-fg-muted hover:text-fg",
            )}
          >
            {t.icon && <t.icon className={cn("h-4 w-4", active && "text-brand-600 dark:text-brand-400")} />}
            {t.label}
            {t.count !== undefined && (
              <span className={cn("rounded-full px-1.5 text-[11px]", active ? "bg-brand-500/10 text-brand-600" : "bg-surface-3")}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------- assets
export const KIND_META: Record<AssetKind, { label: string; icon: LucideIcon; gradient: string }> = {
  video: { label: "Video", icon: Film, gradient: "linear-gradient(135deg,#6366f1,#a855f7)" },
  presentation: { label: "Presentation", icon: Presentation, gradient: "linear-gradient(135deg,#f97316,#ef4444)" },
  document: { label: "Document", icon: FileText, gradient: "linear-gradient(135deg,#0ea5e9,#2563eb)" },
  image: { label: "Image", icon: FileImage, gradient: "linear-gradient(135deg,#10b981,#0d9488)" },
  link: { label: "Link", icon: Link2, gradient: "linear-gradient(135deg,#8b5cf6,#ec4899)" },
  other: { label: "File", icon: File, gradient: "linear-gradient(135deg,#64748b,#334155)" },
};

/** 16:9 thumbnail with graceful, branded fallback per asset type. */
export function AssetThumb({
  asset,
  className,
  showPlay,
  rounded = "rounded-xl",
}: {
  asset: Pick<Asset, "kind" | "thumbnail_url" | "file_name" | "title" | "duration_seconds">;
  className?: string;
  showPlay?: boolean;
  rounded?: string;
}) {
  const [failed, setFailed] = useState(false);
  const meta = KIND_META[asset.kind] ?? KIND_META.other;
  const Icon = meta.icon;
  const ext = fileExt(asset.file_name);
  const duration = formatDuration(asset.duration_seconds);
  return (
    <div className={cn("group/thumb relative aspect-video overflow-hidden bg-surface-3", rounded, className)}>
      {asset.thumbnail_url && !failed ? (
        <img
          src={asset.thumbnail_url}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
        />
      ) : (
        <div className="relative flex h-full w-full items-center justify-center" style={{ background: meta.gradient }}>
          <div className="grid-dots absolute inset-0 opacity-30" />
          <div className="relative flex flex-col items-center gap-1.5 text-white">
            <Icon className="h-8 w-8 drop-shadow" strokeWidth={1.6} />
            {ext && <span className="rounded-md bg-white/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wider backdrop-blur">{ext}</span>}
          </div>
        </div>
      )}
      {showPlay && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition group-hover:bg-black/25">
          <span className="flex h-11 w-11 scale-90 items-center justify-center rounded-full bg-white/90 text-slate-900 opacity-0 shadow-lg transition group-hover:scale-100 group-hover:opacity-100">
            <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
          </span>
        </div>
      )}
      {duration && (
        <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-white">{duration}</span>
      )}
    </div>
  );
}
