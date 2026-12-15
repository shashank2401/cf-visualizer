import { ExternalLink } from "lucide-react";
import type { Problem } from "../../server/cf";
import { Badge } from "./ui/badge";
import { cn, difficultyHex } from "../lib/utils";

export function ProblemLink({
  p,
  className,
  showExternal = false,
}: {
  p: Problem;
  className?: string;
  showExternal?: boolean;
}) {
  const code = (p.contestId ?? p.problemsetName ?? "") + p.index;
  const label = code + " · " + p.name;
  if (!p.contestId) {
    return (
      <span className={cn("font-medium text-fg", className)}>{label}</span>
    );
  }
  return (
    <a
      className={cn(
        "inline-flex items-center gap-1 font-medium text-accent hover:underline",
        className,
      )}
      target="_blank"
      rel="noopener noreferrer"
      href={
        "https://codeforces.com/" +
        (p.contestId >= 100000 ? "gym/" : "contest/") +
        p.contestId +
        "/problem/" +
        encodeURIComponent(p.index)
      }
    >
      <span>{label}</span>
      {showExternal && <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />}
    </a>
  );
}

export function VerdictBadge({ verdict }: { verdict?: string }) {
  const v = verdict ?? "PENDING";
  const variant =
    v === "OK"
      ? "positive"
      : v === "WRONG_ANSWER" || v === "RUNTIME_ERROR"
        ? "negative"
        : v === "TIME_LIMIT_EXCEEDED" ||
            v === "MEMORY_LIMIT_EXCEEDED" ||
            v === "COMPILATION_ERROR"
          ? "warning"
          : "outline";
  return (
    <Badge
      variant={variant}
      title={v}
      aria-label={formatVerdict(v) + " (" + v + ")"}
    >
      {formatVerdict(v)}
    </Badge>
  );
}

export function RatingPill({ rating }: { rating?: number }) {
  if (rating == null) {
    return (
      <span className="font-mono text-xs text-muted" aria-label="Unrated">
        —
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-fg tabular-nums">
      <span
        className="h-2 w-2 rounded-xs shrink-0"
        style={{ backgroundColor: difficultyHex(String(rating)) }}
      />
      {rating}
    </span>
  );
}
const verdicts: Record<string, string> = {
  OK: "Accepted",
  WRONG_ANSWER: "Wrong Answer",
  TIME_LIMIT_EXCEEDED: "TLE",
  MEMORY_LIMIT_EXCEEDED: "MLE",
  RUNTIME_ERROR: "Runtime Error",
  COMPILATION_ERROR: "Compile Error",
};
const modes: Record<string, string> = {
  CONTESTANT: "Official",
  OUT_OF_COMPETITION: "Out of contest",
  VIRTUAL: "Virtual",
  PRACTICE: "Practice",
  MANAGER: "Manager",
};
function humanize(value: string) {
  return value[0] + value.slice(1).toLowerCase().replaceAll("_", " ");
}
export const formatModeLabel = (mode: string) => modes[mode] ?? humanize(mode);
export const formatVerdict = (value: string) =>
  verdicts[value] ?? humanize(value);
