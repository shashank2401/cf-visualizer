import { useEffect, useRef, type ReactNode, useState } from "react";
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
  type PartitionedRevisionQueue,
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
  if (norm.state === "mastered")
    return { label: "Mastered", variant: "positive" };
  if (norm.kind === "bookmark")
    return { label: "Bookmark", variant: "outline" };
  if (norm.kind === "retry")
    return { label: "Retry reminder", variant: "warning" };
  if (norm.kind === "legacy")
    return { label: "Legacy note", variant: "outline" };
  return { label: "Revision", variant: "accent" };
}

function reviewGradeLabel(r: WorkspaceReview): {
  label: string;
  variant: "positive" | "warning" | "negative" | "outline";
} {
  if (r.grade === "easy") return { label: "Easy", variant: "positive" };
  if (r.grade === "good") return { label: "Good", variant: "positive" };
  if (r.grade === "hard")
    return { label: "Hard (assisted)", variant: "warning" };
  if (r.grade === "forgot") return { label: "Forgot", variant: "negative" };
  if (!r.ok) return { label: "Missed", variant: "negative" };
  if (r.assisted === true)
    return { label: "Success (assisted)", variant: "warning" };
  if (r.assisted === false) return { label: "Success", variant: "positive" };
  return { label: "Success (legacy)", variant: "outline" };
}

export function ReviewQueue({
  queue,
  zone,
  initial,
  render,
}: {
  queue: PartitionedRevisionQueue;
  zone: string;
  initial: string;
  render: (item: PartitionedQueueItem, focus: boolean) => ReactNode;
}) {
  const archive = initial === "bookmarks" || initial === "mastered";
  const [list, setList] = useState(
    archive || initial === "retry" || !queue.dueRevisions.length,
  );
  const [batch, setBatch] = useState(() =>
    queue.focusBatch.map((item) => item.id),
  );
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const remaining = batch.flatMap((id) =>
    queue.dueRevisions.filter((item) => item.id === id),
  );
  const card = remaining[0];
  const groups: [string, PartitionedQueueItem[]][] =
    initial === "bookmarks"
      ? [["Saved for later", queue.bookmarks]]
      : initial === "mastered"
        ? [["Mastered problems", queue.mastered]]
        : [
            ["Due now", queue.dueRevisions],
            ["Retry reminders", queue.retryReminders],
            ["Upcoming", queue.upcomingRevisions],
          ];
  function focus() {
    setBatch(queue.focusBatch.map((item) => item.id));
    setList(false);
  }
  return (
    <section className="space-y-4">
      {!archive && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-semibold">
              {list ? "Review queue" : "Focus review"}
            </h2>
            <Badge variant={queue.dueRevisions.length ? "warning" : "positive"}>
              {queue.dueRevisions.length} due
            </Badge>
          </div>
          <div className="segments">
            <button aria-pressed={!list} onClick={focus}>
              Focus mode
            </button>
            <button aria-pressed={list} onClick={() => setList(true)}>
              List view
            </button>
          </div>
        </div>
      )}
      {!list ? (
        <div className="mx-auto max-w-2xl space-y-3">
          {card ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span role="status">
                  Card {batch.length - remaining.length + 1} of {batch.length}
                </span>
                <div className="flex gap-1">
                  {batch.map((id, i) => (
                    <span
                      key={id}
                      className={
                        "h-1.5 w-6 rounded-full " +
                        (i <= batch.length - remaining.length
                          ? "bg-accent"
                          : "bg-border")
                      }
                    />
                  ))}
                </div>
                <button className="text-accent" onClick={() => setList(true)}>
                  View all {queue.dueRevisions.length} due
                </button>
              </div>
              {render(card, true)}
            </>
          ) : (
            <div role="status" className="hero-wash space-y-4 p-10 text-center">
              <Award className="mx-auto text-accent" size={32} />
              <h2 className="text-xl font-semibold">
                {queue.dueRevisions.length
                  ? "Focus set complete"
                  : "All caught up"}
              </h2>
              <p className="text-sm text-muted">
                {queue.dueRevisions.length
                  ? queue.dueRevisions.length + " more ready to review."
                  : "No more recalls due right now."}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {queue.dueRevisions.length ? (
                  <Button variant="primary" onClick={focus}>
                    Next set
                  </Button>
                ) : (
                  <Button variant="primary" asChild>
                    <a href="/training/practice">Head to practice</a>
                  </Button>
                )}
                <Button onClick={() => setList(true)}>
                  View retry reminders
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        groups.map(([name, items]) => (
          <div key={name} className="panel overflow-hidden">
            <button
              aria-expanded={!collapsed[name]}
              onClick={() =>
                setCollapsed({ ...collapsed, [name]: !collapsed[name] })
              }
              className="flex w-full items-center justify-between bg-surface/60 px-4 py-3 text-sm font-semibold"
            >
              {name} ({items.length})
              <ChevronDown
                size={16}
                className={collapsed[name] ? "-rotate-90" : ""}
              />
            </button>
            {!collapsed[name] &&
              (!items.length ? (
                <p className="p-4 text-xs text-muted">Nothing here yet.</p>
              ) : (
                items.map((item) => {
                  const n = item.note,
                    open = !!expanded[item.id];
                  return (
                    <div key={item.id} className="border-t border-border">
                      <button
                        aria-label={"Journal entry " + item.id + " " + n.p.name}
                        aria-expanded={open}
                        onClick={() =>
                          setExpanded({ ...expanded, [item.id]: !open })
                        }
                        className="flex w-full flex-wrap items-center gap-3 px-4 py-4 text-left text-sm hover:bg-surface"
                      >
                        <strong className="font-medium">
                          {item.id} · {n.p.name}
                        </strong>
                        <RatingPill rating={n.p.rating} />
                        {n.mistake && <Badge>{n.mistake}</Badge>}
                        {!open && (
                          <span className="min-w-0 flex-1 truncate text-xs text-muted">
                            {n.note}
                          </span>
                        )}
                        {!archive && (
                          <span className="ml-auto text-xs text-muted">
                            {item.isDue
                              ? "Due now"
                              : calendar(zone)(n.due / 1000)}
                          </span>
                        )}
                        <ChevronDown
                          size={14}
                          className={open ? "rotate-180" : ""}
                        />
                      </button>
                      {open && (
                        <div className="p-2 pt-0">{render(item, false)}</div>
                      )}
                    </div>
                  );
                })
              ))}
          </div>
        ))
      )}
    </section>
  );
}
export function RevisionCard({
  focus = false,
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
  focus?: boolean;
  item: PartitionedQueueItem;
  draft: string;
  edit: (value: string) => void;
  zone: string;
  now: number;
  v1Locked?: boolean;
  onSaveMeta: (patch: {
    note?: string;
    mistake?: string;
    assisted?: boolean;
  }) => Promise<void>;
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

  const [revealed, reveal] = useState(!focus);
  const [editing, setEditing] = useState(!focus);
  const controls = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        document.querySelector('[role="dialog"]') ||
        !(e.target instanceof HTMLElement) ||
        e.target.closest("input,textarea,select,[contenteditable]")
      )
        return;
      if (
        !revealed &&
        e.code === "Space" &&
        !e.target.closest("button,a,summary")
      ) {
        e.preventDefault();
        reveal(true);
      }
      if (revealed && !v1Locked && /^[1-4]$/.test(e.key)) {
        e.preventDefault();
        controls.current
          ?.querySelector<HTMLButtonElement>('[data-grade="' + e.key + '"]')
          ?.click();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [focus, revealed, v1Locked]);
  return (
    <Card className={focus ? "overflow-hidden shadow-md" : ""}>
      <CardHeader className="flex-wrap border-none p-5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ProblemLink
              p={n.p}
              showExternal
              className={focus ? "text-xl" : "text-sm"}
            />
            <RatingPill rating={n.p.rating} />
            <Badge variant={badge.variant} className="text-xs">
              {isBookmark && <Bookmark className="h-3 w-3" />}
              {badge.label}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            {isMastered ? (
              <Badge variant="positive" className="text-xs">
                <Award className="h-3 w-3" />
                Retired {n.retiredAt ? calendar(zone)(n.retiredAt / 1000) : ""}
              </Badge>
            ) : isBookmark ? (
              <span className="font-mono text-[11px]">
                Saved for future practice · not counted as overdue revision
              </span>
            ) : (
              <Badge
                variant={item.isDue ? "warning" : "positive"}
                className="text-xs"
              >
                <CalendarClock className="h-3 w-3" />
                {n.due && !item.isDue
                  ? `Review ${calendar(zone)(n.due / 1000)}`
                  : item.overdueDays > 0
                    ? `Due (${item.overdueDays}d overdue)`
                    : "Due now"}
              </Badge>
            )}
          </div>
        </div>

        {n.mistake && <Badge variant="coaching">{n.mistake}</Badge>}
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {!revealed ? (
          <div className="hero-wash space-y-6 px-5 py-10 text-center">
            <h3 className="text-xl font-semibold">
              What was the key observation?
            </h3>
            <p className="mx-auto max-w-sm text-sm leading-6 text-muted">
              Outline the approach and one edge case before you check your
              notes.
            </p>
            <Button variant="primary" size="lg" onClick={() => reveal(true)}>
              Reveal my notes{" "}
              <kbd className="ml-2 hidden font-mono text-xs sm:block">
                Space
              </kbd>
            </Button>
          </div>
        ) : (
          <>
            {editing ? (
              <div className="space-y-3">
                {" "}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Mistake category"
                    value={n.mistake}
                    onChange={(e) =>
                      void onSaveMeta({ mistake: e.target.value })
                    }
                    className="h-8 rounded-md border border-border bg-card-elevated px-2.5 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
                  >
                    {[...new Set([n.mistake, ...MISTAKE_CATEGORIES])].map(
                      (m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ),
                    )}
                  </select>

                  <label className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface/60 px-2.5 py-1.5 text-xs text-fg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={n.assisted}
                      onChange={(e) =>
                        void onSaveMeta({ assisted: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-[var(--accent-solid)]"
                    />
                    <span>Used editorial</span>
                  </label>
                </div>
                <textarea
                  aria-label="Mistake journal"
                  maxLength={4000}
                  rows={3}
                  placeholder="What observation, invariant, or edge case would help next time?"
                  value={draft}
                  onChange={(e) => edit(e.target.value)}
                  className="w-full rounded-md border border-border bg-card-elevated px-3 py-2 text-xs leading-relaxed text-fg placeholder:text-subtle focus-visible:border-accent focus-visible:outline-none"
                />
                <div className="flex flex-wrap gap-2">
                  {" "}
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
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => edit(n.note)}
                    >
                      Discard edit
                    </Button>
                  )}
                  {focus && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setEditing(false)}
                    >
                      Close editor
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="hero-wash space-y-3 p-5 text-sm">
                <p className="whitespace-pre-wrap leading-relaxed">
                  {draft || "No note yet. Add the trick you want to remember."}
                </p>
                <Button size="sm" onClick={() => setEditing(true)}>
                  Edit note
                </Button>
              </div>
            )}
            {reviewLimitReached && (
              <p role="status" className="text-[11px] text-warning">
                Review history limit reached ({reviews.length}/{MAX_REVIEWS}).
                Additional reviews are blocked to preserve existing history.
              </p>
            )}

            <div ref={controls} className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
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
                        Snooze 1 day
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4">
                      {gradeButtons.map((b, i) => {
                        const days = previewNextIntervalDays(n, b.grade, now);
                        return (
                          <Button
                            key={b.grade}
                            data-grade={i + 1}
                            className={cn(
                              "h-auto flex-col gap-1 py-3",
                              i === 0
                                ? "border-negative/40"
                                : i === 1
                                  ? "border-warning/50"
                                  : i === 3
                                    ? "border-positive/50"
                                    : "",
                            )}
                            size="sm"
                            variant={b.variant}
                            title={b.hint}
                            onClick={() => void onReview(b.grade, draft)}
                          >
                            <span>
                              {focus && (
                                <kbd className="mr-1 hidden font-mono sm:inline">
                                  {i + 1}
                                </kbd>
                              )}{" "}
                              {
                                [
                                  "Forgot",
                                  "Needed hint",
                                  "Recalled",
                                  "Effortless",
                                ][i]
                              }
                            </span>
                            <span className="font-normal">
                              {days === 1 ? "Tomorrow" : days + " days"}
                            </span>
                          </Button>
                        );
                      })}
                    </div>
                    {!isBookmark && (
                      <Button
                        size="xs"
                        variant="default"
                        onClick={() => void onPostpone(1)}
                      >
                        Snooze 1 day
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

            <details className="text-xs text-muted">
              <summary>Schedule details</summary>{" "}
              {!isBookmark && (
                <span className="text-xs">
                  Independent streak {n.stage} · Ease factor{" "}
                  {norm.ease.toFixed(2)} · {norm.intervalDays}d
                  {norm.lapses > 0
                    ? ` · ${norm.lapses} lapse${norm.lapses === 1 ? "" : "s"}`
                    : ""}
                </span>
              )}
              <p className="mt-2">
                Intervals are estimates based on your review history.
              </p>
            </details>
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
          </>
        )}{" "}
      </CardContent>
    </Card>
  );
}
