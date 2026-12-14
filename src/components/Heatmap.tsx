import { useMemo, useState } from "react";
import { shift } from "../calendar";
import { cn } from "../lib/utils";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function levelFor(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count === 0) return 0;
  if (count < 3) return 1;
  if (count < 6) return 2;
  if (count < 10) return 3;
  return 4;
}

const LEVEL_BG: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-[var(--heat-0)]",
  1: "bg-[var(--heat-1)]",
  2: "bg-[var(--heat-2)]",
  3: "bg-[var(--heat-3)]",
  4: "bg-[var(--heat-4)]",
};

export function Heatmap({
  activity,
  solving,
  endDate,
  zone,
}: {
  activity: Record<string, number>;
  solving: Record<string, number>;
  endDate: string;
  zone: string;
}) {
  const [hovered, setHovered] = useState<string | null>(null);

  const { weeks, monthLabels } = useMemo(() => {
    // Build 52 full weeks (364 days) ending on endDate, aligned to Sunday..Saturday columns
    const endDow = new Date(endDate + "T00:00:00Z").getUTCDay();
    const totalDays = 52 * 7 + (endDow + 1);
    const start = shift(endDate, -(totalDays - 1));
    const cols: { date: string; inRange: boolean }[][] = [];
    let cursor = start;
    const minDay = shift(endDate, -363);
    while (cursor <= endDate) {
      const col: { date: string; inRange: boolean }[] = [];
      for (let d = 0; d < 7; d++) {
        col.push({
          date: cursor,
          inRange: cursor >= minDay && cursor <= endDate,
        });
        cursor = shift(cursor, 1);
      }
      cols.push(col);
    }

    const labels: { col: number; label: string }[] = [];
    let prevMonth = -1;
    cols.forEach((col, idx) => {
      const firstIn = col.find((c) => c.inRange);
      if (!firstIn) return;
      const m = Number(firstIn.date.slice(5, 7)) - 1;
      if (m !== prevMonth) {
        if (idx === 0 || idx - (labels.at(-1)?.col ?? -10) >= 3) {
          labels.push({ col: idx, label: MONTHS[m] });
        }
        prevMonth = m;
      }
    });

    return { weeks: cols, monthLabels: labels };
  }, [endDate]);

  const activeInfo = hovered
    ? `${hovered} · ${activity[hovered] ?? 0} submissions · ${solving[hovered] ?? 0} first solves`
    : `52 weeks ending ${endDate} · ${zone}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-mono text-[11px] text-muted">{activeInfo}</span>
        <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className={cn("h-2.5 w-2.5 rounded-[2px]", LEVEL_BG[lvl])}
            />
          ))}
          <span>More</span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="inline-flex flex-col gap-1.5 min-w-[920px]">
          <div className="relative ml-8 h-4 font-mono text-[10px] text-subtle">
            {monthLabels.map((m) => (
              <span
                key={`${m.col}-${m.label}`}
                style={{ left: `${m.col * 17}px` }}
                className="absolute top-0"
              >
                {m.label}
              </span>
            ))}
          </div>

          <div className="flex gap-2">
            <div className="flex w-6 flex-col justify-between py-0.5 font-mono text-[10px] text-subtle select-none">
              <span className="h-[13px]" />
              <span className="leading-[13px]">Mon</span>
              <span className="h-[13px]" />
              <span className="leading-[13px]">Wed</span>
              <span className="h-[13px]" />
              <span className="leading-[13px]">Fri</span>
              <span className="h-[13px]" />
            </div>

            <div
              className="flex gap-[4px]"
              onMouseLeave={() => setHovered(null)}
            >
              {weeks.map((col, ci) => (
                <div key={ci} className="flex flex-col gap-[4px]">
                  {col.map((cell) => {
                    if (!cell.inRange) {
                      return (
                        <span
                          key={cell.date}
                          className="h-[13px] w-[13px] rounded-[2.5px] opacity-0"
                        />
                      );
                    }
                    const n = activity[cell.date] ?? 0;
                    const lvl = levelFor(n);
                    const title = `${cell.date} · ${n} submissions · ${solving[cell.date] ?? 0} first solves`;
                    return (
                      <button
                        key={cell.date}
                        type="button"
                        title={title}
                        aria-label={title}
                        data-level={lvl}
                        onMouseEnter={() => setHovered(cell.date)}
                        onFocus={() => setHovered(cell.date)}
                        className={cn(
                          "h-[13px] w-[13px] rounded-[2.5px] transition-transform hover:scale-125 focus-visible:outline-1 focus-visible:outline-ring cursor-pointer",
                          LEVEL_BG[lvl],
                        )}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
