import { Suspense, useContext, useState, useSyncExternalStore } from "react";
import { RefreshCw } from "lucide-react";
import { AppShell, tabs } from "./components/AppShell";
import { FilterPopover } from "./components/FilterPopover";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "./components/ui/popover";
import { Clock } from "./Account";
import { num, syncMessage, useData } from "./data";
import { cn, formatSyncAge } from "./lib/utils";
import type { Overview, Status } from "../server/api";
import { Button } from "./components/ui/button";
import { Skeleton } from "./components/ui/skeleton";
import { ErrorState } from "./components/ui/state";
import { useToast } from "./components/ui/toast";
import { OverviewView } from "./views/Overview";
import { SkillsView } from "./views/Skills";
import { ContestsView } from "./views/Contests";
import { SubmissionsView } from "./views/Submissions";
import { CompareView } from "./views/Compare";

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

  const { data, error } = useData<Overview>(
    h + "/overview?" + (filter ? params : new URLSearchParams({ zone })),
    version,
    !!info,
  );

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

  const summary = [
    since || until ? (since || "Start") + " – " + (until || "Today") : "",
    min && min + "+",
    zone !== clockZone && zone,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Clock.Provider value={zone}>
      <AppShell
        dark={dark}
        toggleTheme={onToggleTheme}
        profile={h}
        info={info}
        tab={tab}
        filters={
          filter &&
          info && (
            <FilterPopover
              {...{
                zone,
                since,
                until,
                min,
                setZone,
                setSince,
                setUntil,
                setMin,
                summary,
              }}
            />
          )
        }
        sync={
          status && (
            <Popover>
              <PopoverTrigger asChild>
                <button
                  aria-label="Sync details"
                  className="flex items-center gap-1.5 px-2 py-2 text-xs text-muted"
                >
                  <span
                    className={cn(
                      "size-2 rounded-full",
                      busy || status.stale
                        ? "bg-warning"
                        : status.state === "failed"
                          ? "bg-negative"
                          : "bg-positive",
                    )}
                  />
                  <span className="hidden lg:inline">
                    {busy
                      ? status.nextRetryAt
                        ? "Retry scheduled"
                        : status.state +
                          (status.progress ? " · " + num(status.progress) : "")
                      : status.state === "failed"
                        ? "Sync failed"
                        : (status.stale ? "Stale · " : "Synced ") +
                          formatSyncAge(status.updated)}
                  </span>
                </button>
              </PopoverTrigger>
              <PopoverContent
                collisionPadding={12}
                className="space-y-3 p-4 text-xs"
              >
                <strong>{h} · Public history</strong>
                <p>
                  {status.updated
                    ? "Last synced " + new Date(status.updated).toLocaleString()
                    : "No complete sync yet"}
                </p>
                {status.state !== "complete" && <p>{syncMessage(status)}</p>}
                <Button
                  size="sm"
                  disabled={busy || status.cooldown > 0 || refreshing}
                  onClick={triggerRefresh}
                >
                  <RefreshCw size={14} />
                  {status.cooldown
                    ? "Wait " + status.cooldown + "s"
                    : "Refresh public data"}
                </Button>
              </PopoverContent>
            </Popover>
          )
        }
      >
        {profileError && (
          <ErrorState
            message={profileError.message}
            onRetry={() => location.reload()}
          />
        )}

        {status && (busy || (info && status.state === "failed")) && (
          <p
            role="status"
            className="rounded-lg bg-accent-soft p-3 text-xs text-fg"
          >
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

        {filter && (since || until || min) && (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-accent-soft px-3 py-1 text-xs text-accent">
            <span>
              Inclusive dates in {zone} · {summary} · All-time ratings
            </span>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setMin("");
                setSince("");
                setUntil("");
              }}
            >
              Clear
            </Button>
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
      </AppShell>{" "}
    </Clock.Provider>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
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
