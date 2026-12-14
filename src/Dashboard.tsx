import {
  lazy,
  Suspense,
  useContext,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Activity,
  BookOpen,
  ChartPie,
  ExternalLink,
  GitCompareArrows,
  Layers,
  Menu,
  Moon,
  RefreshCw,
  Sun,
  Target,
  Trophy,
  X,
} from "lucide-react";
import type { peers } from "../server/peers";
import type { Overview, Status } from "../server/api";
import type { Problem, Rating, Sub } from "../server/cf";
import type { forensic } from "../server/analytics";
import { AccountMenu, Clock, Zone } from "./Account";
import { calendar, shift } from "./calendar";
import { num, useData, useProfile } from "./data";
import {
  cn,
  formatSyncAge,
  isValidHandle,
  navigate,
  rankInfo,
  recordRecentHandle,
} from "./lib/utils";
import { BrandMark } from "./components/BrandMark";
import { HandleSwitcher } from "./components/HandleSwitcher";
import { Button } from "./components/ui/button";
import { Dialog, DialogHeader, DialogTitle, SheetContent } from "./components/ui/dialog";
import { Skeleton } from "./components/ui/skeleton";
import { ErrorState } from "./components/ui/state";
import { useToast } from "./components/ui/toast";
import { OverviewView } from "./views/Overview";

const Charts = lazy(() => import("./Charts"));
const Training = lazy(() => import("./Training"));

const tabs = [
  ["overview", Activity],
  ["skills", ChartPie],
  ["contests", Trophy],
  ["practice", Target],
  ["revision", BookOpen],
  ["submissions", Layers],
  ["compare", GitCompareArrows],
] as const;

type TabName = (typeof tabs)[number][0];

function subscribe(update: () => void) {
  window.addEventListener("popstate", update);
  return () => window.removeEventListener("popstate", update);
}

export default function Dashboard({
  h,
  status,
  profileError,
  onRefresh,
  dark,
  onToggleTheme,
}: {
  h: string;
  status?: Status;
  profileError?: Error | null;
  onRefresh: () => Promise<void>;
  dark: boolean;
  onToggleTheme: () => void;
}) {
  const pathname = useSyncExternalStore(subscribe, () => location.pathname);
  const parts = pathname.split("/");
  const duel = parts[1] === "compare";
  const tab: TabName = duel
    ? "compare"
    : (tabs.find(([name]) => name === parts[3])?.[0] ?? "overview");
  const other = duel ? parts[3] : parts[4];

  const clockZone = useContext(Clock);
  const toast = useToast();
  const [zone, setZone] = useState(clockZone);
  const [until, setUntil] = useState("");
  const [since, setSince] = useState("");
  const [min, setMin] = useState("");
  const [brokenAvatar, setBrokenAvatar] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const filter = ["overview", "skills", "submissions"].includes(tab);
  const params = new URLSearchParams({ since, min, zone, until });
  if (!until) params.delete("until");
  if (!since) params.delete("since");
  if (!min) params.delete("min");

  const version = status
    ? [status.state, status.progress, status.updated].join("/")
    : "";
  const info = status?.info ?? null;
  const busy = status ? ["queued", "syncing"].includes(status.state) : true;
  const rankStyle = rankInfo(info?.rating, info?.rank);

  const { data, error } = useData<Overview>(
    h + "/overview?" + (filter ? params : new URLSearchParams({ zone })),
    version,
    !!info,
  );

  const todayInZone = calendar(zone)(Date.now() / 1000);
  const preset30 = shift(todayInZone, -29);
  const preset90 = shift(todayInZone, -89);
  const preset365 = shift(todayInZone, -364);

  function goTab(name: TabName) {
    setMobileNavOpen(false);
    navigate("/u/" + h + "/" + name);
  }

  async function triggerRefresh() {
    setRefreshing(true);
    try {
      await onRefresh();
      toast(`Sync requested for ${h}`, "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setRefreshing(false);
    }
  }

  const profileBlock = (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="flex items-center gap-2.5">
        {info?.avatar && !brokenAvatar ? (
          <img
            alt=""
            src={info.avatar}
            onError={() => setBrokenAvatar(true)}
            className="h-9 w-9 shrink-0 rounded-md border border-border object-cover"
          />
        ) : (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-surface font-mono text-xs font-semibold text-accent">
            {h.slice(0, 2).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <a
            href={"https://codeforces.com/profile/" + h}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex max-w-full items-center gap-1 truncate text-sm font-semibold text-fg hover:text-accent"
          >
            <span className="truncate">{info?.handle ?? h}</span>
            <ExternalLink className="h-3 w-3 shrink-0 text-subtle" />
          </a>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            {info && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium capitalize leading-none",
                  rankStyle.badge,
                )}
              >
                <span className={cn("h-1.5 w-1.5 rounded-full", rankStyle.dot)} />
                {rankStyle.label}
              </span>
            )}
            {info?.rating != null && (
              <span className="font-mono text-[11px] font-medium text-fg-secondary tabular-nums">
                {info.rating}
              </span>
            )}
          </div>
        </div>
      </div>
      {info && (info.organization || info.city || info.country) && (
        <p className="mt-2 truncate border-t border-border/70 pt-2 text-[11px] text-muted">
          {[info.organization, info.city, info.country]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
    </div>
  );

  const navItems = (
    <div className="space-y-0.5">
      {tabs.map(([name, Icon]) => {
        const active = tab === name;
        return (
          <a
            key={name}
            href={"/u/" + h + "/" + name}
            aria-current={active ? "page" : undefined}
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              goTab(name);
            }}
            className={cn(
              "group flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium capitalize transition-colors",
              active
                ? "bg-accent-soft text-accent"
                : "text-muted hover:bg-card hover:text-fg",
            )}
          >
            <Icon
              className={cn(
                "h-4 w-4 shrink-0",
                active ? "text-accent" : "text-subtle group-hover:text-fg",
              )}
            />
            <span>{name}</span>
          </a>
        );
      })}
    </div>
  );

  return (
    <Clock.Provider value={zone}>
      <div className="flex min-h-screen bg-bg text-fg">
        {/* Desktop Persistent Sidebar */}
        <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-surface/60 lg:flex">
          <div className="flex h-13 items-center justify-between border-b border-border px-4">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigate("/");
              }}
              className="flex items-center gap-2 text-sm font-semibold tracking-[-0.02em] text-fg"
            >
              <BrandMark className="h-5 w-5" />
              <span>CF Intelligence</span>
            </a>
          </div>

          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-3">
            {profileBlock}
            <nav aria-label="Workspace navigation">{navItems}</nav>
          </div>

          <div className="border-t border-border px-4 py-3 text-[11px] text-muted">
            <div className="font-mono text-[10px] uppercase tracking-wider text-subtle">
              Public Codeforces API
            </div>
            <p className="mt-1 leading-snug text-muted">
              Public history can omit restricted activity.
            </p>
          </div>
        </aside>

        {/* Mobile Drawer (only mounted when open to avoid duplicate nav landmarks) */}
        <Dialog open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <SheetContent aria-label="Mobile navigation">
            <DialogHeader className="sr-only">
              <DialogTitle>Navigation</DialogTitle>
            </DialogHeader>
            <div className="flex h-13 items-center justify-between border-b border-border px-4">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  setMobileNavOpen(false);
                  navigate("/");
                }}
                className="flex items-center gap-2 text-sm font-semibold text-fg"
              >
                <BrandMark className="h-5 w-5" />
                <span>CF Intelligence</span>
              </a>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileNavOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-card hover:text-fg cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-3">
              {profileBlock}
              {navItems}
            </div>
          </SheetContent>
        </Dialog>

        {/* Main Workspace Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Compact Sticky Top Bar */}
          <header className="sticky top-0 z-30 border-b border-border bg-bg/90 backdrop-blur-md">
            <div className="flex h-13 items-center justify-between gap-2 px-3 sm:px-6">
              <div className="flex min-w-0 items-center gap-2">
                <Button
                  size="icon"
                  variant="ghost"
                  className="lg:hidden shrink-0"
                  aria-label="Open navigation"
                  onClick={() => setMobileNavOpen(true)}
                >
                  <Menu className="h-4 w-4" />
                </Button>
                <a
                  href="/"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate("/");
                  }}
                  className="flex items-center gap-1.5 text-sm font-semibold text-fg lg:hidden shrink-0"
                >
                  <BrandMark className="h-5 w-5" />
                </a>
                <h1 className="truncate text-sm font-semibold capitalize tracking-[-0.01em] text-fg">
                  {tab}
                </h1>
                <span className="hidden text-border-strong sm:inline">/</span>
                <span className="hidden truncate font-mono text-xs text-muted sm:inline">
                  {info?.handle ?? h}
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2">
                <div className="hidden md:block">
                  <HandleSwitcher currentHandle={h} />
                </div>

                {/* Single primary sync status pill */}
                {status && (
                  <div
                    role="status"
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-muted"
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 shrink-0 rounded-full",
                        busy
                          ? "bg-warning animate-pulse"
                          : status.state === "failed"
                            ? "bg-negative"
                            : status.stale
                              ? "bg-warning"
                              : "bg-positive",
                      )}
                    />
                    <span className="font-mono whitespace-nowrap">
                      {busy
                        ? `${status.progress && !status.updated ? "Partial · " : ""}${status.state} · ${num(status.progress)}`
                        : status.state === "failed"
                          ? info
                            ? (status.error ?? "Sync failed")
                            : "Sync failed"
                          : `${status.stale ? "Stale" : "Synced"} · ${formatSyncAge(status.updated)}`}
                    </span>
                  </div>
                )}

                {status && !busy && (
                  <Button
                    size="sm"
                    variant="default"
                    disabled={status.cooldown > 0 || refreshing}
                    onClick={() => void triggerRefresh()}
                    title="Refresh public Codeforces data"
                  >
                    <RefreshCw
                      className={cn(
                        "h-3.5 w-3.5 text-muted",
                        refreshing && "animate-spin",
                      )}
                    />
                    <span className="hidden sm:inline">
                      {status.cooldown ? `Wait ${status.cooldown}s` : "Refresh"}
                    </span>
                  </Button>
                )}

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

            {/* Mobile compact profile + horizontal section switcher */}
            <div className="flex min-w-0 items-center gap-2 border-t border-border/70 px-3 py-1.5 lg:hidden">
              <div className="min-w-0 flex-1 overflow-x-auto">
                <div
                  role="tablist"
                  aria-label="Sections"
                  className="flex items-center gap-1"
                >
                  {tabs.map(([name, Icon]) => {
                    const active = tab === name;
                    return (
                      <button
                        key={name}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => goTab(name)}
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors cursor-pointer",
                          active
                            ? "bg-accent-soft text-accent"
                            : "text-muted hover:bg-surface hover:text-fg",
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </header>

          {/* Main Content Container */}
          <main className="mx-auto w-full max-w-[1280px] flex-1 space-y-4 px-3 py-5 sm:px-6">
            <div className="md:hidden">
              <HandleSwitcher currentHandle={h} enableShortcut={false} />
            </div>

            {profileError && (
              <ErrorState
                message={profileError.message}
                onRetry={() => location.reload()}
              />
            )}

            {status && info && status.state !== "complete" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs text-fg">
                <span>
                  {status.updated
                    ? "Showing the last successful snapshot."
                    : "Partial history. Counts may change."}{" "}
                  Training unlocks after a successful sync.
                </span>
                {status.state === "failed" && !busy && (
                  <Button
                    size="xs"
                    disabled={status.cooldown > 0}
                    onClick={() => void triggerRefresh()}
                  >
                    Retry sync
                  </Button>
                )}
              </div>
            )}

            {/* Unified Filter Toolbar */}
            {info && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border bg-card px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Zone
                      value={zone}
                      set={(z) => {
                        setZone(z);
                        localStorage.setItem("cf-zone", z);
                      }}
                    />

                    {filter && (
                      <>
                        <div className="hidden h-5 w-px bg-border sm:block" />
                        <div
                          className="inline-flex rounded-md border border-border bg-surface p-0.5 text-[11px]"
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
                            const active =
                              since === start && until === "";
                            return (
                              <button
                                key={label}
                                type="button"
                                onClick={() => {
                                  setSince(start);
                                  setUntil("");
                                }}
                                className={cn(
                                  "rounded-[4px] px-2 py-0.5 font-mono font-medium transition-colors cursor-pointer",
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
                      </>
                    )}
                  </div>

                  {filter && (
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
                        {Array.from(
                          { length: 15 },
                          (_, i) => 800 + i * 200,
                        ).map((n) => (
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
                  )}
                </div>

                {filter && (min || since || until) && (
                  <p className="text-xs text-muted">
                    Inclusive dates in <span className="font-mono text-fg">{zone}</span>. First
                    attempts and new solves use the earliest public record
                    across all dates. Ratings remain all-time.
                  </p>
                )}
              </div>
            )}

            {/* Main View Area */}
            {!status ? (
              <DashboardSkeleton />
            ) : !info ? (
              busy ? (
                <DashboardSkeleton />
              ) : (
                <ErrorState
                  message={status.error ?? `Unable to load profile ${h}.`}
                  onRetry={() => void triggerRefresh()}
                />
              )
            ) : (
              <Suspense fallback={<DashboardSkeleton />}>
                {!data ? (
                  <Wait error={error} />
                ) : tab === "overview" ? (
                  <OverviewView d={data} until={until} h={h} />
                ) : (
                  <div className="legacy-view">
                    {tab === "skills" ? (
                      <Skills a={data.stats} h={h} />
                    ) : tab === "contests" ? (
                      <Contests d={data} h={h} version={version} />
                    ) : tab === "submissions" ? (
                      <History
                        stats={data.stats}
                        key={String(params)}
                        prefix={h + "/submissions?" + params}
                        version={version}
                      />
                    ) : tab === "compare" ? (
                      <Compare h={h} other={other ?? ""} d={data} />
                    ) : (
                      <Training
                        h={h}
                        revision={tab === "revision"}
                        version={version}
                        ready={status.state === "complete"}
                      />
                    )}
                  </div>
                )}
              </Suspense>
            )}
          </main>

          <footer className="border-t border-border px-4 py-3 text-xs text-muted sm:px-6">
            <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2">
              <span>CF Intelligence · Public Codeforces API</span>
              <span>
                Codeforces may show additional activity. Restricted submissions
                can change counts and streaks.
              </span>
            </div>
          </footer>
        </div>
      </div>
    </Clock.Provider>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
      <Skeleton className="h-16 w-full" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    </div>
  );
}

export function Wait({ error }: { error: Error | null }) {
  return error ? (
    <ErrorState message={error.message} onRetry={() => location.reload()} />
  ) : (
    <DashboardSkeleton />
  );
}

export function Link({ p }: { p: Problem }) {
  const label =
    (p.contestId ?? p.problemsetName ?? "") + p.index + " · " + p.name;
  return p.contestId ? (
    <a
      className="accent"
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
      {label}
    </a>
  ) : (
    <span>{label}</span>
  );
}

/* --- Un-redesigned tabs preserved in scoped .legacy-view until Phase 4-5 --- */

function Skills({ a, h }: { a: Overview["stats"]; h: string }) {
  const [search, filter] = useState(""),
    [order, sort] = useState("Index");
  const list = a.skills.filter((s) => s.tag.includes(search.toLowerCase()));
  if (order === "Exposure") list.sort((x, y) => y.n - x.n);
  if (order === "Unresolved") list.sort((x, y) => y.n - y.wins - x.n + x.wins);
  return (
    <article>
      <h3>Difficulty-adjusted evidence</h3>
      <p>
        Baseline {a.base} · The index compares outcomes to an expected result at
        each difficulty. Low evidence means fewer than three weighted
        observations. Choose a topic to inspect it.
      </p>
      <details>
        <summary>Read the model</summary>
        <p>
          A first-try solve earns 1, a later solve 0.8. We subtract a difficulty
          reference, split each observation across tags, discount older attempts
          and add eight neutral observations. Results reflect selected attempts
          and unknown editorial use. Scores are index points, not probabilities.
        </p>
      </details>
      <div className="filters">
        <input
          aria-label="Find topic"
          placeholder="Filter topics"
          value={search}
          onChange={(e) => filter(e.target.value)}
        />
        <select
          aria-label="Sort topics"
          value={order}
          onChange={(e) => sort(e.target.value)}
        >
          <option>Index</option>
          <option>Exposure</option>
          <option>Unresolved</option>
        </select>
      </div>
      {!list.length && <p>No matching rated evidence.</p>}
      {list.map((t) => {
        const level =
          t.score == null
            ? "Low evidence"
            : t.score <= -3
              ? "Below reference"
              : t.score >= 3
                ? "Above reference"
                : "Near reference";
        const old = t.n - t.recent;
        return (
          <details className="topic" key={t.tag}>
            <summary>
              <b>{t.tag}</b>
              <span className={level === "Below reference" ? "loss" : "accent"}>
                {level}
              </span>
              <span>{t.score ?? "—"} pts</span>
              <span>
                {t.wins} / {t.n} solved
              </span>
              <meter aria-label={t.tag + " solved"} max={t.n} value={t.wins} />
            </summary>
            <p>
              Weighted observations {t.weight.toFixed(1)} · First try {t.first}{" "}
              · Mean difficulty attempted {Math.round(t.sum / t.n)} / solved{" "}
              {t.wins ? Math.round(t.winSum / t.wins) : "—"}
            </p>
            <p>
              Official {t.officialWins}/{t.official} · Practice {t.practiceWins}
              /{t.practice} · First seen last 90 days {t.recentWins}/{t.recent}{" "}
              · Earlier {t.wins - t.recentWins}/{old}
            </p>
            <div className="filters">
              {Object.entries(t.bands).map(([k, v]) => (
                <span className="chip" key={k}>
                  {k}–{+k + 399} · {v.wins}/{v.n} solved
                </span>
              ))}
            </div>
            <a
              className="accent"
              href={"/u/" + h + "/practice?topic=" + encodeURIComponent(t.tag)}
            >
              {t.score == null ? "Explore" : "Practice"} {t.tag} →
            </a>
          </details>
        );
      })}
    </article>
  );
}

function Rows({ rows }: { rows: Sub[] }) {
  const zone = useContext(Clock);
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {[
              "Submitted · " + zone,
              "Problem",
              "Difficulty",
              "Verdict",
              "Language",
              "Mode",
            ].map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td>
                {new Date(s.creationTimeSeconds * 1000).toLocaleString(
                  "sv-SE",
                  { timeZone: zone },
                )}
              </td>
              <td>
                <Link p={s.problem} />
              </td>
              <td>{s.problem.rating ?? "—"}</td>
              <td className={s.verdict === "OK" ? "accent" : ""}>
                {s.verdict ?? "Pending"}
              </td>
              <td>{s.programmingLanguage}</td>
              <td>{s.author.participantType}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function History({
  prefix,
  version,
  stats,
}: {
  prefix: string;
  version: string;
  stats: Overview["stats"];
}) {
  const [extra, change] = useState<Record<string, string>>({});
  const [q, search] = useState(""),
    [page, set] = useState(1);
  const { data, error } = useData<{ rows: Sub[]; more: boolean }>(
    prefix +
      "&" +
      new URLSearchParams(extra) +
      "&page=" +
      page +
      "&q=" +
      encodeURIComponent(q),
    version,
  );
  return (
    <article>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          search(String(new FormData(e.currentTarget).get("q")));
          set(1);
        }}
      >
        <input
          name="q"
          aria-label="Search submissions"
          placeholder="Problem, tag, language or verdict"
          maxLength={80}
        />
        {Object.entries({
          verdict: stats.verdicts,
          language: stats.languages,
          mode: stats.modes,
        }).map(([k, v]) => (
          <select
            key={k}
            aria-label={k}
            value={extra[k] ?? ""}
            onChange={(e) => {
              change({ ...extra, [k]: e.target.value });
              set(1);
            }}
          >
            <option value="">All · {k}</option>
            {Object.keys(v)
              .sort()
              .map((x) => (
                <option key={x}>{x}</option>
              ))}
          </select>
        ))}
        <button>Search</button>
      </form>
      {!data ? (
        <Wait error={error} />
      ) : data.rows.length ? (
        <Rows rows={data.rows} />
      ) : (
        <p>No matching submissions.</p>
      )}
      <button disabled={page === 1} onClick={() => set(page - 1)}>
        Previous
      </button>{" "}
      {page}{" "}
      <button disabled={!data?.more} onClick={() => set(page + 1)}>
        Next
      </button>
    </article>
  );
}

function Contests({
  d,
  h,
  version,
}: {
  d: Overview;
  h: string;
  version: string;
}) {
  const zone = useContext(Clock);
  const date = calendar(zone);
  const [term, find] = useState(""),
    [mode, filter] = useState("");
  const [focus, highlight] = useState<number>();
  const ratings = new Map(d.ratings.map((r) => [r.contestId, r]));
  const ids = [...new Set([...ratings.keys()].reverse().concat(d.events))];
  const matching = ids.filter(
    (i) =>
      (!mode || d.contestStats?.[i]?.modes.includes(mode)) &&
      (i + " " + (ratings.get(i)?.contestName ?? ""))
        .toLowerCase()
        .includes(term.toLowerCase()),
  );
  const [chosen, select] = useState<number>();
  const id = matching.find((i) => i === chosen) ?? matching[0];
  const { data, error } = useData<ReturnType<typeof forensic>>(
    h + "/contest/" + id,
    version,
    !!id,
  );
  if (!ids.length) return <article>No contest history available.</article>;
  const r = ratings.get(id);
  return (
    <article>
      <div className="filters">
        <input
          placeholder="Find contest by name or ID"
          aria-label="Find contest"
          value={term}
          onChange={(e) => find(e.target.value)}
        />
        <select
          aria-label="Participation"
          value={mode}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">All modes</option>
          <option>CONTESTANT</option>
          <option>VIRTUAL</option>
        </select>
        <select
          aria-label="Contest"
          value={id ?? ""}
          onChange={(e) => select(+e.target.value)}
        >
          {matching.map((i) => (
            <option key={i} value={i}>
              {ratings.get(i)?.contestName ?? "Contest " + i} ·{" "}
              {d.contestStats?.[i]?.solved ?? 0} solved{" "}
              {ratings.has(i) ? " · #" + ratings.get(i)?.rank : ""}
            </option>
          ))}
        </select>
      </div>
      {!matching.length ? (
        <p>No matching contests.</p>
      ) : (
        <details>
          <summary>
            Compare recent participation · {matching.length} contests
          </summary>
          <div className="scroll limited">
            <table>
              <thead>
                <tr>
                  {[
                    "Contest",
                    "Participation",
                    "First AC",
                    "Accepted / sent",
                    "Solved",
                    "Rating Δ",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matching.map((i) => {
                  const s = d.contestStats?.[i],
                    c = ratings.get(i);
                  return (
                    <tr key={i}>
                      <td>
                        <button onClick={() => select(i)}>
                          {c?.contestName ?? i}
                        </button>
                      </td>
                      <td>{s?.modes.join(" · ") || "Unknown"}</td>
                      <td>
                        {s?.first != null
                          ? Math.floor(s.first / 60) + " min"
                          : "—"}
                      </td>
                      <td>{s ? s.ok + " / " + s.total : "—"}</td>
                      <td>{s?.solved ?? "—"}</td>
                      <td>{c ? c.newRating - c.oldRating : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {r && (
        <p>
          Rating update {date(r.ratingUpdateTimeSeconds)} · {r.oldRating} →{" "}
          {r.newRating} ({r.newRating - r.oldRating}) · Rank #{r.rank}
        </p>
      )}
      {!id ? null : !data ? (
        <Wait error={error} />
      ) : !data.length ? (
        "No contest submissions found."
      ) : (
        data.map((g, idx) => (
          <section key={idx}>
            <div className="coverage">
              Observed problems only. Missing problems have unknown
              participation. Virtual runs use inferred starts where possible.
            </div>
            <h3>
              {g.mode} · {g.timeline.length} submissions
            </h3>
            <p>
              {Object.entries(g.verdicts)
                .map(([v, n]) => v + " × " + n)
                .join(" · ")}
            </p>
            <p>
              {g.start
                ? "Start inferred from relative times · " +
                  new Date(g.start * 1000).toLocaleString("sv-SE", {
                    timeZone: zone,
                  })
                : "Start unknown"}{" "}
              ·{" "}
              {g.accepted.length
                ? "First AC +" + Math.floor(g.accepted[0] / 60) + " min"
                : "No timed acceptance"}
            </p>
            <div className="timeline">
              {g.timeline.map((x) => (
                <button
                  key={x.id}
                  onClick={() => highlight(x.id)}
                  aria-pressed={focus === x.id}
                  className={x.verdict === "OK" ? "hit" : ""}
                >
                  {x.problem.index} ·{" "}
                  {x.relativeTimeSeconds != null &&
                  x.relativeTimeSeconds < 2147483647
                    ? "+" + Math.floor(x.relativeTimeSeconds / 60) + "m"
                    : "—"}{" "}
                  · {x.verdict ?? "Pending"}
                </button>
              ))}
            </div>
            {g.timeline
              .filter((s) => s.id === focus)
              .map((x) => (
                <p key={x.id}>
                  <Link p={x.problem} /> · {x.programmingLanguage} · {x.verdict}
                </p>
              ))}
            {g.verdicts.OK === g.timeline.length && (
              <p>Every observed submission in this run was accepted.</p>
            )}
            {g.accepted.length > 1 && (
              <p>
                Intervals between consecutive first acceptances ·{" "}
                {g.accepted
                  .slice(1)
                  .map((t, i) => Math.round((t - g.accepted[i]) / 60) + " min")
                  .join(" / ")}
                . These measure submission gaps, not thinking time.
              </p>
            )}
            {g.problems.map((x) => (
              <p key={x.p.index}>
                <Link p={x.p} /> · {x.p.rating ?? "Unrated"} · {x.failed} failed
                ·{" "}
                {x.seconds != null
                  ? "First AC at +" + Math.floor(x.seconds / 60) + " min"
                  : x.solved
                    ? "Accepted · time unknown"
                    : x.upsolved
                      ? "Later solved in practice"
                      : "No contest AC"}
              </p>
            ))}
            <details>
              <summary>Reveal problem tags</summary>
              {g.problems.map((x) => (
                <p key={x.p.index}>
                  {x.p.index} · {x.p.tags.join(", ")}
                </p>
              ))}
            </details>
            <Rows rows={g.timeline} />
            {g.practice.length > 0 && (
              <details>
                <summary>Practice submissions ({g.practice.length})</summary>
                <Rows rows={g.practice} />
              </details>
            )}
            {g.problems.some((p) => !p.solved && !p.upsolved) && (
              <a className="accent" href={"/u/" + h + "/practice?mode=Upsolve"}>
                Build an upsolve session →
              </a>
            )}
          </section>
        ))
      )}
    </article>
  );
}

function Compare({ h, other, d }: { h: string; other: string; d: Overview }) {
  const valid = isValidHandle(other);
  const { data: s, error } = useProfile(valid ? other : "");
  const result = useData<Overview>(
    other + "/overview?" + new URLSearchParams({ zone: d.stats.zone }),
    s?.updated ?? "",
    valid && s?.state === "complete",
  );
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const peer = String(new FormData(e.currentTarget).get("peer")).trim();
          if (isValidHandle(peer)) {
            recordRecentHandle(peer);
            navigate("/compare/" + h + "/" + peer);
          }
        }}
      >
        <input
          aria-label="Peer handle"
          name="peer"
          defaultValue={other}
          required
          pattern="[a-zA-Z0-9_.\-]{1,24}"
          placeholder="Second handle"
        />
        <button className="primary">Compare profiles</button>
      </form>
      {!valid && <Peers h={h} d={d} />}
      {valid &&
        (s?.error ? (
          <p>{s.error}</p>
        ) : result.data ? (
          <Duel a={d} b={result.data} />
        ) : error || result.error ? (
          <Wait error={error ?? result.error} />
        ) : (
          <p>
            Loading {other} · {s?.progress ?? 0} submissions
          </p>
        ))}
    </>
  );
}

function Duel({ a, b }: { a: Overview; b: Overview }) {
  const labels = [a, b].map((d) => d.status.info?.handle);
  const ratings = new Map(b.ratings.map((r) => [r.contestId, r]));
  const common = a.ratings.filter((r) => ratings.has(r.contestId)).reverse();
  const win = (r: Rating) => Math.sign(ratings.get(r.contestId)!.rank - r.rank);
  const rows = [
    ["Rating", a.status.info?.rating ?? "—", b.status.info?.rating ?? "—"],
    ["Solved", a.stats.solved, b.stats.solved],
    ["First-try solves", a.stats.first, b.stats.first],
    ["Best activity run", a.stats.streak.longest, b.stats.streak.longest],
    ["Practice after misses", a.stats.upsolved, b.stats.upsolved],
    [
      "Active days",
      Object.keys(a.stats.activity).length,
      Object.keys(b.stats.activity).length,
    ],
    ...(["difficulty", "tags"] as const).flatMap((k) =>
      [
        ...new Set([...Object.keys(a.stats[k]), ...Object.keys(b.stats[k])]),
      ].map((x) => [x, a.stats[k][x] ?? 0, b.stats[k][x] ?? 0]),
    ),
  ];
  return (
    <>
      <p className="coverage">
        Lifetime public history · {a.stats.zone}. Last successful sync{" "}
        {[a, b]
          .map(
            (v, i) =>
              labels[i] +
              " " +
              (v.status.updated
                ? calendar(a.stats.zone)(Date.parse(v.status.updated) / 1000)
                : "pending"),
          )
          .join(" · ")}
      </p>
      <div className="mb-4">
        <Charts d={a} peer={b} />
      </div>
      <div className="columns">
        <article>
          <h3>Unique solves by difficulty and tag</h3>
          <div className="scroll limited">
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>{labels[0]}</th>
                  <th>{labels[1]}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r[0]}>
                    {r.map((v, i) => (
                      <td key={i}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
        <article>
          <h3>{common.length} shared rated contests</h3>
          <p>
            {labels[0]} wins {common.filter((r) => win(r) > 0).length} ·{" "}
            {labels[1]} wins {common.filter((r) => win(r) < 0).length} · Draws{" "}
            {common.filter((r) => !win(r)).length}
          </p>
          <div className="limited scroll">
            {common.map((r) => (
              <p key={r.contestId}>
                {r.contestName} · #{r.rank} vs #{ratings.get(r.contestId)?.rank}
              </p>
            ))}
          </div>
        </article>
      </div>
    </>
  );
}

function Peers({ h, d }: { h: string; d: Overview }) {
  const { data, error } = useData<Awaited<ReturnType<typeof peers>>>(
    h + "/peers?" + new URLSearchParams({ zone: d.stats.zone }),
    d.status.updated ?? "",
  );
  if (!data) return <Wait error={error} />;
  const m = data.means;
  return (
    <article>
      <h3>Similar ratings · {data.size} peers</h3>
      <p>
        Up to 20 most recently synchronized complete profiles within 150 rating
        points, excluding this handle. A local convenience sample, with no
        global percentiles. Lifetime activity uses {d.stats.zone}.
      </p>
      {!m ? (
        <p>
          Insufficient data. At least three other profiles and a rated, complete
          profile are needed.
        </p>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>{h}</th>
                <th>Peer mean</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Solved</td>
                <td>{d.stats.solved}</td>
                <td>{m.solved}</td>
              </tr>
              <tr>
                <td>Active days</td>
                <td>{Object.keys(d.stats.activity).length}</td>
                <td>{m.days}</td>
              </tr>
              {Object.entries(m.tags).map(([t, n]) => (
                <tr key={t}>
                  <td>{t} solves</td>
                  <td>{d.stats.tags[t] ?? 0}</td>
                  <td>{n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
