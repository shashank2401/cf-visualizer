import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Globe, Search } from "lucide-react";
import { normalizeZone, zones } from "../calendar";
import { cn } from "../lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

const localZone =
  normalizeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? "UTC";

const PINNED = [...new Set([localZone, "UTC", "Etc/GMT-3", "Asia/Kolkata"])];

export function formatZoneLabel(z: string): string {
  const prefix = z === localZone ? "Local · " : "";
  if (z === "Etc/GMT-3") return prefix + "CF calendar · UTC+3";
  if (z === "Asia/Kolkata") return prefix + "IST · Kolkata";
  return prefix + z;
}

export function ZonePicker({
  value,
  set,
  className,
}: {
  value: string;
  set: (zone: string) => void;
  className?: string;
}) {
  const safe = normalizeZone(value) ?? "UTC";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return {
        pinned: PINNED,
        rest: zones.filter((z) => !PINNED.includes(z)),
      };
    }
    const matches = zones.filter((z) => {
      const label = formatZoneLabel(z).toLowerCase();
      return z.toLowerCase().includes(q) || label.includes(q);
    });
    return { pinned: [] as string[], rest: matches };
  }, [query]);

  function choose(z: string) {
    set(z);
    setOpen(false);
    setQuery("");
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-label="Timezone"
          className={cn(
            "inline-flex h-8 items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-fg transition-colors hover:border-border-strong hover:bg-surface cursor-pointer min-w-[168px] max-w-full",
            className,
          )}
        >
          <span className="flex items-center gap-1.5 truncate">
            <Globe className="h-3.5 w-3.5 shrink-0 text-muted" />
            <span className="truncate">{formatZoneLabel(safe)}</span>
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-subtle" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        <div className="flex items-center gap-2 border-b border-border px-2.5 py-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-subtle" />
          <input
            autoFocus
            type="text"
            aria-label="Search timezone"
            placeholder="Search IANA timezone…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const first = filtered.pinned[0] ?? filtered.rest[0];
                if (first) choose(first);
              }
            }}
            className="w-full bg-transparent text-xs text-fg placeholder:text-subtle focus:outline-none"
          />
        </div>
        <div
          role="listbox"
          aria-label="Timezones"
          className="max-h-64 overflow-y-auto p-1"
        >
          {filtered.pinned.length > 0 && (
            <>
              <div className="px-2 py-1 font-mono text-[10px] font-medium uppercase tracking-wider text-subtle">
                Common
              </div>
              {filtered.pinned.map((z) => (
                <ZoneOption
                  key={z}
                  zone={z}
                  selected={z === safe}
                  onSelect={choose}
                />
              ))}
              <div className="my-1 h-px bg-border" />
              <div className="px-2 py-1 font-mono text-[10px] font-medium uppercase tracking-wider text-subtle">
                All IANA zones
              </div>
            </>
          )}
          {filtered.rest.length === 0 && filtered.pinned.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-muted">
              No matching timezone.
            </p>
          ) : (
            filtered.rest.map((z) => (
              <ZoneOption
                key={z}
                zone={z}
                selected={z === safe}
                onSelect={choose}
              />
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ZoneOption({
  zone,
  selected,
  onSelect,
}: {
  zone: string;
  selected: boolean;
  onSelect: (z: string) => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-zone={zone}
      onClick={() => onSelect(zone)}
      className={cn(
        "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer",
        selected
          ? "bg-accent-soft font-medium text-accent"
          : "text-fg hover:bg-surface",
      )}
    >
      <span className="truncate">{formatZoneLabel(zone)}</span>
      {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
    </button>
  );
}
