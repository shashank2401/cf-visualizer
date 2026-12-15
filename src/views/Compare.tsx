import { lazy, Suspense, useState } from "react";
import { ArrowLeftRight, GitCompareArrows, Users } from "lucide-react";
import type { Overview } from "../../server/api";
import type { Rating } from "../../server/cf";
import type { peers } from "../../server/peers";
import { calendar } from "../calendar";
import { num, syncMessage, useData, useProfile } from "../data";
import { cn, isValidHandle, navigate, recordRecentHandle } from "../lib/utils";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Skeleton } from "../components/ui/skeleton";
import { EmptyState, ErrorState } from "../components/ui/state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table";

const Charts = lazy(() => import("../Charts"));

function DiffBadge({ a, b }: { a: number | string; b: number | string }) {
  if (typeof a !== "number" || typeof b !== "number") {
    return <span className="font-mono text-xs text-subtle">—</span>;
  }
  const diff = Math.round((a - b) * 10) / 10;
  if (diff === 0) {
    return <span className="font-mono text-xs text-muted">0</span>;
  }
  return (
    <span
      className={cn(
        "font-mono text-xs font-medium",
        diff > 0 ? "text-positive" : "text-negative",
      )}
    >
      {diff > 0 ? `+${diff}` : diff}
    </span>
  );
}

export function CompareView({
  h,
  other,
  d,
  zone,
}: {
  h: string;
  other: string;
  d?: Overview;
  zone: string;
}) {
  const [peerInput, setPeerInput] = useState(other);
  const valid = isValidHandle(other);
  const [retryError, setRetryError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const { data: s, error, refresh } = useProfile(valid ? other : "");
  const result = useData<Overview>(
    other + "/overview?" + new URLSearchParams({ zone }),
    s?.updated ?? "",
    valid && (!!s?.updated || s?.state === "complete"),
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardContent>
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const peer = peerInput.trim();
              if (isValidHandle(peer)) {
                recordRecentHandle(peer);
                navigate("/compare/" + h + "/" + peer);
              }
            }}
          >
            <div className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-2.5 text-sm font-medium text-fg">
              {h}
            </div>
            <Button
              size="icon"
              aria-label="Swap profiles"
              disabled={!isValidHandle(peerInput.trim())}
              onClick={() => navigate("/compare/" + peerInput.trim() + "/" + h)}
            >
              <ArrowLeftRight size={15} />
            </Button>
            <Input
              aria-label="Peer handle"
              name="peer"
              value={peerInput}
              onChange={(e) => setPeerInput(e.target.value)}
              required
              pattern="[a-zA-Z0-9_.\-]{1,24}"
              placeholder="Second handle"
              className="h-9 min-w-24 flex-1 text-sm"
            />
            <Button type="submit" size="sm" variant="primary">
              <GitCompareArrows className="h-3.5 w-3.5" />
              Compare profiles
            </Button>
            {valid && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setPeerInput("");
                  navigate("/u/" + h + "/compare");
                }}
              >
                Back to peers
              </Button>
            )}
          </form>
        </CardContent>
      </Card>

      {!valid && d && <PeersCard h={h} d={d} />}
      {valid && s?.state !== "complete" && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3 py-4 text-xs text-muted">
            <span role="status">
              <span className="font-mono text-fg">{other}</span> ·{" "}
              {s ? syncMessage(s) : "Checking profile…"}{" "}
              {s?.updated
                ? "Showing the last successful snapshot."
                : s?.partial
                  ? "Partial history · " +
                    num(s.progress) +
                    " submissions saved."
                  : ""}
            </span>
            {s?.state === "failed" && (
              <Button
                size="xs"
                disabled={retrying || s.cooldown > 0}
                onClick={async () => {
                  setRetrying(true);
                  setRetryError("");
                  try {
                    await refresh();
                  } catch (e) {
                    setRetryError((e as Error).message);
                  } finally {
                    setRetrying(false);
                  }
                }}
              >
                {s.cooldown
                  ? "Wait " + s.cooldown + "s"
                  : "Retry sync for " + other}
              </Button>
            )}
          </CardContent>
        </Card>
      )}
      {valid && (error || result.error || retryError) && (
        <ErrorState
          message={retryError || (error ?? result.error)!.message}
          onRetry={() => location.reload()}
        />
      )}
      {valid && d && result.data && <DuelView a={d} b={result.data} />}
      {valid && s?.state === "complete" && !result.data && !result.error && (
        <Skeleton className="h-24" />
      )}
    </div>
  );
}

function DuelView({ a, b }: { a: Overview; b: Overview }) {
  const labels = [
    a.status.info?.handle ?? "Profile A",
    b.status.info?.handle ?? "Profile B",
  ];
  const ratings = new Map(b.ratings.map((r) => [r.contestId, r]));
  const common = a.ratings.filter((r) => ratings.has(r.contestId)).reverse();
  const win = (r: Rating) => Math.sign(ratings.get(r.contestId)!.rank - r.rank);
  const aWins = common.filter((r) => win(r) > 0).length;
  const bWins = common.filter((r) => win(r) < 0).length;
  const draws = common.filter((r) => !win(r)).length;

  const summaryRows: [string, number | string, number | string][] = [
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
  ];

  const [view, setView] = useState(0);
  const breakdownRows: [string, number, number][] = (
    ["difficulty", "tags"] as const
  )
    .slice(view, view + 1)
    .flatMap((k) =>
      [
        ...new Set([...Object.keys(a.stats[k]), ...Object.keys(b.stats[k])]),
      ].map((x): [string, number, number] => [
        x,
        a.stats[k][x] ?? 0,
        b.stats[k][x] ?? 0,
      ]),
    );

  const allRows = [...summaryRows.slice(4), ...breakdownRows];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-surface/50 px-3.5 py-2 text-xs text-muted">
        <span>Lifetime public history · {a.stats.zone}</span>
        <span>
          Last sync:{" "}
          {[a, b]
            .map(
              (v, i) =>
                `${labels[i]} ${
                  v.status.updated
                    ? calendar(a.stats.zone)(
                        Date.parse(v.status.updated) / 1000,
                      )
                    : "pending"
                }`,
            )
            .join(" · ")}
        </span>
      </div>

      <section className="hero-wash space-y-4 p-5">
        <h2 className="font-semibold">{common.length} shared rated contests</h2>
        <div className="flex flex-wrap justify-between gap-2 text-sm">
          <strong className="text-accent">
            {labels[0]} · {aWins} wins
          </strong>
          <span className="text-muted">{draws} draws</span>
          <strong className="text-[var(--chart-series-2)]">
            {labels[1]} · {bWins} wins
          </strong>
        </div>
        {common.length > 0 && (
          <div className="flex h-2 gap-px overflow-hidden rounded-full bg-border">
            <span className="bg-accent" style={{ flex: aWins }} />
            <span style={{ flex: draws }} />
            <span
              className="bg-[var(--chart-series-2)]"
              style={{ flex: bWins }}
            />
          </div>
        )}
      </section>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summaryRows.slice(0, 4).map(([label, x, y]) => (
          <div key={label} className="panel space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="eyebrow">{label}</span>
              <DiffBadge a={x} b={y} />
            </div>
            <p className="flex flex-wrap gap-2 font-mono text-lg font-semibold">
              <span className="text-accent">{x}</span>
              <span className="text-subtle">/</span>
              <span className="text-[var(--chart-series-2)]">{y}</span>
            </p>
          </div>
        ))}
      </div>
      <Suspense fallback={<Skeleton className="h-[312px] w-full" />}>
        <Charts d={a} peer={b} />
      </Suspense>

      <div className="space-y-3">
        <div className="segments w-fit">
          {["By difficulty", "By topic", "Shared contests"].map((label, i) => (
            <button
              key={label}
              aria-pressed={view === i}
              onClick={() => setView(i)}
            >
              {label}
            </button>
          ))}
        </div>
        {view !== 2 ? (
          <Card>
            <CardHeader>
              <div>
                <CardTitle>
                  Unique solves by {view ? "topic" : "difficulty"}
                </CardTitle>
                <CardDescription>
                  Side-by-side lifetime metrics with delta ({labels[0]} −{" "}
                  {labels[1]})
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div
                role="region"
                aria-label="Profile comparison"
                tabIndex={0}
                className="max-h-96 overflow-y-auto focus-visible:-outline-offset-2"
              >
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-surface">
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Metric</TableHead>
                      <TableHead>{labels[0]}</TableHead>
                      <TableHead>{labels[1]}</TableHead>
                      <TableHead>Δ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {allRows.map(([metric, va, vb]) => (
                      <TableRow key={metric}>
                        <TableCell className="font-medium text-fg">
                          {metric}
                        </TableCell>
                        <TableCell className="font-mono text-fg">
                          {typeof va === "number" ? num(va) : va}
                        </TableCell>
                        <TableCell className="font-mono text-fg">
                          {typeof vb === "number" ? num(vb) : vb}
                        </TableCell>
                        <TableCell>
                          <DiffBadge a={va} b={vb} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Results by contest</CardTitle>
                <CardDescription>
                  {labels[0]} wins {aWins} · {labels[1]} wins {bWins} · Draws{" "}
                  {draws}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {!common.length ? (
                <EmptyState
                  title="No shared rated contests"
                  description="Neither handle has participated together in a rated Codeforces contest."
                />
              ) : (
                <div className="max-h-88 divide-y divide-border/70 overflow-y-auto pr-1 text-xs">
                  {common.map((r) => {
                    const otherRank = ratings.get(r.contestId)?.rank;
                    const outcome = win(r);
                    return (
                      <div
                        key={r.contestId}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                      >
                        <span
                          className="truncate font-medium text-fg"
                          title={r.contestName}
                        >
                          {r.contestName}
                        </span>
                        <div className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
                          <span className="text-muted">
                            #{r.rank} vs #{otherRank}
                          </span>
                          <Badge
                            variant={
                              outcome > 0
                                ? "positive"
                                : outcome < 0
                                  ? "negative"
                                  : "outline"
                            }
                          >
                            {outcome > 0
                              ? labels[0]
                              : outcome < 0
                                ? labels[1]
                                : "Draw"}
                          </Badge>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function PeersCard({ h, d }: { h: string; d: Overview }) {
  const { data, error } = useData<Awaited<ReturnType<typeof peers>>>(
    h + "/peers?" + new URLSearchParams({ zone: d.stats.zone }),
    d.status.updated ?? "",
  );

  if (error) {
    return (
      <ErrorState message={error.message} onRetry={() => location.reload()} />
    );
  }
  if (!data) {
    return <Skeleton className="h-56 w-full" />;
  }

  const m = data.means;
  const myDays = Object.keys(d.stats.activity).length;

  return (
    <Card>
      <CardHeader className="flex-wrap">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted">
            <Users className="h-3.5 w-3.5" />
          </div>
          <div>
            <CardTitle>
              Compared with {data.size} peers near this rating
            </CardTitle>
            <CardDescription>
              Up to 20 most recently synchronized complete profiles within ±150
              rating points, excluding {h}. This local sample cannot establish
              global percentiles. Lifetime activity uses {d.stats.zone}.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className={m ? "p-0" : undefined}>
        {!m ? (
          <EmptyState
            title="Insufficient local peer cohort"
            description="At least three other synchronized profiles within ±150 rating points and a rated, complete target profile are needed."
          />
        ) : (
          <div
            role="region"
            aria-label="Local peer comparison"
            tabIndex={0}
            className="max-h-96 overflow-y-auto focus-visible:-outline-offset-2"
          >
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-surface">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Metric</TableHead>
                  <TableHead>{h}</TableHead>
                  <TableHead>Peer mean</TableHead>
                  <TableHead>Δ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="font-medium">Solved</TableCell>
                  <TableCell className="font-mono">
                    {num(d.stats.solved)}
                  </TableCell>
                  <TableCell className="font-mono">{m.solved}</TableCell>
                  <TableCell>
                    <DiffBadge a={d.stats.solved} b={m.solved} />
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="font-medium">Active days</TableCell>
                  <TableCell className="font-mono">{num(myDays)}</TableCell>
                  <TableCell className="font-mono">{m.days}</TableCell>
                  <TableCell>
                    <DiffBadge a={myDays} b={m.days} />
                  </TableCell>
                </TableRow>
                {Object.entries(m.tags)
                  .sort((a, b) => b[1] - a[1])
                  .map(([t, n]) => {
                    const mine = d.stats.tags[t] ?? 0;
                    return (
                      <TableRow key={t}>
                        <TableCell className="font-medium">
                          {t} solves
                        </TableCell>
                        <TableCell className="font-mono">{num(mine)}</TableCell>
                        <TableCell className="font-mono">{n}</TableCell>
                        <TableCell>
                          <DiffBadge a={mine} b={n} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
