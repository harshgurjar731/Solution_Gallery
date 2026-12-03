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
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { cn, fileExt, formatDuration, initials } from "@/lib/format";
import type { Asset, AssetKind } from "@/lib/types";

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-display text-[20px] font-normal leading-none tracking-[-0.03em]", className)}>
      {compact ? <span aria-hidden>SG</span> : "Solution Gallery"}
    </span>
  );
}

/** `color` is the project's own colour, shown as a small square key beside its name. As a text colour, most are too pale to read. */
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
    neutral: "bg-surface-3 text-fg-muted",
    brand: "bg-brand-50 text-brand-700",
    success: "bg-good-soft text-good",
    warning: "bg-caution-soft text-caution",
    danger: "bg-danger-soft text-danger",
  };
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12.5px] font-medium leading-5", tones[color ? "neutral" : tone], className)}>
      {color && <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />}
      {children}
    </span>
  );
}

export function Avatar({ name, size = 36, className }: { name: string; size?: number; className?: string }) {
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-brand-50 font-medium text-brand-700", className)}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      aria-hidden
    >
      {initials(name) || "?"}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-5 w-5 animate-spin text-fg-subtle", className)} aria-label="Loading" />;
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
    <div className={cn("flex flex-col items-start py-12", className)}>
      <Icon className="mb-4 h-5 w-5 text-fg-subtle" strokeWidth={1.75} aria-hidden />
      <h3 className="text-xl">{title}</h3>
      {description && <p className="mt-2 max-w-md text-[15px] text-fg-muted">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 pb-2 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[clamp(1.9rem,1.4rem+1.4vw,2.6rem)] leading-[1.04]">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-[15px] text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

interface Segment<T extends string> {
  value: T;
  label: ReactNode;
  icon?: LucideIcon;
  count?: number;
}

// Pills on a sunk track; the chosen one is pool blue
const segments = "inline-flex gap-1 rounded-full bg-surface-3 p-1";
const segment = (active: boolean) =>
  cn(
    "inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors duration-[var(--dur-micro)]",
    active ? "bg-surface text-fg shadow-soft" : "text-fg-muted hover:text-fg",
  );

function SegmentContent<T extends string>({ item, active }: { item: Segment<T>; active: boolean }) {
  return (
    <>
      {item.icon && <item.icon className="h-4 w-4" aria-hidden />}
      {item.label}
      {item.count !== undefined && <span className={cn("code rounded-full px-1.5 text-[12px]", active ? "bg-brand-50 text-brand-700" : "text-fg-subtle")}>{item.count}</span>}
    </>
  );
}

/** Switches between <TabPanel>s that have the same `id`. To filter a list instead, use <FilterButtons>. */
export function Tabs<T extends string>({ id, label, tabs, value, onChange }: { id: string; label: string; tabs: Segment<T>[]; value: T; onChange: (v: T) => void }) {
  // Only the selected tab is in the Tab order; the arrow, Home and End keys move between tabs
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return; // e.g. Alt+Left is the browser's Back
    const i = tabs.findIndex((t) => t.value === value);
    const next = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 } as Record<string, number>)[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const n = (next + tabs.length) % tabs.length;
    onChange(tabs[n]!.value);
    e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[n]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={segments}>
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            id={`${id}-tab-${t.value}`}
            aria-controls={`${id}-panel-${t.value}`}
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.value)}
            className={segment(active)}
          >
            <SegmentContent item={t} active={active} />
          </button>
        );
      })}
    </div>
  );
}

/** Stays on the page while hidden, so its tab always has a panel to point to. */
export function TabPanel({ id, value, active, children }: { id: string; value: string; active: boolean; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`${id}-panel-${value}`} aria-labelledby={`${id}-tab-${value}`} hidden={!active}>
      {children}
    </div>
  );
}

/** Looks like <Tabs>, but filters what's already on the page, so these are toggle buttons. */
export function FilterButtons<T extends string>({ label, options, value, onChange }: { label: string; options: Segment<T>[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className={segments}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button key={o.value} type="button" aria-pressed={active} onClick={() => onChange(o.value)} className={segment(active)}>
            <SegmentContent item={o} active={active} />
          </button>
        );
      })}
    </div>
  );
}

/** Pale in light mode and dark in dark mode, so normal text stays readable on any color. */
const tint = (color: string) => `color-mix(in oklab, ${color} 22%, var(--color-paper-2))`;

/** Stands in for a missing cover. */
export function CoverPlaceholder({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <div
      className={cn("flex items-center justify-center font-display text-fg", className)}
      style={{ backgroundColor: tint(color) }}
      aria-hidden
    >
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}

// ---------------------------------------------------------------------------- assets
export const KIND_META: Record<AssetKind, { label: string; icon: LucideIcon }> = {
  video: { label: "Video", icon: Film },
  presentation: { label: "Presentation", icon: Presentation },
  document: { label: "Document", icon: FileText },
  image: { label: "Image", icon: FileImage },
  link: { label: "Link", icon: Link2 },
  other: { label: "File", icon: File },
};

/** 16:9 thumbnail; without a picture, the asset's type and file extension stand in on paper. */
export function AssetThumb({
  asset,
  className,
  showPlay,
}: {
  asset: Pick<Asset, "kind" | "thumbnail_url" | "file_name" | "title" | "duration_seconds">;
  className?: string;
  showPlay?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const meta = KIND_META[asset.kind] ?? KIND_META.other;
  const Icon = meta.icon;
  const ext = fileExt(asset.file_name);
  const duration = formatDuration(asset.duration_seconds);
  return (
    <div className={cn("group/thumb relative aspect-video overflow-hidden bg-surface-3", className)}>
      {asset.thumbnail_url && !failed ? (
        <img
          src={asset.thumbnail_url}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-brand-50 text-brand-700">
          <Icon className="h-7 w-7" strokeWidth={1.5} aria-hidden />
          {ext && <span className="code text-xs">{ext}</span>}
        </div>
      )}
      {showPlay && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-glass text-fg shadow-soft opacity-0 transition-opacity duration-[var(--dur-micro)] group-hover:opacity-100 group-focus-visible:opacity-100">
            <Play className="ml-0.5 h-4 w-4" fill="currentColor" aria-hidden />
          </span>
        </div>
      )}
      {duration && (
        <span className="code absolute bottom-1.5 right-1.5 rounded-full bg-stage/80 px-2 py-0.5 text-[11.5px] text-on-stage">{duration}</span>
      )}
    </div>
  );
}
