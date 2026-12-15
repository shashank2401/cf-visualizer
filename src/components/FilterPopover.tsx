import { Zone } from "../Account";
import { SlidersHorizontal } from "lucide-react";
import { calendar, shift } from "../calendar";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
export function FilterPopover({
  zone,
  since,
  min,
  until,
  setZone,
  setSince,
  setMin,
  setUntil,
  summary,
}: {
  zone: string;
  since: string;
  min: string;
  until: string;
  summary: string;
  setZone: (v: string) => void;
  setSince: (v: string) => void;
  setMin: (v: string) => void;
  setUntil: (v: string) => void;
}) {
  const todayInZone = calendar(zone)(Date.now() / 1000);
  const preset30 = shift(todayInZone, -29);
  const preset90 = shift(todayInZone, -89);
  const preset365 = shift(todayInZone, -364);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          aria-label="Filters"
          className={cn("max-lg:px-2", summary && "text-accent border-accent")}
        >
          <SlidersHorizontal size={14} />
          <span className="hidden max-w-36 truncate lg:inline">
            {summary || "Filters"}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Filter public history"
        collisionPadding={10}
        className="max-h-[80vh] overflow-auto space-y-3 p-4"
      >
        <h2 className="text-sm font-semibold">Filter public history</h2>
        <Zone
          value={zone}
          set={(z) => {
            setZone(z);
            localStorage.setItem("cf-zone", z);
          }}
        />

        <div
          className="flex w-full rounded-md border border-border bg-surface p-0.5 text-[11px]"
          aria-label="Date range presets"
        >
          {(
            [
              ["30D", preset30],
              ["90D", preset90],
              ["1Y", preset365],
              ["All", ""],
            ] as const
          ).map(([label, start]) => {
            const active = since === start && until === "";
            return (
              <button
                key={label}
                type="button"
                onClick={() => {
                  setSince(start);
                  setUntil("");
                }}
                className={cn(
                  "flex-1 rounded-[4px] px-2 py-0.5 font-mono font-medium transition-colors cursor-pointer",
                  active
                    ? "bg-card text-fg shadow-2xs"
                    : "text-muted hover:text-fg",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 text-muted">
            <span>From</span>
            <input
              type="date"
              value={since}
              onChange={(e) => setSince(e.target.value)}
              className="h-8 rounded-md border border-border bg-card-elevated px-2 font-mono text-xs text-fg focus-visible:border-accent focus-visible:outline-none"
            />
          </label>
          <label className="inline-flex items-center gap-1.5 text-muted">
            <span>To</span>
            <input
              type="date"
              min={since}
              value={until}
              onChange={(e) => setUntil(e.target.value)}
              className="h-8 rounded-md border border-border bg-card-elevated px-2 font-mono text-xs text-fg focus-visible:border-accent focus-visible:outline-none"
            />
          </label>
          <select
            aria-label="Minimum difficulty"
            value={min}
            onChange={(e) => setMin(e.target.value)}
            className="h-8 rounded-md border border-border bg-card-elevated px-2 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
          >
            <option value="">All difficulties</option>
            {Array.from({ length: 15 }, (_, i) => 800 + i * 200).map((n) => (
              <option key={n} value={n}>
                {n}+
              </option>
            ))}
          </select>
          {(since || until || min) && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setSince("");
                setUntil("");
                setMin("");
              }}
            >
              Clear
            </Button>
          )}
        </div>
        <p className="text-xs leading-relaxed text-muted">
          Dates are inclusive. First attempts and solves use the earliest public
          record. Ratings remain all-time.
        </p>
      </PopoverContent>
    </Popover>
  );
}
