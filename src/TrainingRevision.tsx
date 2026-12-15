import { useState } from "react";
import {
  Award,
  Bookmark,
  CalendarClock,
  ChevronDown,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import {
  canGraduateMastered,
  previewNextIntervalDays,
  type PartitionedQueueItem,
} from "../server/learning";
import {
  MAX_REVIEWS,
  MISTAKE_CATEGORIES,
  normalizeNote,
  type ReviewGrade,
  type WorkspaceNote,
  type WorkspaceReview,
} from "../server/workspace";
import { calendar } from "./calendar";
import { cn } from "./lib/utils";
import { ProblemLink, RatingPill } from "./components/ProblemLink";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { Card, CardContent, CardHeader } from "./components/ui/card";

function kindBadge(note: WorkspaceNote): {
  label: string;
  variant: "accent" | "warning" | "positive" | "outline";
} {
  const norm = normalizeNote(note);
  if (norm.state === "mastered") return { label: "Mastered", variant: "positive" };
  if (norm.kind === "bookmark") return { label: "Bookmark", variant: "outline" };
  if (norm.kind === "retry") return { label: "Retry reminder", variant: "warning" };
  if (norm.kind === "legacy") return { label: "Legacy note", variant: "outline" };
  return { label: "Revision", variant: "accent" };
}

function reviewGradeLabel(r: WorkspaceReview): {
  label: string;
  variant: "positive" | "warning" | "negative" | "outline";
} {
  if (r.grade === "easy") return { label: "Easy", variant: "positive" };
  if (r.grade === "good") return { label: "Good", variant: "positive" };
  if (r.grade === "hard") return { label: "Hard (assisted)", variant: "warning" };
  if (r.grade === "forgot") return { label: "Forgot", variant: "negative" };
  if (!r.ok) return { label: "Missed", variant: "negative" };
  if (r.assisted === true)
    return { label: "Success (assisted)", variant: "warning" };
  if (r.assisted === false) return { label: "Success", variant: "positive" };
  return { label: "Success (legacy)", variant: "outline" };
}

export function RevisionCard({
  item,
  draft,
  edit,
  zone,
  now,
  v1Locked = false,
  onSaveMeta,
  onReview,
  onV1Review,
  onPostpone,
  onRetire,
  onReactivate,
  onRemove,
}: {
  item: PartitionedQueueItem;
  draft: string;
  edit: (value: string) => void;
  zone: string;
  now: number;
  v1Locked?: boolean;
  onSaveMeta: (patch: { note?: string; mistake?: string; assisted?: boolean }) => Promise<void>;
  onReview: (grade: ReviewGrade, draftNote: string) => Promise<void>;
  onV1Review?: (ok: boolean, draftNote: string) => Promise<void>;
  onPostpone: (days: number) => Promise<void>;
  onRetire: () => Promise<void>;
  onReactivate: () => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const n = item.note;
  const norm = normalizeNote(n);
  const [showHistory, setShowHistory] = useState(false);
  const dirty = draft !== n.note;
  const badge = kindBadge(n);
  const isMastered = norm.state === "mastered";
  const isBookmark = norm.kind === "bookmark";
  const eligibleMastered = canGraduateMastered(n);
  const reviews = (n.reviews ?? []) as WorkspaceReview[];
  const reviewLimitReached = reviews.length >= MAX_REVIEWS;

  const gradeButtons: Array<{
    grade: ReviewGrade;
    label: string;
    hint: string;
    variant: "default" | "primary";
  }> = [
    {
      grade: "forgot",
      label: `Forgot (${previewNextIntervalDays(n, "forgot", now)}d)`,
      hint: "Resets streak and retries tomorrow",
      variant: "default",
    },
    {
      grade: "hard",
      label: `Hard (${previewNextIntervalDays(n, "hard", now)}d)`,
      hint: "Needed hint — keeps independent streak unchanged",
      variant: "default",
    },
    {
      grade: "good",
      label: `Good (${previewNextIntervalDays(n, "good", now)}d)`,
      hint: "Independent recall",
      variant: "primary",
    },
    {
      grade: "easy",
      label: `Easy (${previewNextIntervalDays(n, "easy", now)}d)`,
      hint: "Fluent independent recall",
      variant: "default",
    },
  ];

  return (
    <Card>
      <CardHeader className="flex-wrap">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ProblemLink p={n.p} showExternal className="text-sm" />
            <RatingPill rating={n.p.rating} />
            <Badge variant={badge.variant} className="font-mono text-[10px]">
              {isBookmark && <Bookmark className="h-3 w-3" />}
              {badge.label}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            {isMastered ? (
              <Badge variant="positive" className="font-mono text-[10px]">
                <Award className="h-3 w-3" />
                Retired{" "}
                {n.retiredAt ? calendar(zone)(n.retiredAt / 1000) : ""}
              </Badge>
            ) : isBookmark ? (
              <span className="font-mono text-[11px]">
                Saved for future practice · not counted as overdue revision
              </span>
            ) : (
              <Badge
                variant={item.isDue ? "warning" : "positive"}
                className="font-mono text-[10px]"
              >
                <CalendarClock className="h-3 w-3" />
                {n.due && !item.isDue
                  ? `Review ${calendar(zone)(n.due / 1000)}`
                  : item.overdueDays > 0
                    ? `Due (${item.overdueDays}d overdue)`
                    : "Due now"}
              </Badge>
            )}
            {!isBookmark && (
              <span className="font-mono text-[11px]">
                Streak {n.stage} · EF {norm.ease.toFixed(2)} ·{" "}
                {norm.intervalDays}d
                {norm.lapses > 0 ? ` · ${norm.lapses} lapse${norm.lapses === 1 ? "" : "s"}` : ""}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Mistake category"
            value={n.mistake}
            onChange={(e) => void onSaveMeta({ mistake: e.target.value })}
            className="h-8 rounded-md border border-border bg-card-elevated px-2.5 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
          >
            {[...new Set([n.mistake, ...MISTAKE_CATEGORIES])].map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface/60 px-2.5 py-1.5 text-xs text-fg cursor-pointer">
            <input
              type="checkbox"
              checked={n.assisted}
              onChange={(e) => void onSaveMeta({ assisted: e.target.checked })}
              className="h-3.5 w-3.5 accent-[var(--accent-solid)]"
            />
            <span>Used editorial</span>
          </label>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        <textarea
          aria-label="Mistake journal"
          maxLength={4000}
          rows={3}
          placeholder="What observation, invariant, or edge case would help next time?"
          value={draft}
          onChange={(e) => edit(e.target.value)}
          className="w-full rounded-md border border-border bg-card-elevated px-3 py-2 text-xs leading-relaxed text-fg placeholder:text-subtle focus-visible:border-accent focus-visible:outline-none"
        />

        {reviewLimitReached && (
          <p role="status" className="text-[11px] text-warning">
            Review history limit reached ({reviews.length}/{MAX_REVIEWS}).
            Additional reviews are blocked to preserve existing history.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="xs"
              variant="default"
              disabled={!dirty}
              onClick={() => void onSaveMeta({ note: draft })}
            >
              <Save className="h-3 w-3" />
              Save note
            </Button>
            {dirty && (
              <Button size="xs" variant="ghost" onClick={() => edit(n.note)}>
                Discard edit
              </Button>
            )}

            {isMastered ? (
              <Button
                size="xs"
                variant="primary"
                disabled={v1Locked}
                title={
                  v1Locked
                    ? "Unavailable while V2 upgrades are disabled"
                    : undefined
                }
                onClick={() => void onReactivate()}
              >
                <RotateCcw className="h-3 w-3" />
                Reactivate
              </Button>
            ) : v1Locked ? (
              <>
                {onV1Review && (
                  <>
                    <Button
                      size="xs"
                      variant="primary"
                      onClick={() => void onV1Review(true, draft)}
                    >
                      Mark reviewed (V1)
                    </Button>
                    <Button
                      size="xs"
                      variant="default"
                      onClick={() => void onV1Review(false, draft)}
                    >
                      Again (V1)
                    </Button>
                  </>
                )}
                {gradeButtons.map((b) => (
                  <Button
                    key={b.grade}
                    size="xs"
                    variant="default"
                    disabled
                    title="4-grade SM-2 reviews require Workspace V2 upgrades to be enabled"
                  >
                    {b.label}
                  </Button>
                ))}
                {!isBookmark && (
                  <Button
                    size="xs"
                    variant="default"
                    onClick={() => void onPostpone(1)}
                  >
                    +24h
                  </Button>
                )}
              </>
            ) : (
              <>
                {gradeButtons.map((b) => (
                  <Button
                    key={b.grade}
                    size="xs"
                    variant={b.variant}
                    title={b.hint}
                    onClick={() => void onReview(b.grade, draft)}
                  >
                    {b.label}
                  </Button>
                ))}
                {!isBookmark && (
                  <Button
                    size="xs"
                    variant="default"
                    onClick={() => void onPostpone(1)}
                  >
                    +24h
                  </Button>
                )}
                {eligibleMastered && (
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => void onRetire()}
                  >
                    <Award className="h-3 w-3 text-positive" />
                    Retire as Mastered
                  </Button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {reviews.length > 0 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => setShowHistory((v) => !v)}
                aria-expanded={showHistory}
              >
                Review history ({reviews.length})
                <ChevronDown
                  className={cn(
                    "h-3 w-3 transition-transform",
                    showHistory && "rotate-180",
                  )}
                />
              </Button>
            )}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => void onRemove()}
              className="text-muted hover:text-negative"
            >
              <Trash2 className="h-3 w-3" />
              Remove
            </Button>
          </div>
        </div>

        {showHistory && reviews.length > 0 && (
          <div className="divide-y divide-border/60 rounded-md border border-border bg-surface/40 px-3 py-1.5 text-xs">
            {reviews.map((r, idx) => {
              const g = reviewGradeLabel(r);
              return (
                <div
                  key={r.id ?? `${r.at}-${idx}`}
                  className="flex items-center justify-between gap-2 py-1.5 font-mono text-[11px]"
                >
                  <span className="text-muted">
                    {new Date(r.at).toLocaleString(undefined, {
                      timeZone: zone,
                    })}
                  </span>
                  <Badge variant={g.variant}>{g.label}</Badge>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
