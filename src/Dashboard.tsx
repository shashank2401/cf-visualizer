import { Suspense, useContext, useState, useSyncExternalStore } from "react";
import {
  Activity,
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
import type { Overview, Status } from "../server/api";
import { AccountMenu, Clock, Zone, useTrainingHandle } from "./Account";
import { calendar, shift } from "./calendar";
import { num, syncMessage, useData } from "./data";
import { cn, formatSyncAge, navigate, rankInfo } from "./lib/utils";
import { BrandMark } from "./components/BrandMark";
import { HandleSwitcher } from "./components/HandleSwitcher";
import { Button } from "./components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  SheetContent,
} from "./components/ui/dialog";
import { Skeleton } from "./components/ui/skeleton";
import { ErrorState } from "./components/ui/state";
import { useToast } from "./components/ui/toast";
import { OverviewView } from "./views/Overview";
import { SkillsView } from "./views/Skills";
import { ContestsView } from "./views/Contests";
import { SubmissionsView } from "./views/Submissions";
import { CompareView } from "./views/Compare";

const tabs = [
  ["overview", Activity],
  ["skills", ChartPie],
  ["contests", Trophy],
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

  const training = useTrainingHandle();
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
                <span
                  className={cn("h-1.5 w-1.5 rounded-full", rankStyle.dot)}
                />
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

  const trainingUrl = training
    ? "/training"
    : "/training?suggest=" + encodeURIComponent(h);
  const navItems = (
    <div className="space-y-0.5">
      <p className="px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider text-subtle">
        Explore · Public
      </p>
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
      <a
        href={trainingUrl}
        className="mt-4 flex items-center gap-2.5 rounded-md border border-border bg-card px-2.5 py-2.5 text-[13px] font-medium text-accent hover:bg-accent-soft"
      >
        <Target className="h-4 w-4 shrink-0" />
        <span className="min-w-0">
          My Training
          <span className="block truncate text-xs text-muted">
            {training ?? "Choose a handle"}
          </span>
        </span>
      </a>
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
            <nav aria-label="Explore navigation">{navItems}</nav>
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

        {/* Mobile Drawer */}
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

              <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                <div className="hidden md:block">
                  <HandleSwitcher currentHandle={h} />
                </div>

                {/* Single primary sync status pill */}
                {status && (
                  <div
                    role="status"
                    className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-muted"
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
                    <span className="truncate font-mono whitespace-nowrap">
                      {busy
                        ? `${status.progress && !status.updated ? "Partial · " : ""}${status.nextRetryAt ? "retry scheduled" : status.state}${status.progress ? " · " + num(status.progress) : ""}`
                        : status.state === "failed"
                          ? "Sync failed"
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

            {/* Mobile horizontal section switcher */}
            <div className="flex min-w-0 items-center gap-2 border-t border-border/70 px-3 py-1.5 lg:hidden">
              <a
                href={trainingUrl}
                className="shrink-0 rounded-md border border-border px-2 py-1 text-xs font-medium text-accent"
              >
                My Training
              </a>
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

            {status && (busy || (info && status.state === "failed")) && (
              <p role="status" className="text-xs text-muted">
                {h} · {syncMessage(status)}
              </p>
            )}
            {status && info && status.state !== "complete" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs text-fg">
                <span>
                  {status.updated
                    ? "Showing the last successful snapshot."
                    : "Partial history. Counts may change."}{" "}
                  Public statistics may be incomplete.
                </span>
                {status.state === "failed" && !busy && (
                  <Button
                    size="xs"
                    disabled={status.cooldown > 0 || refreshing}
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
                    Inclusive dates in{" "}
                    <span className="font-mono text-fg">{zone}</span>. First
                    attempts and new solves use the earliest public record
                    across all dates. Ratings remain all-time.
                  </p>
                )}
              </div>
            )}

            {/* Main View Area */}
            {tab === "compare" ? (
              <>
                {status?.state === "failed" && !info && (
                  <ErrorState
                    message={syncMessage(status)}
                    onRetry={
                      status.cooldown || refreshing
                        ? undefined
                        : () => void triggerRefresh()
                    }
                  />
                )}
                {error && (
                  <ErrorState
                    message={error.message}
                    onRetry={() => location.reload()}
                  />
                )}
                <CompareView
                  key={other}
                  h={h}
                  other={other ?? ""}
                  d={data}
                  zone={zone}
                />
              </>
            ) : !status ? (
              <DashboardSkeleton />
            ) : !info ? (
              busy ? (
                <DashboardSkeleton />
              ) : (
                <ErrorState
                  message={status.error ?? `Unable to load profile ${h}.`}
                  onRetry={
                    status.cooldown || refreshing
                      ? undefined
                      : () => void triggerRefresh()
                  }
                />
              )
            ) : (
              <Suspense fallback={<DashboardSkeleton />}>
                {!data ? (
                  error ? (
                    <ErrorState
                      message={error.message}
                      onRetry={() => location.reload()}
                    />
                  ) : (
                    <DashboardSkeleton />
                  )
                ) : tab === "overview" ? (
                  <OverviewView d={data} until={until} h={h} />
                ) : tab === "skills" ? (
                  <SkillsView a={data.stats} h={h} />
                ) : tab === "contests" ? (
                  <ContestsView d={data} h={h} version={version} />
                ) : (
                  <SubmissionsView
                    stats={data.stats}
                    key={String(params)}
                    prefix={h + "/submissions?" + params}
                    version={version}
                  />
                )}
              </Suspense>
            )}
          </main>

          <footer className="border-t border-border px-4 py-3 text-xs text-muted sm:px-6">
            <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2">
              <span>CF Intelligence · Public Codeforces API</span>
              <a className="underline" href="/privacy">
                Privacy
              </a>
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
