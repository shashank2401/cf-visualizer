import { useState, useEffect, useContext } from "react";
import { modes } from "./modes";
import { Link, Wait } from "./Dashboard";
import { useData } from "./data";
import { Identity, Clock, privateRequest } from "./Account";
import { calendar, shift } from "./calendar";
import { workspace, type Workspace, type Options } from "../server/workspace";
import type { Problem } from "../server/cf";
import type { recommend } from "../server/analytics";
type Plan = Workspace["sessions"][number];
type Note = Workspace["notes"][string];
type Snapshot = { version: number; document: Workspace };
type Evidence = Record<string, [number, number]>;
type Result = { items: ReturnType<typeof recommend>; catalog: number };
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
  "Mix familiar difficulty with a harder finish.",
  "Focus on topics below the reference with enough evidence.",
  "Raise the reference difficulty by 200.",
  "Shorter implementation drills around 200 below baseline.",
  "Return to unsolved attempts.",
  "Revisit unresolved official contest attempts.",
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
export default function Training({
  h,
  revision,
  ready,
  version,
}: {
  h: string;
  revision: boolean;
  ready: boolean;
  version: string;
}) {
  const identity = useContext(Identity);
  if (!identity)
    return (
      <p>
        Checking workspace access…{" "}
        <button onClick={() => location.reload()}>Retry</button>
      </p>
    );
  return (
    <WorkspaceView
      key={h}
      h={h}
      revision={revision}
      ready={ready}
      version={version}
    />
  );
}
function WorkspaceView({
  h,
  revision,
  ready,
  version,
}: {
  h: string;
  revision: boolean;
  ready: boolean;
  version: string;
}) {
  const { user } = useContext(Identity)!;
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
  const endpoint = "workspace/" + h;
  const { data: evidence } = useData<Evidence>(
    h + "/acceptances",
    version,
    ready,
  );
  useEffect(() => {
    if (!user) return;
    let live = true;
    privateRequest<Snapshot>(user, endpoint)
      .then((s) => {
        if (live) set(s);
      })
      .catch((e) => fail(e.message));
    return () => {
      live = false;
    };
  }, [user, endpoint]);
  async function write(document: Workspace, importGuest = false) {
    if (!snapshot || busy) return;
    lock(true);
    fail("");
    try {
      if (user)
        set(
          await privateRequest<Snapshot>(user, endpoint, "PUT", {
            document,
            version: snapshot.version,
            importGuest,
          }),
        );
      else {
        if (!workspace.safeParse(document).success)
          throw Error(
            "Cannot save this workspace. Check the limits of 150 sessions, 500 saved problems and 4,000 characters per note.",
          );
        localStorage.setItem(storage, JSON.stringify(document));
        set({ document, version: snapshot.version + 1 });
      }
      if (importGuest) mark(true);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  if (!guest && !user)
    return (
      <p role="alert">
        Unable to read guest data. Check site storage or back up the saved data
        before clearing it. No local data was changed.
      </p>
    );
  if (!snapshot)
    return error ? <Wait error={Error(error)} /> : <Wait error={null} />;
  const doc = snapshot.document;
  const plan = doc.sessions.find((s) => s.id === selected) ?? doc.sessions[0];
  const notes = Object.values(doc.notes).sort((a, b) => a.due - b.due);
  const now = Date.now();
  const week = shift(day(now / 1000), -6);
  const recent = doc.sessions
    .flatMap((s) => s.items)
    .filter((i) => i.done && day(i.done / 1000) >= week);
  function update(s: Plan) {
    const all = doc.sessions.map((x) => (x.id === s.id ? s : x));
    const saved = { ...doc.notes };
    for (const item of s.items) {
      const k = id(item.p);
      if (item.done && !saved[k])
        saved[k] = {
          ...noteFor(item.p),
          assisted: item.method === "Editorial",
          stage: 1,
          due: item.done + 86400000,
        };
      if (item.method === "Editorial")
        saved[k] = { ...saved[k], assisted: true };
    }
    return write({ ...doc, notes: saved, sessions: all });
  }
  return (
    <>
      <div className="workspace">
        <div>
          <h3>
            {user ? "Private workspace" : "Guest workspace"} · {h}
          </h3>
          <small>
            {user
              ? "Saved to your account. Public activity belongs to this unverified handle."
              : "Saved only in this browser. Other users of this browser can read it."}
          </small>
        </div>
        <div>
          <b>{recent.length} completed</b> ·{" "}
          {recent.filter((i) => i.method === "Editorial").length} assisted{" "}
          <small> / last 7 days</small>
        </div>
      </div>
      {error && (
        <p className="notice" role="alert">
          {error} <button onClick={() => location.reload()}>Reload</button>
        </p>
      )}
      {user &&
        guest &&
        !imported &&
        (Object.keys(guest.notes).length > 0 || guest.sessions.length > 0) && (
          <p className="notice">
            Import local notes and sessions for {h}? Existing cloud entries win.
            The local copy stays on this device.{" "}
            <button disabled={busy} onClick={() => write(guest, true)}>
              Import guest data
            </button>
          </p>
        )}
      <fieldset disabled={busy}>
        {revision ? (
          <>
            <h3>
              Due today · {notes.filter((n) => n.due <= now).length} of{" "}
              {notes.length}
            </h3>
            <p>
              Success schedules the next review in 1, 3, 7, 14, then 30 days. A
              miss resets the interval and keeps the problem due.
            </p>
            {!notes.length && (
              <article>Save a problem from Practice to begin.</article>
            )}
            {notes.map((n) => (
              <Journal
                key={id(n.p)}
                note={n}
                zone={zone}
                save={(next) => {
                  const saved = { ...doc.notes };
                  if (next) saved[id(n.p)] = next;
                  else delete saved[id(n.p)];
                  return write({ ...doc, notes: saved });
                }}
              />
            ))}
          </>
        ) : (
          <>
            {plan && (
              <article>
                <div className="title">
                  <h3>My sessions</h3>
                  <select
                    aria-label="Saved sessions"
                    value={plan.id}
                    onChange={(e) => select(e.target.value)}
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
                </div>
                <Session
                  key={plan.id}
                  value={plan}
                  update={update}
                  evidence={evidence}
                />
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        "Delete this training session? Saved notes will remain.",
                      )
                    )
                      void write({
                        ...doc,
                        sessions: doc.sessions.filter((s) => s.id !== plan.id),
                      });
                  }}
                >
                  Delete session
                </button>
              </article>
            )}
            {ready ? (
              <Generator h={h} doc={doc} save={write} select={select} />
            ) : (
              <p>Session generation requires a complete public history.</p>
            )}
          </>
        )}
      </fieldset>
    </>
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
  const items = s.items.map((item) => {
    const ac = evidence?.[id(item.p)];
    return !closed && !item.done && ac && ac[0] > s.created
      ? { ...item, method: "Public AC" as const, done: ac[0] }
      : item;
  });
  const detected = items.some((item, i) => item !== s.items[i]);
  const done = items.filter((i) => i.done).length;
  const elapsed = s.started
    ? Math.max(0, Math.floor(((s.ended ?? now) - s.started) / 1000))
    : 0;
  function patch(index: number, change: Partial<Plan["items"][number]>) {
    return update({
      ...s,
      items: items.map((item, i) =>
        i === index ? { ...item, ...change } : item,
      ),
    });
  }
  return (
    <>
      <div className="filters">
        <b>
          {done} / {items.length} complete
        </b>
        <progress max={items.length} value={done} />
        <span>
          {Math.floor(elapsed / 60)}m {elapsed % 60}s elapsed ·{" "}
          {s.settings.minutes} min budget
        </span>
      </div>
      <small>
        Elapsed session time includes breaks. Public AC means a first public
        acceptance after assignment. It cannot verify ownership or independent
        work.
      </small>
      {detected && (
        <p>
          <button onClick={() => update({ ...s, items })}>
            Save detected acceptances
          </button>
        </p>
      )}
      {items.map((item, i) => (
        <div className="assignment" key={id(item.p)}>
          <div>
            <small>
              {item.role} · {item.p.rating ?? "Unrated"}
            </small>
            <br />
            <Link p={item.p} />
          </div>
          {(evidence?.[id(item.p)]?.[0] ?? Infinity) <= s.created && (
            <span>Previously solved</span>
          )}
          {item.done ? (
            <b>{item.method}</b>
          ) : !closed && s.started ? (
            <>
              <button
                onClick={() => patch(i, { done: Date.now(), method: "Manual" })}
              >
                Mark solved
              </button>
              <button
                onClick={() =>
                  patch(i, { done: Date.now(), method: "Editorial" })
                }
              >
                Used editorial
              </button>
            </>
          ) : null}
          {!closed && (
            <select
              aria-label={"Difficulty feedback " + (i + 1)}
              value={item.feedback ?? ""}
              onChange={(e) =>
                patch(i, { feedback: e.target.value as typeof item.feedback })
              }
            >
              <option value="" disabled>
                Feedback
              </option>
              <option>Hard</option>
              <option>Right</option>
              <option>Easy</option>
            </select>
          )}
        </div>
      ))}
      {!closed && (
        <div className="filters">
          {!s.started ? (
            <button
              className="primary"
              onClick={() =>
                update({ ...s, items, started: Date.now(), state: "Active" })
              }
            >
              Start practice
            </button>
          ) : (
            <button
              className="primary"
              onClick={() =>
                update({ ...s, items, ended: Date.now(), state: "Completed" })
              }
            >
              Finish session
            </button>
          )}
          <button
            onClick={() =>
              update({ ...s, items, ended: Date.now(), state: "Abandoned" })
            }
          >
            Abandon
          </button>
        </div>
      )}
    </>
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
  const topic = new URLSearchParams(location.search).get("topic");
  const [options, configure] = useState({
    ...defaults,
    ...doc.settings,
    ...(location.search.includes("mode=Upsolve")
      ? { mode: "Upsolve" as const }
      : {}),
    ...(topic ? { topic, mode: "Balanced" as const } : {}),
  });
  const [result, show] = useState<Result>();
  const [message, tell] = useState("");
  const [reveal, toggle] = useState(false);
  const [loading, setLoading] = useState(false);
  function change(fields: Partial<Options>) {
    configure({ ...options, ...fields });
    show(undefined);
    tell("");
  }
  async function generate() {
    setLoading(true);
    tell("");
    show(undefined);
    toggle(false);
    const items = doc.sessions.flatMap((s) => s.items).slice(0, 200);
    const signals = items
      .slice(0, 12)
      .flatMap((i) =>
        i.feedback === "Hard" || i.method === "Editorial"
          ? [-1]
          : i.feedback === "Easy"
            ? [1]
            : i.feedback === "Right"
              ? [0]
              : [],
      );
    const reviews = Object.values(doc.notes)
      .flatMap((n) => n.reviews ?? [])
      .sort((a, b) => b.at - a.at)
      .slice(0, 5);
    for (const review of reviews) signals.push(review.ok ? 0.25 : -1);
    const feedback =
      signals.reduce((sum, x) => sum + x, 0) / Math.max(1, signals.length);
    try {
      const res = await fetch("/api/" + h + "/practice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          options,
          feedback,
          exposure: items.map((i) => id(i.p)),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      show(data);
    } catch (e) {
      tell((e as Error).message);
    } finally {
      setLoading(false);
    }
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
  return (
    <>
      <article>
        <h3>Build a practice session</h3>
        <fieldset disabled={loading}>
          <div className="filters">
            {modes.map((m) => (
              <button
                key={m}
                aria-pressed={options.mode === m}
                className={options.mode === m ? "primary" : ""}
                onClick={() => change({ mode: m })}
              >
                {m}
              </button>
            ))}
          </div>
          <p>{descriptions[modes.indexOf(options.mode)]}</p>
          <form
            className="builder"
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
              <label key={k}>
                {label}
                <input
                  type="number"
                  min={min}
                  max={max}
                  value={options[k] || ""}
                  placeholder="Auto"
                  required={min > 0}
                  onChange={(e) => change({ [k]: Number(e.target.value) })}
                />
              </label>
            ))}
            <label>
              Preferred topic
              <input
                placeholder="Any tag"
                maxLength={60}
                value={options.topic}
                onChange={(e) =>
                  change({ topic: e.target.value.toLowerCase() })
                }
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={options.fresh}
                onChange={(e) => change({ fresh: e.target.checked })}
              />{" "}
              Fresh only
            </label>
            <button className="primary" disabled={options.min > options.max}>
              {loading ? "Generating…" : "Generate session"}
            </button>
          </form>
          {options.min > options.max && (
            <p role="alert">Minimum must not exceed maximum.</p>
          )}
        </fieldset>
        <small>
          Auto uses public rating and recent solves. Budget allows one slot per
          20 minutes, or 10 for speed, with at least one slot. Timing is a
          planning estimate.
        </small>
        {message && <p role="alert">{message}</p>}
      </article>
      {result && (
        <>
          <div className="filters">
            {!!result.items.length && (
              <>
                <button className="primary" onClick={plan}>
                  Save session
                </button>
                <button onClick={() => toggle(!reveal)}>
                  {reveal ? "Hide tags" : "Reveal tags & evidence"}
                </button>
              </>
            )}
          </div>
          {!result.catalog && (
            <p>
              Catalog unavailable. Only previously seen attempts can appear.
            </p>
          )}
          {result.items.length < options.count && (
            <p className="notice">
              Found {result.items.length} of {options.count} within your filters
              and time budget. Widen the range, allow prior attempts or increase
              minutes.{" "}
              <button onClick={() => change(defaults)}>Reset filters</button>
            </p>
          )}
          {result.items.map(({ p, role, summary, why }) => (
            <article className="task" key={id(p)}>
              <div>
                <small>
                  {role} · {p.rating ?? "Unrated"}
                </small>
                <h3>
                  <Link p={p} />
                </h3>
                <p>{summary}</p>
                {reveal && (
                  <p>
                    {p.tags.join(", ")} · {why}
                  </p>
                )}
              </div>
              <button
                disabled={!!doc.notes[id(p)]}
                onClick={() =>
                  save({ ...doc, notes: { ...doc.notes, [id(p)]: noteFor(p) } })
                }
              >
                {doc.notes[id(p)] ? "Saved" : "+ Save"}
              </button>
            </article>
          ))}
        </>
      )}
    </>
  );
}
function Journal({
  note: n,
  save,
  zone,
}: {
  note: Note;
  save: (value: Note | null) => Promise<void>;
  zone: string;
}) {
  const [draft, edit] = useState(n.note);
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
    <article>
      <Link p={n.p} />
      <p>
        {n.due ? "Review " + calendar(zone)(n.due / 1000) : "Due now"} ·{" "}
        {n.stage} consecutive successes
      </p>
      <div className="filters">
        <select
          aria-label="Mistake category"
          value={n.mistake}
          onChange={(e) => save({ ...n, mistake: e.target.value })}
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
            <option key={m}>{m}</option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={n.assisted}
            onChange={(e) => save({ ...n, assisted: e.target.checked })}
          />{" "}
          Used editorial
        </label>
      </div>
      <textarea
        aria-label="Mistake journal"
        maxLength={4000}
        placeholder="What observation would help next time?"
        value={draft}
        onChange={(e) => edit(e.target.value)}
      />
      <div className="filters">
        <button
          disabled={draft === n.note}
          onClick={() => save({ ...n, note: draft })}
        >
          Save note
        </button>
        <button className="primary" onClick={() => revise(true)}>
          {n.stage ? "Reviewed" : "Complete"}
        </button>
        <button onClick={() => revise(false)}>Missed · reset</button>
        <button onClick={() => save({ ...n, due: Date.now() + 86400000 })}>
          In 24 hours
        </button>
        <button onClick={() => save(null)}>Remove</button>
      </div>
      <details>
        <summary>Review history ({n.reviews?.length ?? 0})</summary>
        {n.reviews?.map((r) => (
          <p key={r.at}>
            {new Date(r.at).toLocaleString(undefined, { timeZone: zone })} ·{" "}
            {r.ok ? "Success" : "Missed"}
          </p>
        ))}
      </details>
    </article>
  );
}
