import { useContext, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock as ClockIcon,
  Eye,
  EyeOff,
  HardDrive,
  Lock,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { modes } from "./modes";
import { useData } from "./data";
import { drillOptions, type Section } from "./trainingRoutes";
import { Clock, Identity, privateRequest } from "./Account";
import { calendar, shift } from "./calendar";
import {
  buildPracticeSignals,
  workspace,
  type Options,
  type Workspace,
} from "../server/workspace";
import type { Problem } from "../server/cf";
import type {
  RecommendationItemV2,
  RecommendResultV2,
} from "../server/recommend";
import { cn, navigate } from "./lib/utils";
import { ProblemLink, RatingPill } from "./components/ProblemLink";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { Input } from "./components/ui/input";
import { Skeleton } from "./components/ui/skeleton";
import { EmptyState, ErrorState } from "./components/ui/state";

type Plan = Workspace["sessions"][number];
type Note = Workspace["notes"][string];
type Snapshot = { version: number; document: Workspace };
type Evidence = Record<string, [number, number]>;
type Result = {
  catalog: number;
  items: RecommendationItemV2[];
  target?: number;
  effectiveRating?: number | null;
  fallbackApplied?: RecommendResultV2["fallbackApplied"];
  diagnostics?: RecommendResultV2["diagnostics"];
};

const id = (p: Problem) => p.contestId + "/" + p.index;
const empty = (): Workspace => ({ notes: {}, sessions: [] });

const defaults: Options = {
  target: 0,
  min: 0,
  max: 5000,
  topic: "",
  minutes: 90,
  count: 4,
  fresh: false,
  mode: "Balanced",
};

const descriptions = [
  "Mix familiar difficulty with targeted growth areas and a harder finish.",
  "Target priority and relative topic gaps with topic-calibrated difficulty, falling back to diagnostic sets when none exist.",
  "Raise the reference difficulty by 200, favoring established topics first.",
  "Shorter fluency drills around 200 below baseline, excluding heavy problem types.",
  "Return to unresolved attempts with incubation-aware prioritization.",
  "Revisit unresolved official contest attempts (with labeled virtual fallback).",
];

function noteFor(p: Problem): Note {
  return {
    p: p as Note["p"],
    note: "",
    mistake: "Unclassified",
    assisted: false,
    stage: 0,
    due: 0,
  };
}

function guestData(storage: string): Workspace {
  const current = localStorage.getItem(storage);
  if (current) return JSON.parse(current);
  return {
    ...empty(),
    notes: JSON.parse(
      localStorage.getItem(storage.replace("cf-work:", "cf-plan:")) ?? "{}",
    ),
  };
}

function sessionBadgeVariant(
  state: Plan["state"],
): "positive" | "accent" | "warning" | "outline" {
  if (state === "Completed") return "positive";
  if (state === "Active") return "accent";
  if (state === "Abandoned") return "outline";
  return "warning";
}

export default function Training({
  h,
  section,
  ready,
  version,
}: {
  h: string;
  section: Section;
  ready: boolean;
  version: string;
}) {
  // The parent keys this subtree by session, selection version and handle.
  // A background preferences refresh must not replace a loaded document.
  const identity = useContext(Identity)!;
  const [user] = useState(identity.user);
  const zone = useContext(Clock);
  const day = calendar(zone);
  const storage = "cf-work:" + h.toLowerCase();

  const [guest] = useState(() => {
    try {
      return workspace.parse(guestData(storage));
    } catch {
      return null;
    }
  });

  const [snapshot, set] = useState<Snapshot | undefined>(() =>
    user || !guest ? undefined : { version: 0, document: guest },
  );
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const [imported, mark] = useState(false);
  const [selected, select] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [controller] = useState(() => new AbortController());
  const [revFilter, setRevFilter] = useState<
    "all" | "due" | "upcoming" | "reviewed"
  >("all");
  const doc = snapshot?.document ?? empty();
  const plan =
    doc.sessions.find((s) => s.id === selected) ??
    doc.sessions.find((s) => s.state === "Active") ??
    doc.sessions[0];
  const dirty = Object.keys(drafts).some(
    (k) => doc.notes[k] && drafts[k] !== doc.notes[k].note,
  );
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    const block = (event: Event) => event.preventDefault();
    window.addEventListener("cf-before-account-change", block);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("cf-before-account-change", block);
    };
  }, [dirty, busy]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const endpoint = "workspace/" + h;
  const { data: evidence } = useData<Evidence>(
    h + "/acceptances",
    version,
    ready && section === "practice" && plan?.state === "Active",
  );

  useEffect(() => {
    if (user) {
      privateRequest<Snapshot>(
        user,
        endpoint,
        "GET",
        undefined,
        controller.signal,
      )
        .then((s) => {
          if (!controller.signal.aborted) set(s);
        })
        .catch((e) => {
          if (!controller.signal.aborted) fail(e.message);
        });
    }
    return () => controller.abort();
  }, [user, endpoint, controller]);

  async function write(document: Workspace, importGuest = false) {
    if (!snapshot || busy) return;
    lock(true);
    fail("");
    try {
      if (user) {
        set(
          await privateRequest<Snapshot>(
            user,
            endpoint,
            "PUT",
            {
              document,
              version: snapshot.version,
              importGuest,
            },
            controller.signal,
          ),
        );
      } else {
        const checked = workspace.safeParse(document);
        if (!checked.success) {
          throw Error(
            "Cannot save this workspace. Check the limits of 150 sessions, 500 saved problems and 4,000 characters per note.",
          );
        }
        if (
          JSON.stringify(workspace.parse(guestData(storage))) !==
          JSON.stringify(snapshot.document)
        ) {
          throw Error(
            "Guest workspace changed in another tab. Reload before saving.",
          );
        }
        const next = checked.data;
        localStorage.setItem(storage, JSON.stringify(next));
        set({ document: next, version: snapshot.version + 1 });
      }
      if (importGuest) mark(true);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }

  if (!guest && !user) {
    return (
      <ErrorState message="Unable to read guest data. Check site storage or back up the saved data before clearing it. No local data was changed." />
    );
  }

  if (!snapshot) {
    return error ? (
      <ErrorState message={error} onRetry={() => location.reload()} />
    ) : (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const nextSession =
    doc.sessions.find((s) => s.state === "Active") ??
    doc.sessions.find((s) => s.state === "Planned");
  function openPlan(s?: Plan) {
    select(s?.id ?? "");
    navigate("/training/practice");
  }
  const notes = Object.values(doc.notes).sort((a, b) => a.due - b.due);
  const now = Date.now();
  const week = shift(day(now / 1000), -6);
  const recent = doc.sessions
    .flatMap((s) => s.items)
    .filter((i) => i.done && day(i.done / 1000) >= week);

  const dueNotes = notes.filter((n) => n.due <= now);
  const upcomingNotes = notes.filter((n) => n.due > now);
  const reviewedNotes = notes.filter((n) => n.stage > 0);
  const visibleNotes =
    revFilter === "due"
      ? dueNotes
      : revFilter === "upcoming"
        ? upcomingNotes
        : revFilter === "reviewed"
          ? reviewedNotes
          : notes;

  function update(s: Plan) {
    const all = doc.sessions.map((x) => (x.id === s.id ? s : x));
    const saved = { ...doc.notes };
    for (const item of s.items) {
      const k = id(item.p);
      if (item.done && !saved[k]) {
        saved[k] = {
          ...noteFor(item.p),
          assisted: item.method === "Editorial",
          stage: 1,
          due: item.done + 86400000,
        };
      }
      if (item.method === "Editorial") {
        saved[k] = { ...saved[k], assisted: true };
      }
    }
    return write({ ...doc, notes: saved, sessions: all });
  }

  return (
    <div className="space-y-4">
      {/* Workspace Storage & Weekly Activity Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted">
            {user ? (
              <Lock className="h-3.5 w-3.5 text-accent" />
            ) : (
              <HardDrive className="h-3.5 w-3.5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
              <span>{user ? "Private workspace" : "Guest workspace"}</span>
            </div>
            <p className="text-xs text-muted">
              {user
                ? "Saved to your account across devices."
                : "Saved only in this browser. Other users of this browser can read it."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 font-mono text-xs">
          <Badge variant="default">
            <strong className="text-fg">{recent.length}</strong> completed
          </Badge>
          <span className="text-muted">
            {recent.filter((i) => i.method === "Editorial").length} assisted /
            7d
          </span>
        </div>
      </div>

      {dirty && (
        <p role="status" className="text-xs text-warning">
          Unsaved journal edits · Save or discard them in Revision before
          switching handles or accounts.
        </p>
      )}
      {error && (
        <ErrorState message={error} onRetry={() => location.reload()} />
      )}

      {/* Optional Guest Data Import Banner */}
      {user &&
        guest &&
        !imported &&
        (Object.keys(guest.notes).length > 0 || guest.sessions.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/30 bg-accent-soft px-4 py-3 text-xs text-fg">
            <span>
              Import local notes and sessions for{" "}
              <span className="font-mono font-medium">{h}</span>? Existing cloud
              entries win. The local copy stays on this device.
            </span>
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => void write(guest, true)}
            >
              Import guest data
            </Button>
          </div>
        )}

      <fieldset disabled={busy} className="min-w-0 border-0 p-0 m-0 space-y-4">
        {section === "today" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>
                  {nextSession
                    ? nextSession.state + " session"
                    : "Next practice"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted">
                  {nextSession
                    ? nextSession.settings.mode +
                      " · " +
                      nextSession.items.filter((i) => i.done).length +
                      " of " +
                      nextSession.items.length +
                      " complete · " +
                      nextSession.settings.minutes +
                      " min budget"
                    : "Build a set from your public history and saved practice feedback."}
                </p>
                <Button variant="primary" onClick={() => openPlan(nextSession)}>
                  <Play className="h-4 w-4" />
                  {nextSession?.state === "Active"
                    ? "Resume session"
                    : nextSession
                      ? "Open planned session"
                      : "Plan practice"}
                </Button>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Revision queue</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted">
                  {notes.length
                    ? dueNotes.length +
                      " due now · " +
                      upcomingNotes.length +
                      " upcoming"
                    : "Save a practice problem to start your journal."}
                </p>
                <Button
                  onClick={() => {
                    setRevFilter(dueNotes.length ? "due" : "all");
                    navigate("/training/revision");
                  }}
                >
                  <CalendarClock className="h-4 w-4" />
                  {dueNotes.length ? "Review due problems" : "Open journal"}
                </Button>
              </CardContent>
            </Card>
          </div>
        ) : section === "progress" ? (
          <Card>
            <CardHeader>
              <CardTitle>Session history · {doc.sessions.length}</CardTitle>
            </CardHeader>
            <CardContent>
              {!doc.sessions.length ? (
                <EmptyState
                  title="No sessions saved yet"
                  description="Save a practice set to track its status and completed problems here."
                  action={
                    <Button onClick={() => openPlan()}>Plan practice</Button>
                  }
                />
              ) : (
                <ul className="divide-y divide-border">
                  {doc.sessions.map((s) => (
                    <li
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 font-medium">
                          {s.settings.mode}
                          <Badge variant={sessionBadgeVariant(s.state)}>
                            {s.state}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted">
                          {new Date(s.created).toLocaleString(undefined, {
                            timeZone: zone,
                          })}{" "}
                          · {s.items.filter((i) => i.done).length} /{" "}
                          {s.items.length} complete
                        </p>
                      </div>
                      <Button size="sm" onClick={() => openPlan(s)}>
                        Open session
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        ) : section === "revision" ? (
          <>
            {/* Revision Summary & Filter Strip */}
            <Card>
              <CardHeader className="flex-wrap">
                <div>
                  <CardTitle>
                    Spaced repetition queue · {dueNotes.length} due today
                  </CardTitle>
                  <CardDescription>
                    Success advances the next review in 1, 3, 7, 14, then 30
                    days. A miss resets the interval and keeps the problem due.
                  </CardDescription>
                </div>
                <div
                  className="inline-flex flex-wrap rounded-md border border-border bg-surface p-0.5 text-[11px]"
                  role="group"
                  aria-label="Filter revision queue"
                >
                  {(
                    [
                      ["all", `All (${notes.length})`],
                      ["due", `Due now (${dueNotes.length})`],
                      ["upcoming", `Upcoming (${upcomingNotes.length})`],
                      ["reviewed", `Reviewed (${reviewedNotes.length})`],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setRevFilter(k)}
                      className={cn(
                        "rounded-[4px] px-2 py-0.5 font-medium transition-colors cursor-pointer",
                        revFilter === k
                          ? "bg-card text-fg shadow-2xs"
                          : "text-muted hover:text-fg",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </CardHeader>
            </Card>

            {!notes.length ? (
              <EmptyState
                title="No saved problems in revision yet"
                description="Save a problem from Practice or mark a session item solved to start tracking mistakes and spaced-repetition reviews."
              />
            ) : !visibleNotes.length ? (
              <EmptyState
                title="No problems in this view"
                description="Switch to another revision filter to inspect scheduled or completed problems."
                action={
                  <Button size="sm" onClick={() => setRevFilter("all")}>
                    Show all ({notes.length})
                  </Button>
                }
              />
            ) : (
              <div className="space-y-3">
                {visibleNotes.map((n) => (
                  <Journal
                    key={id(n.p)}
                    note={n}
                    draft={drafts[id(n.p)] ?? n.note}
                    edit={(value) =>
                      setDrafts((old) => ({ ...old, [id(n.p)]: value }))
                    }
                    zone={zone}
                    now={now}
                    save={(next) => {
                      const saved = { ...doc.notes };
                      if (next) saved[id(n.p)] = next;
                      else delete saved[id(n.p)];
                      return write({ ...doc, notes: saved });
                    }}
                  />
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            {/* Saved / Active Training Session */}
            {plan && (
              <Card>
                <CardHeader className="flex-wrap">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>My sessions</CardTitle>
                    <Badge variant={sessionBadgeVariant(plan.state)}>
                      {plan.state}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {plan.settings.mode}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Saved sessions"
                      value={plan.id}
                      onChange={(e) => select(e.target.value)}
                      className="h-8 max-w-full rounded-md border border-border bg-card-elevated px-2.5 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
                    >
                      {doc.sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {new Date(s.created).toLocaleString(undefined, {
                            timeZone: zone,
                          })}{" "}
                          · {s.settings.mode} · {s.state}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setConfirmDeleteOpen(true)}
                      className="text-muted hover:text-negative"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete session
                    </Button>
                  </div>
                </CardHeader>

                <CardContent>
                  <Session
                    key={plan.id}
                    value={plan}
                    update={update}
                    evidence={ready ? evidence : undefined}
                  />
                </CardContent>

                {/* Accessible Radix confirmation dialog replacing window.confirm */}
                <Dialog
                  open={confirmDeleteOpen}
                  onOpenChange={setConfirmDeleteOpen}
                >
                  <DialogContent aria-label="Confirm session deletion">
                    <DialogHeader>
                      <div className="flex items-center gap-2 text-xs font-medium text-negative">
                        <AlertTriangle className="h-4 w-4" />
                        <span>Delete training session</span>
                      </div>
                      <DialogTitle>Delete this training session?</DialogTitle>
                      <DialogDescription>
                        This removes the session from your workspace history.
                        Any saved problems and mistake journal notes will remain
                        intact.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="mt-5 flex items-center justify-end gap-2">
                      <Button
                        size="sm"
                        variant="default"
                        onClick={() => setConfirmDeleteOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          setConfirmDeleteOpen(false);
                          void write({
                            ...doc,
                            sessions: doc.sessions.filter(
                              (s) => s.id !== plan.id,
                            ),
                          });
                        }}
                      >
                        Confirm delete
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
              </Card>
            )}

            {/* Practice Session Builder */}
            {ready ? (
              <Generator
                key={location.search}
                h={h}
                doc={doc}
                save={write}
                select={select}
              />
            ) : (
              <EmptyState
                title="Session generation requires a complete public history"
                description="Wait for synchronization to finish so solved problems and skill evidence can calibrate recommendations."
              />
            )}
          </>
        )}
      </fieldset>
    </div>
  );
}

function Session({
  value: s,
  update,
  evidence,
}: {
  value: Plan;
  update: (s: Plan) => Promise<void>;
  evidence?: Evidence;
}) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (s.state !== "Active") return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [s.state]);

  const closed = !!s.ended;
  const items = s.items;
  function candidate(item: Plan["items"][number]) {
    const accepted = evidence?.[id(item.p)];
    if (closed || s.state !== "Active" || item.done || !s.started || !accepted)
      return;
    // A repeat solve can have a lifetime first OK before this session.
    const [first, latest] = accepted;
    if (first > s.started) return first;
    if (latest > s.started) return latest;
  }
  const done = items.filter((i) => i.done).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;
  const elapsed = s.started
    ? Math.max(0, Math.floor(((s.ended ?? now) - s.started) / 1000))
    : 0;

  function patch(index: number, change: Partial<Plan["items"][number]>) {
    return update({
      ...s,
      items: s.items.map((item, i) =>
        i === index ? { ...item, ...change } : item,
      ),
    });
  }

  return (
    <div className="space-y-4">
      {/* Progress Bar & Elapsed Timer */}
      <div className="space-y-2 rounded-md border border-border bg-surface/50 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono font-semibold text-fg">
            {done} / {items.length} complete
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono text-muted">
            <ClockIcon className="h-3.5 w-3.5" />
            {Math.floor(elapsed / 60)}m {elapsed % 60}s elapsed ·{" "}
            {s.settings.minutes} min budget
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-border">
          <div
            className="h-full rounded-full bg-accent transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="text-[11px] text-muted">
          Elapsed time includes breaks. A public acceptance does not prove who
          solved a problem or whether they used help. Confirm only your own
          work.
        </p>
      </div>

      {/* Session Problem List */}
      <div className="divide-y divide-border overflow-hidden rounded-md border border-border">
        {items.map((item, i) => (
          <div
            key={id(item.p)}
            className="flex flex-wrap items-center justify-between gap-3 bg-card px-3.5 py-3"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="accent" className="font-mono text-[10px]">
                  {item.role}
                </Badge>
                <RatingPill rating={item.p.rating} />
                {(evidence?.[id(item.p)]?.[0] ?? Infinity) <= s.created && (
                  <Badge variant="outline">Previously solved</Badge>
                )}
              </div>
              <div className="text-sm">
                <ProblemLink p={item.p} showExternal />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {candidate(item) && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  Public AC detected
                  <Button
                    size="xs"
                    onClick={() =>
                      void patch(i, {
                        done: candidate(item),
                        method: "Public AC",
                      })
                    }
                  >
                    Confirm my solve
                  </Button>
                </div>
              )}
              {item.done ? (
                <Badge
                  variant={item.method === "Editorial" ? "warning" : "positive"}
                >
                  {item.method}
                </Badge>
              ) : !closed && s.started ? (
                <>
                  <Button
                    size="xs"
                    variant="default"
                    onClick={() =>
                      void patch(i, { done: Date.now(), method: "Manual" })
                    }
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-positive" />
                    Mark solved
                  </Button>
                  <Button
                    size="xs"
                    variant="default"
                    onClick={() =>
                      void patch(i, { done: Date.now(), method: "Editorial" })
                    }
                  >
                    <BookOpen className="h-3.5 w-3.5 text-warning" />
                    Used editorial
                  </Button>
                </>
              ) : null}

              {!closed && (
                <select
                  aria-label={"Difficulty feedback " + (i + 1)}
                  value={item.feedback ?? ""}
                  onChange={(e) =>
                    void patch(i, {
                      feedback: e.target.value as typeof item.feedback,
                    })
                  }
                  className="h-7 rounded-md border border-border bg-card-elevated px-2 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
                >
                  <option value="" disabled>
                    Feedback
                  </option>
                  <option value="Hard">Hard</option>
                  <option value="Right">Right</option>
                  <option value="Easy">Easy</option>
                </select>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Session Lifecycle Controls */}
      {!closed && (
        <div className="flex flex-wrap items-center gap-2">
          {!s.started ? (
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                void update({
                  ...s,
                  items,
                  started: Date.now(),
                  state: "Active",
                })
              }
            >
              <Play className="h-3.5 w-3.5" />
              Start practice
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                void update({
                  ...s,
                  items,
                  ended: Date.now(),
                  state: "Completed",
                })
              }
            >
              <Check className="h-3.5 w-3.5" />
              Finish session
            </Button>
          )}
          <Button
            size="sm"
            variant="default"
            onClick={() =>
              void update({
                ...s,
                items,
                ended: Date.now(),
                state: "Abandoned",
              })
            }
          >
            Abandon
          </Button>
        </div>
      )}
    </div>
  );
}

function Generator({
  h,
  doc,
  save,
  select,
}: {
  h: string;
  doc: Workspace;
  save: (d: Workspace) => Promise<void>;
  select: (id: string) => void;
}) {
  const drill = drillOptions(location.search);
  const [options, configure] = useState<Options>({
    ...defaults,
    ...doc.settings,
    ...(drill.topic ? { mode: "Balanced" as const } : {}),
    ...drill,
  });
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [result, show] = useState<Result>();
  const [message, tell] = useState("");
  const [reveal, toggle] = useState(false);
  const [revealedItems, setRevealedItems] = useState<Record<string, boolean>>(
    {},
  );
  const [loading, setLoading] = useState(false);

  function change(fields: Partial<Options>) {
    request.current?.abort();
    setLoading(false);
    configure({ ...options, ...fields });
    show(undefined);
    tell("");
  }

  async function generate(overrideOptions?: Options) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const activeOptions = overrideOptions ?? options;
    setLoading(true);
    tell("");
    show(undefined);
    toggle(false);
    setRevealedItems({});
    try {
      const { exclusions, feedbackProfile, legacyFeedback } =
        buildPracticeSignals(doc);
      const res = await fetch("/api/" + h + "/practice", {
        method: "POST",
        signal: controller.signal,
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          options: activeOptions,
          feedback: legacyFeedback,
          feedbackProfile,
          exclusions,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      if (!controller.signal.aborted) show(data);
    } catch (e) {
      if (!controller.signal.aborted) tell((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function applyRecovery(patch: Partial<Options>) {
    const next = { ...options, ...patch };
    configure(next);
    void generate(next);
  }

  function plan() {
    if (!result) return;
    const s: Plan = {
      id: crypto.randomUUID(),
      created: Date.now(),
      state: "Planned",
      items: result.items.map((i) => ({ p: i.p as Note["p"], role: i.role })),
      settings: options,
    };
    select(s.id);
    void save({ ...doc, settings: options, sessions: [s, ...doc.sessions] });
    show(undefined);
  }

  const diag = result?.diagnostics;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Build a practice session</CardTitle>
            <CardDescription>
              {descriptions[modes.indexOf(options.mode)]}
            </CardDescription>
          </div>
          <Badge variant="outline" className="font-mono text-[10px]">
            Adaptive · spoiler-safe
          </Badge>
        </CardHeader>

        <CardContent className="space-y-4">
          <fieldset
            disabled={loading}
            className="min-w-0 border-0 p-0 m-0 space-y-4"
          >
            {/* Mode Selector */}
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="Practice mode"
            >
              {modes.map((m) => {
                const active = options.mode === m;
                return (
                  <Button
                    key={m}
                    size="sm"
                    variant={active ? "primary" : "default"}
                    aria-pressed={active}
                    onClick={() => change({ mode: m })}
                  >
                    {m}
                  </Button>
                );
              })}
            </div>

            {/* Configuration Grid */}
            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              onSubmit={(e) => {
                e.preventDefault();
                void generate();
              }}
            >
              {(
                [
                  ["target", "Rating goal", 0, 5000],
                  ["min", "Min difficulty", 0, 5000],
                  ["max", "Max difficulty", 800, 5000],
                  ["count", "Problems", 1, 12],
                  ["minutes", "Minutes", 10, 600],
                ] as const
              ).map(([k, label, min, max]) => (
                <label key={k} className="space-y-1 text-xs text-muted">
                  <span className="block font-medium text-fg-secondary">
                    {label}
                  </span>
                  <Input
                    type="number"
                    min={min}
                    max={max}
                    value={options[k] || ""}
                    placeholder="Auto"
                    required={min > 0}
                    onChange={(e) => change({ [k]: Number(e.target.value) })}
                    className="h-8 font-mono text-xs"
                  />
                </label>
              ))}

              <label className="space-y-1 text-xs text-muted">
                <span className="block font-medium text-fg-secondary">
                  Preferred topic
                </span>
                <Input
                  placeholder="Any tag"
                  maxLength={60}
                  value={options.topic}
                  onChange={(e) =>
                    change({ topic: e.target.value.toLowerCase() })
                  }
                  className="h-8 font-mono text-xs"
                />
              </label>

              <label className="flex items-center gap-2 self-end pb-1.5 text-xs font-medium text-fg cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.fresh}
                  onChange={(e) => change({ fresh: e.target.checked })}
                  className="h-4 w-4 rounded border-border accent-[var(--accent-solid)]"
                />
                <span>Fresh only</span>
              </label>

              <div className="flex items-end">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={options.min > options.max}
                  className="w-full"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {loading ? "Generating…" : "Generate session"}
                </Button>
              </div>
            </form>

            {options.min > options.max && (
              <p role="alert" className="text-xs text-negative">
                Minimum must not exceed maximum.
              </p>
            )}
          </fieldset>

          <p className="text-[11px] text-muted">
            Auto uses public rating, V2 skill assessment, and prior session
            feedback (never stacking global and topic shifts). Budget allows one
            slot per 20 minutes (10 for Speed). Explicit filters are never
            relaxed silently.
          </p>

          {message && <ErrorState message={message} />}
        </CardContent>
      </Card>

      {/* Generated Session Preview */}
      {result && (
        <Card>
          <CardHeader className="flex-wrap">
            <div>
              <CardTitle>
                Generated recommendations ({result.items.length})
              </CardTitle>
              <CardDescription>
                Tags stay hidden until you explicitly reveal them.
              </CardDescription>
            </div>
            {result.items.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="default"
                  onClick={() => toggle((v) => !v)}
                >
                  {reveal ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  {reveal ? "Hide tags" : "Reveal tags & evidence"}
                </Button>
                <Button size="sm" variant="primary" onClick={plan}>
                  <Save className="h-3.5 w-3.5" />
                  Save session
                </Button>
              </div>
            )}
          </CardHeader>

          <CardContent className="space-y-3">
            {!result.catalog && (
              <div className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-fg">
                Catalog unavailable. Only previously seen attempts can appear.
              </div>
            )}

            {result.fallbackApplied && (
              <div className="rounded-md border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-fg">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-accent">
                  Tier {result.fallbackApplied.tier} ·{" "}
                  {result.fallbackApplied.label}
                </span>
                <span className="mx-1.5 text-muted">—</span>
                <span>{result.fallbackApplied.reason}</span>
              </div>
            )}

            {result.items.length > 0 && result.items.length < options.count && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface/60 px-3 py-2 text-xs text-muted">
                <span>
                  {diag?.explanation ||
                    `Found ${result.items.length} of ${options.count} within your filters and time budget.`}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {diag?.suggestedActions.map((act) => (
                    <Button
                      key={act.label}
                      size="xs"
                      onClick={() => applyRecovery(act.patch)}
                    >
                      {act.label}
                    </Button>
                  ))}
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => change(defaults)}
                  >
                    Reset filters
                  </Button>
                </div>
              </div>
            )}

            {!result.items.length ? (
              <div className="space-y-3">
                <EmptyState
                  title="No matching problems found"
                  description={
                    diag?.explanation ||
                    "Try widening your difficulty range, switching mode, or unchecking Fresh only."
                  }
                  action={
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {diag?.suggestedActions.map((act) => (
                        <Button
                          key={act.label}
                          size="sm"
                          variant="primary"
                          onClick={() => applyRecovery(act.patch)}
                        >
                          {act.label}
                        </Button>
                      ))}
                      <Button
                        size="sm"
                        variant="default"
                        onClick={() => change(defaults)}
                      >
                        Reset filters
                      </Button>
                    </div>
                  }
                />
                {diag && (
                  <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-md border border-border bg-surface/40 px-3 py-2 font-mono text-[11px] text-muted">
                    <span>Pool {diag.poolSize}</span>
                    <span>·</span>
                    <span>Unsolved {diag.afterCompletionExclusion}</span>
                    <span>·</span>
                    <span>Topic {diag.afterTopicFilter}</span>
                    <span>·</span>
                    <span>Range {diag.afterRangeFilter}</span>
                    <span>·</span>
                    <span>Mode {diag.afterModeEligibility}</span>
                    <span>·</span>
                    <span>Time slots {diag.timeBudgetSlots}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="divide-y divide-border overflow-hidden rounded-md border border-border">
                {result.items.map((item, idx) => {
                  const { p, role } = item;
                  const pid = id(p);
                  const isSaved = !!doc.notes[pid];
                  const itemRevealed = reveal || !!revealedItems[pid];
                  const displaySummary = item.publicSummary ?? item.summary;
                  const displayTags = item.spoiler?.tags ?? p.tags;
                  const displayWhy = item.spoiler?.rationale ?? item.why;
                  const showTierBadge =
                    Boolean(item.tierLabel) && item.tierLabel !== role;
                  return (
                    <div
                      key={pid}
                      className="flex flex-wrap items-center justify-between gap-3 bg-card px-4 py-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant="accent"
                            className="font-mono text-[10px]"
                          >
                            {role}
                          </Badge>
                          <RatingPill rating={p.rating} />
                          {showTierBadge && (
                            <Badge
                              variant="outline"
                              className="font-mono text-[10px]"
                            >
                              {item.tierLabel}
                            </Badge>
                          )}
                        </div>
                        <div className="text-sm">
                          <ProblemLink p={p} showExternal />
                        </div>
                        <p className="text-xs text-muted">{displaySummary}</p>
                        {itemRevealed && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs text-muted">
                            <span className="font-mono text-[11px] text-fg-secondary">
                              {displayTags.join(", ")}
                            </span>
                            <span>·</span>
                            <span>{displayWhy}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {!reveal && (
                          <Button
                            size="xs"
                            variant="ghost"
                            aria-label={
                              itemRevealed
                                ? `Hide tags for problem ${idx + 1}`
                                : `Reveal tags for problem ${idx + 1}`
                            }
                            onClick={() =>
                              setRevealedItems((prev) => ({
                                ...prev,
                                [pid]: !prev[pid],
                              }))
                            }
                          >
                            {itemRevealed ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant={isSaved ? "secondary" : "default"}
                          disabled={isSaved}
                          onClick={() =>
                            void save({
                              ...doc,
                              notes: { ...doc.notes, [pid]: noteFor(p) },
                            })
                          }
                        >
                          {isSaved ? (
                            <>
                              <BookmarkCheck className="h-3.5 w-3.5 text-positive" />
                              Saved
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="h-3.5 w-3.5" />+ Save
                            </>
                          )}
                        </Button>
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
  );
}

function Journal({
  draft,
  edit,
  note: n,
  save,
  zone,
  now,
}: {
  draft: string;
  edit: (value: string) => void;
  note: Note;
  save: (value: Note | null) => Promise<void>;
  zone: string;
  now: number;
}) {
  const [showHistory, setShowHistory] = useState(false);

  const isDue = n.due <= now;
  const dirty = draft !== n.note;

  function revise(ok: boolean) {
    const at = Date.now();
    return save({
      ...n,
      note: draft,
      stage: ok ? n.stage + 1 : 0,
      due: ok ? at + 86400000 * ([1, 3, 7, 14][n.stage] ?? 30) : 0,
      reviews: [{ at, ok }, ...(n.reviews ?? [])].slice(0, 500),
    });
  }

  return (
    <Card>
      <CardHeader className="flex-wrap">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ProblemLink p={n.p} showExternal className="text-sm" />
            <RatingPill rating={n.p.rating} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <Badge
              variant={isDue ? "warning" : "positive"}
              className="font-mono text-[10px]"
            >
              <CalendarClock className="h-3 w-3" />
              {n.due && !isDue
                ? `Review ${calendar(zone)(n.due / 1000)}`
                : "Due now"}
            </Badge>
            <span className="font-mono text-[11px]">
              {n.stage} consecutive success{n.stage === 1 ? "" : "es"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Mistake category"
            value={n.mistake}
            onChange={(e) => void save({ ...n, mistake: e.target.value })}
            className="h-8 rounded-md border border-border bg-card-elevated px-2.5 text-xs text-fg focus-visible:border-accent focus-visible:outline-none cursor-pointer"
          >
            {[
              ...new Set([
                n.mistake,
                "Unclassified",
                "Missed observation",
                "Incorrect algorithm",
                "Implementation bug",
                "Edge case",
                "Complexity",
                "Math",
                "Misread statement",
                "Time management",
                "Other",
              ]),
            ].map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface/60 px-2.5 py-1.5 text-xs text-fg cursor-pointer">
            <input
              type="checkbox"
              checked={n.assisted}
              onChange={(e) => void save({ ...n, assisted: e.target.checked })}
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

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="xs"
              variant="default"
              disabled={!dirty}
              onClick={() => void save({ ...n, note: draft })}
            >
              <Save className="h-3 w-3" />
              Save note
            </Button>
            {dirty && (
              <Button size="xs" variant="ghost" onClick={() => edit(n.note)}>
                Discard edit
              </Button>
            )}
            <Button
              size="xs"
              variant="primary"
              onClick={() => void revise(true)}
            >
              <Check className="h-3 w-3" />
              {n.stage ? "Reviewed" : "Complete"}
            </Button>
            <Button
              size="xs"
              variant="default"
              onClick={() => void revise(false)}
            >
              <RotateCcw className="h-3 w-3" />
              Missed · reset
            </Button>
            <Button
              size="xs"
              variant="default"
              onClick={() => void save({ ...n, due: Date.now() + 86400000 })}
            >
              In 24 hours
            </Button>
          </div>

          <div className="flex items-center gap-2">
            {(n.reviews?.length ?? 0) > 0 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => setShowHistory((v) => !v)}
                aria-expanded={showHistory}
              >
                Review history ({n.reviews?.length ?? 0})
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
              onClick={() => void save(null)}
              className="text-muted hover:text-negative"
            >
              <Trash2 className="h-3 w-3" />
              Remove
            </Button>
          </div>
        </div>

        {showHistory && (n.reviews?.length ?? 0) > 0 && (
          <div className="divide-y divide-border/60 rounded-md border border-border bg-surface/40 px-3 py-1.5 text-xs">
            {n.reviews!.map((r) => (
              <div
                key={r.at}
                className="flex items-center justify-between gap-2 py-1.5 font-mono text-[11px]"
              >
                <span className="text-muted">
                  {new Date(r.at).toLocaleString(undefined, { timeZone: zone })}
                </span>
                <Badge variant={r.ok ? "positive" : "negative"}>
                  {r.ok ? "Success" : "Missed"}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
