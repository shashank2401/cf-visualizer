import { useContext, useState } from "react";
import {
  Activity,
  ArrowRight,
  BookOpen,
  ChartNoAxesCombined,
  Crosshair,
  GitCompareArrows,
  Lock,
  Moon,
  Search,
  Sun,
  Terminal,
} from "lucide-react";
import { AccountMenu, Identity, useTrainingHandle } from "../Account";
import { BrandMark } from "../components/BrandMark";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { cn, isValidHandle, navigate, recordRecentHandle } from "../lib/utils";

const SAMPLES = [
  { handle: "tourist", rank: "Legendary GM", dot: "bg-red-500" },
  { handle: "shashank2401", rank: "Expert", dot: "bg-blue-500" },
  { handle: "Petr", rank: "Int. GM", dot: "bg-red-500" },
] as const;

type PreviewTab = "overview" | "skills" | "practice";

export function Landing({
  compareMode,
  dark,
  onToggleTheme,
}: {
  compareMode: boolean;
  dark: boolean;
  onToggleTheme: () => void;
}) {
  const session = useContext(Identity);
  const training = useTrainingHandle();
  const [mode, setMode] = useState<"single" | "compare">(
    compareMode ? "compare" : "single",
  );
  const [one, setOne] = useState("");
  const [two, setTwo] = useState("");
  const [error, setError] = useState("");
  const [previewTab, setPreviewTab] = useState<PreviewTab>("overview");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const h1 = one.trim();
    const h2 = two.trim();
    if (!isValidHandle(h1)) {
      setError("Enter a valid Codeforces handle");
      return;
    }
    if (mode === "compare" && !isValidHandle(h2)) {
      setError("Enter a valid second Codeforces handle");
      return;
    }
    setError("");
    recordRecentHandle(h1);
    if (mode === "compare") {
      recordRecentHandle(h2);
      navigate("/compare/" + h1 + "/" + h2);
    } else {
      navigate("/u/" + h1);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-bg text-fg">
      <header className="sticky top-0 z-30 border-b border-border bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setMode("single");
              navigate("/");
            }}
            className="flex items-center gap-2.5 text-sm font-semibold tracking-[-0.02em] text-fg"
          >
            <BrandMark className="h-6 w-6" />
            <span>CF Intelligence</span>
          </a>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={mode === "compare" ? "secondary" : "ghost"}
              onClick={() => {
                const next = mode === "compare" ? "single" : "compare";
                setMode(next);
                navigate(next === "compare" ? "/compare" : "/");
              }}
            >
              <GitCompareArrows className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Compare</span>
            </Button>
            <AccountMenu />
            <Button
              size="icon"
              variant="ghost"
              aria-label="Toggle theme"
              onClick={onToggleTheme}
            >
              {dark ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-12 sm:px-6 lg:py-20">
        <section className="grid items-center gap-12 lg:grid-cols-[1.08fr_1fr] lg:gap-14">
          <div className="space-y-6">
            <div className="space-y-3.5">
              <p className="font-mono text-xs font-medium tracking-wider text-accent uppercase">
                Codeforces Telemetry &amp; Practice Engine
              </p>
              <h1 className="text-4xl font-semibold tracking-[-0.035em] leading-[1.08] text-fg sm:text-5xl">
                {mode === "compare"
                  ? "Compare two profiles side by side."
                  : "Read your history. Train with precision."}
              </h1>
              <p className="max-w-lg text-[15px] leading-relaxed text-muted sm:text-base">
                {mode === "compare"
                  ? "Inspect rating trajectories, shared rated contests, solve distributions, and topic depth across two public handles."
                  : "Turn public Codeforces submissions into reproducible streaks, difficulty-adjusted skill diagnostics, contest timelines, and adaptive practice queues."}
              </p>
            </div>

            <div className="max-w-lg space-y-3">
              <div className="inline-flex rounded-md border border-border bg-surface p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setMode("single")}
                  className={cn(
                    "rounded-[5px] px-2.5 py-1 font-medium transition-colors cursor-pointer",
                    mode === "single"
                      ? "bg-card text-fg shadow-2xs"
                      : "text-muted hover:text-fg",
                  )}
                >
                  Single profile
                </button>
                <button
                  type="button"
                  onClick={() => setMode("compare")}
                  className={cn(
                    "rounded-[5px] px-2.5 py-1 font-medium transition-colors cursor-pointer",
                    mode === "compare"
                      ? "bg-card text-fg shadow-2xs"
                      : "text-muted hover:text-fg",
                  )}
                >
                  Compare two
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-2">
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-1.5 shadow-xs transition-colors focus-within:border-accent sm:flex-row sm:items-center">
                  <div className="flex flex-1 items-center gap-2 px-2">
                    <Search className="h-4 w-4 shrink-0 text-subtle" />
                    <input
                      name="one"
                      required
                      value={one}
                      onChange={(e) => {
                        setOne(e.target.value);
                        if (error) setError("");
                      }}
                      aria-label="Codeforces handle"
                      placeholder="Enter Codeforces handle"
                      className="h-9 w-full min-w-0 bg-transparent text-sm text-fg placeholder:text-subtle focus:outline-none"
                    />
                  </div>
                  {mode === "compare" && (
                    <div className="flex flex-1 items-center gap-2 border-t border-border px-2 pt-1.5 sm:border-l sm:border-t-0 sm:pt-0">
                      <span className="font-mono text-[11px] text-subtle">
                        vs
                      </span>
                      <input
                        name="two"
                        required
                        value={two}
                        onChange={(e) => {
                          setTwo(e.target.value);
                          if (error) setError("");
                        }}
                        aria-label="Second handle"
                        placeholder="Second handle"
                        className="h-9 w-full min-w-0 bg-transparent text-sm text-fg placeholder:text-subtle focus:outline-none"
                      />
                    </div>
                  )}
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    className="shrink-0"
                  >
                    {mode === "compare" ? "Compare" : "Analyze"}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {error && (
                  <p role="alert" className="text-xs text-negative">
                    {error}
                  </p>
                )}
              </form>

              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-muted">
                <span>Try a public handle:</span>
                {SAMPLES.map((s) => (
                  <a
                    key={s.handle}
                    href={"/u/" + s.handle}
                    onClick={(e) => {
                      e.preventDefault();
                      recordRecentHandle(s.handle);
                      navigate("/u/" + s.handle);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-0.5 font-mono text-[12px] text-fg transition-colors hover:border-border-strong hover:bg-surface"
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", s.dot)} />
                    {s.handle}
                  </a>
                ))}
              </div>
            </div>

            <a
              href="/training"
              className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium text-accent hover:bg-accent-soft"
            >
              <BookOpen className="h-4 w-4" /> My Training
              {training ? " · " + training : ""}
            </a>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-5 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-accent" />
                Works immediately as guest
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-muted" />
                {session?.user ? (
                  "Signed in · private account"
                ) : session?.enabled ? (
                  <>
                    Sign in with{" "}
                    {session.github && (
                      <a className="underline" href="/api/auth/github">
                        GitHub
                      </a>
                    )}
                    {session.github && session.google && " or "}
                    {session.google && (
                      <a className="underline" href="/api/auth/google">
                        Google
                      </a>
                    )}
                  </>
                ) : (
                  "Public Codeforces API · no scraping"
                )}
              </span>
            </div>
          </div>

          <WorkspacePreview tab={previewTab} onSelectTab={setPreviewTab} />
        </section>

        <section
          aria-label="Platform capabilities"
          className="mt-16 grid gap-px overflow-hidden rounded-lg border border-border bg-border md:grid-cols-3"
        >
          {[
            {
              icon: ChartNoAxesCombined,
              title: "Reproducible public analytics",
              body: "Deduplicates submissions by ID, separates activity, acceptance, and first-solve streaks, and applies your chosen IANA timezone consistently.",
            },
            {
              icon: Crosshair,
              title: "Difficulty-adjusted skill index",
              body: "Compares outcomes against an expected rating curve with statistical shrinkage so sparse topics stay marked as low evidence instead of noise.",
            },
            {
              icon: BookOpen,
              title: "Structured practice & revision",
              body: "Generates staged sessions around your rating target and time budget, hides tags until revealed, and schedules spaced repetition in 1–30 day intervals.",
            },
          ].map((item) => (
            <div key={item.title} className="bg-card p-6">
              <div className="mb-3.5 inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-accent">
                <item.icon className="h-4 w-4" />
              </div>
              <h2 className="text-sm font-semibold tracking-[-0.01em] text-fg">
                {item.title}
              </h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                {item.body}
              </p>
            </div>
          ))}
        </section>
      </main>

      <footer className="border-t border-border bg-surface/40">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-muted sm:px-6">
          <span>CF Intelligence · Public Codeforces data</span>
          <a className="underline" href="/privacy">
            Privacy
          </a>
          <span>
            Public API history can omit restricted or unavailable activity.
          </span>
        </div>
      </footer>
    </div>
  );
}

function WorkspacePreview({
  tab,
  onSelectTab,
}: {
  tab: PreviewTab;
  onSelectTab: (tab: PreviewTab) => void;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface/70 px-3.5 py-2">
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-border-strong bg-card" />
          <span className="h-2.5 w-2.5 rounded-full border border-border-strong bg-card" />
          <span className="h-2.5 w-2.5 rounded-full border border-border-strong bg-card" />
          <span className="ml-2 font-mono text-[11px] text-muted">
            /u/shashank2401/{tab}
          </span>
        </div>
        <span className="font-mono text-[10px] text-subtle">
          Interface preview
        </span>
      </div>

      <div className="flex items-center gap-1 border-b border-border px-3 py-1.5 text-xs">
        {(
          [
            ["overview", "Overview", Activity],
            ["skills", "Skill Index", Crosshair],
            ["practice", "Practice", BookOpen],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => onSelectTab(id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
              tab === id
                ? "bg-accent-soft text-accent"
                : "text-muted hover:bg-surface hover:text-fg",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      <div className="p-4">
        {tab === "overview" && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-px overflow-hidden rounded-md border border-border bg-border">
              {[
                { label: "Rating", value: "1651", sub: "Expert" },
                { label: "Unique solves", value: "1,012", sub: "995 rated" },
                { label: "First-try", value: "57%", sub: "Lifetime" },
              ].map((m) => (
                <div key={m.label} className="bg-card px-3 py-2.5">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                    {m.label}
                  </div>
                  <div className="mt-0.5 font-mono text-lg font-semibold text-fg tabular-nums">
                    {m.value}
                  </div>
                  <div className="text-[11px] text-muted">{m.sub}</div>
                </div>
              ))}
            </div>

            <div className="rounded-md border border-border bg-surface/40 p-3">
              <div className="mb-2 flex items-center justify-between text-[11px]">
                <span className="font-medium text-fg">Rating trajectory</span>
                <span className="font-mono text-positive">+60 latest</span>
              </div>
              <svg
                viewBox="0 0 360 92"
                className="h-24 w-full"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="previewArea" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor="var(--chart-series-1)"
                      stopOpacity="0.22"
                    />
                    <stop
                      offset="100%"
                      stopColor="var(--chart-series-1)"
                      stopOpacity="0"
                    />
                  </linearGradient>
                </defs>
                <line
                  x1="0"
                  y1="24"
                  x2="360"
                  y2="24"
                  stroke="var(--chart-grid)"
                  strokeDasharray="3 3"
                />
                <line
                  x1="0"
                  y1="56"
                  x2="360"
                  y2="56"
                  stroke="var(--chart-grid)"
                  strokeDasharray="3 3"
                />
                <path
                  d="M0 82 L24 66 L52 60 L82 64 L112 50 L144 45 L176 48 L206 34 L238 40 L268 28 L302 32 L332 18 L360 12 L360 92 L0 92 Z"
                  fill="url(#previewArea)"
                />
                <path
                  d="M0 82 L24 66 L52 60 L82 64 L112 50 L144 45 L176 48 L206 34 L238 40 L268 28 L302 32 L332 18 L360 12"
                  fill="none"
                  stroke="var(--chart-series-1)"
                  strokeWidth="2"
                />
                <circle cx="360" cy="12" r="3" fill="var(--chart-series-1)" />
              </svg>
            </div>

            <div className="flex items-center justify-between rounded-md border border-border bg-card px-3 py-2 text-xs">
              <span className="text-muted">
                Timezone-aware streaks · UTC / UTC+3 / IST
              </span>
              <Badge variant="accent">Live sync</Badge>
            </div>
          </div>
        )}

        {tab === "skills" && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>Difficulty-adjusted residual vs expected curve</span>
              <span className="font-mono">Base 1651</span>
            </div>
            {[
              {
                tag: "trees",
                status: "Below reference",
                pts: "-5",
                ratio: "18 / 29",
                pct: 62,
                tone: "warning" as const,
              },
              {
                tag: "dp",
                status: "Near reference",
                pts: "+1",
                ratio: "158 / 172",
                pct: 91,
                tone: "default" as const,
              },
              {
                tag: "binary search",
                status: "Above reference",
                pts: "+4",
                ratio: "122 / 128",
                pct: 95,
                tone: "positive" as const,
              },
              {
                tag: "flows",
                status: "Low evidence",
                pts: "—",
                ratio: "2 / 2",
                pct: 100,
                tone: "outline" as const,
              },
            ].map((row) => (
              <div
                key={row.tag}
                className="flex items-center justify-between gap-3 rounded-md border border-border bg-surface/35 px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium text-fg">
                      {row.tag}
                    </span>
                    <Badge variant={row.tone}>{row.status}</Badge>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-border">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${row.pct}%` }}
                    />
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-xs font-semibold text-fg">
                    {row.pts} pts
                  </div>
                  <div className="text-[11px] text-muted">{row.ratio}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === "practice" && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>Staged Balanced session · 90 min budget</span>
              <Badge variant="outline">Tags hidden</Badge>
            </div>
            {[
              {
                role: "Warm-up",
                rating: 1500,
                title: "1945E · Binary Search",
                note: "Target 1500 · New to this profile",
              },
              {
                role: "Consolidate",
                rating: 1600,
                title: "1980D · GCD-sequence",
                note: "Target 1600 · New to this profile",
              },
              {
                role: "Stretch",
                rating: 1700,
                title: "1955F · Unfair Game",
                note: "Target 1700 · New to this profile",
              },
              {
                role: "Challenge",
                rating: 1800,
                title: "1932F · Feed Cats",
                note: "Target 1800 · 1 previous submission",
              },
            ].map((slot) => (
              <div
                key={slot.title}
                className="flex items-center justify-between gap-3 rounded-md border border-border bg-surface/35 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-accent">
                      {slot.role}
                    </span>
                    <span className="font-mono text-[11px] text-muted">
                      {slot.rating}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-medium text-fg">
                    {slot.title}
                  </div>
                  <div className="text-[11px] text-muted">{slot.note}</div>
                </div>
                <span className="shrink-0 rounded border border-border bg-card px-2 py-1 font-mono text-[10px] text-muted">
                  + Save
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
