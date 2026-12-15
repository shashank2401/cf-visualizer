import { useContext, useState } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import type { Overview } from "../../server/api";
import type { Sub } from "../../server/cf";
import { Clock } from "../Account";
import { useData } from "../data";
import {
  ProblemLink,
  formatModeLabel,
  formatVerdict,
  RatingPill,
  VerdictBadge,
} from "../components/ProblemLink";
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

export function SubmissionTable({ rows }: { rows: Sub[] }) {
  const zone = useContext(Clock);
  return (
    <div className="rounded-xl border border-border [&>div]:max-h-[65vh]">
      <Table className="ledger">
        <TableHeader className="sticky top-0 z-10 bg-surface">
          <TableRow className="hover:bg-transparent">
            <TableHead>Submitted · {zone}</TableHead>
            <TableHead>Problem</TableHead>
            <TableHead>Difficulty</TableHead>
            <TableHead>Verdict</TableHead>
            <TableHead>Language</TableHead>
            <TableHead>Mode</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((s) => (
            <TableRow key={s.id}>
              <TableCell className="font-mono text-xs text-muted">
                {new Date(s.creationTimeSeconds * 1000).toLocaleString(
                  "sv-SE",
                  { timeZone: zone },
                )}
              </TableCell>
              <TableCell className="max-w-[280px] truncate">
                <ProblemLink p={s.problem} />
              </TableCell>
              <TableCell>
                <RatingPill rating={s.problem.rating} />
              </TableCell>
              <TableCell>
                <VerdictBadge verdict={s.verdict} />
              </TableCell>
              <TableCell className="text-xs text-fg-secondary">
                {s.programmingLanguage}
              </TableCell>
              <TableCell>
                <Badge variant="outline">
                  {formatModeLabel(s.author.participantType)}
                </Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function SubmissionsView({
  prefix,
  version,
  stats,
}: {
  prefix: string;
  version: string;
  stats: Overview["stats"];
}) {
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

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

  const hasFilters = Boolean(
    q || extra.verdict || extra.language || extra.mode,
  );

  return (
    <Card>
      <CardHeader className="flex-wrap">
        <div>
          <CardTitle>Submission history</CardTitle>
          <CardDescription>
            50 rows per page · search by problem name, tag, language, verdict,
            or contest ID
          </CardDescription>
        </div>
        <span className="font-mono text-[11px] text-muted">Page {page}</span>
      </CardHeader>

      <CardContent className="space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQ(draft.trim());
            setPage(1);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
            <Input
              name="q"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label="Search submissions"
              placeholder="Problem, tag, language or verdict…"
              maxLength={80}
              className="h-8 pl-8 text-xs"
            />
          </div>

          {(
            [
              ["verdict", stats.verdicts],
              ["language", stats.languages],
              ["mode", stats.modes],
            ] as const
          ).map(([k, v]) => (
            <select
              key={k}
              aria-label={k}
              value={extra[k] ?? ""}
              onChange={(e) => {
                setExtra((prev) => ({ ...prev, [k]: e.target.value }));
                setPage(1);
              }}
              className="h-9 max-w-full rounded-lg border border-border bg-card-elevated px-2.5 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
            >
              <option value="">All · {k}</option>
              {Object.keys(v)
                .sort()
                .map((x) => (
                  <option key={x} value={x}>
                    {k === "mode"
                      ? formatModeLabel(x)
                      : k === "verdict"
                        ? formatVerdict(x)
                        : x}
                  </option>
                ))}
            </select>
          ))}

          <Button type="submit" size="sm" variant="primary">
            Search
          </Button>

          {hasFilters && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDraft("");
                setQ("");
                setExtra({});
                setPage(1);
              }}
            >
              Reset
            </Button>
          )}
        </form>

        {error ? (
          <ErrorState
            message={error.message}
            onRetry={() => location.reload()}
          />
        ) : !data ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : data.rows.length ? (
          <SubmissionTable rows={data.rows} />
        ) : (
          <EmptyState
            title="No matching submissions"
            description="Adjust your search query, verdict, language, or date filters."
          />
        )}

        <div className="flex flex-wrap gap-2 items-center justify-between border-t border-border pt-3 text-xs">
          <span className="text-muted">
            Page {page}
            {data ? ` · showing ${data.rows.length} rows` : ""}
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={page === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Previous
            </Button>
            <Button
              size="sm"
              disabled={!data?.more}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
