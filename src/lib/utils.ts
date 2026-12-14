import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type RankStyle = {
  label: string;
  color: string;
  dot: string;
  badge: string;
};

export function rankInfo(rating?: number, rank?: string): RankStyle {
  if (rating == null) {
    return {
      label: rank ?? "Unrated",
      color: "text-muted",
      dot: "bg-subtle",
      badge: "border-border bg-surface text-muted",
    };
  }
  if (rating < 1200)
    return {
      label: rank ?? "Newbie",
      color: "text-slate-600 dark:text-slate-400",
      dot: "bg-slate-500",
      badge:
        "border-slate-300/80 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300",
    };
  if (rating < 1400)
    return {
      label: rank ?? "Pupil",
      color: "text-emerald-700 dark:text-emerald-400",
      dot: "bg-emerald-500",
      badge:
        "border-emerald-300/80 bg-emerald-50 text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300",
    };
  if (rating < 1600)
    return {
      label: rank ?? "Specialist",
      color: "text-cyan-700 dark:text-cyan-400",
      dot: "bg-cyan-500",
      badge:
        "border-cyan-300/80 bg-cyan-50 text-cyan-800 dark:border-cyan-800/80 dark:bg-cyan-950/60 dark:text-cyan-300",
    };
  if (rating < 1900)
    return {
      label: rank ?? "Expert",
      color: "text-blue-700 dark:text-blue-400",
      dot: "bg-blue-500",
      badge:
        "border-blue-300/80 bg-blue-50 text-blue-800 dark:border-blue-800/80 dark:bg-blue-950/60 dark:text-blue-300",
    };
  if (rating < 2100)
    return {
      label: rank ?? "Candidate Master",
      color: "text-fuchsia-700 dark:text-fuchsia-400",
      dot: "bg-fuchsia-500",
      badge:
        "border-fuchsia-300/80 bg-fuchsia-50 text-fuchsia-800 dark:border-fuchsia-800/80 dark:bg-fuchsia-950/60 dark:text-fuchsia-300",
    };
  if (rating < 2400)
    return {
      label: rank ?? "Master",
      color: "text-amber-700 dark:text-amber-400",
      dot: "bg-amber-500",
      badge:
        "border-amber-300/80 bg-amber-50 text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300",
    };
  return {
    label: rank ?? "Grandmaster",
    color: "text-red-700 dark:text-red-400",
    dot: "bg-red-500",
    badge:
      "border-red-300/80 bg-red-50 text-red-800 dark:border-red-800/80 dark:bg-red-950/60 dark:text-red-300",
  };
}

export function difficultyHex(rating: string): string {
  const n = Number(rating);
  if (!Number.isFinite(n)) return "#71717a";
  if (n < 1200) return "#64748b";
  if (n < 1400) return "#10b981";
  if (n < 1600) return "#06b6d4";
  if (n < 1900) return "#3b82f6";
  if (n < 2100) return "#c026d3";
  if (n < 2400) return "#f59e0b";
  return "#ef4444";
}

export function navigate(to: string) {
  if (location.pathname + location.search === to) return;
  history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function formatSyncAge(iso: string | null): string {
  if (!iso) return "Not synced";
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function isValidHandle(value: string): boolean {
  return /^[\w.-]{1,24}$/.test(value) && /[a-z0-9]/i.test(value);
}

const RECENT_KEY = "cf-recent-handles";
export function getRecentHandles(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((v): v is string => typeof v === "string" && isValidHandle(v)).slice(0, 6);
  } catch {
    return [];
  }
}

export function recordRecentHandle(h: string) {
  if (!isValidHandle(h)) return;
  try {
    const next = [h, ...getRecentHandles().filter((x) => x.toLowerCase() !== h.toLowerCase())].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors in private browsing
  }
}
