import { useState } from "react";
import { modes } from "./modes";
import { Link, Wait } from "./Dashboard";
import { useData } from "./data";
import type { Problem } from "../server/cf";
import type { recommend } from "../server/analytics";
type Note = {
  p: Problem;
  note: string;
  mistake: string;
  assisted: boolean;
  stage: number;
  due: number;
};
const id = (p: Problem) => p.contestId + "/" + p.index;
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
  const storage = "cf-plan:" + h.toLowerCase();
  const [notes, set] = useState<Record<string, Note>>(() =>
    JSON.parse(localStorage.getItem(storage) ?? "{}"),
  );
  const [mode, choose] = useState<(typeof modes)[number]>("Balanced");
  const { data, error } = useData<{
    items: ReturnType<typeof recommend>;
    catalog: number;
  }>(
    h + "/practice?mode=" + encodeURIComponent(mode),
    version,
    ready && !revision,
  );
  function change(p: Problem, fields: Partial<Note> | null) {
    const all = { ...notes };
    if (fields) all[id(p)] = { ...notes[id(p)], ...fields };
    else delete all[id(p)];
    localStorage.setItem(storage, JSON.stringify(all));
    set(all);
  }
  const plan = Object.values(notes).sort((a, b) => a.due - b.due);
  const now = new Date().getTime();
  return (
    <>
      <p>
        Saved problems, completion and notes are local to this browser. Anyone
        using it can read them. Clearing site data removes them.
      </p>
      {!revision ? (
        <>
          <div className="filters">
            {modes.map((m) => (
              <button
                className={mode === m ? "primary" : ""}
                key={m}
                onClick={() => choose(m)}
              >
                {m}
              </button>
            ))}
          </div>
          <p>
            <a className="accent" href={"/u/" + h + "/revision"}>
              Open saved queue ({plan.length}) →
            </a>
          </p>
          {!ready ? (
            "Waiting for complete history."
          ) : !data ? (
            <Wait error={error} />
          ) : (
            <>
              {!data.catalog && (
                <p>Catalog unavailable. Only previous attempts can appear.</p>
              )}
              {!data.items.length && (
                <article>No eligible problems. Try a different mode.</article>
              )}
              {data.items.map(({ p, why }) => (
                <article className="task" key={id(p)}>
                  <div>
                    <Link p={p} />
                    <p>
                      {p.rating ?? "Unrated"} · {p.tags.join(", ")}
                    </p>
                    <small>{why}</small>
                  </div>
                  <button
                    disabled={!!notes[id(p)]}
                    onClick={() =>
                      change(p, {
                        p,
                        mistake: "Unclassified",
                        assisted: false,
                        note: "",
                        stage: 0,
                        due: 0,
                      })
                    }
                  >
                    {notes[id(p)] ? "Saved" : "+ Save"}
                  </button>
                </article>
              ))}
            </>
          )}
        </>
      ) : (
        <>
          <h3>Today · {plan.filter((n) => n.due <= now).length} due</h3>
          <p>
            Complete a problem to review it in 1, 3, 7, 14 and then 30 days.
            Reset after a miss.
          </p>
          {!plan.length && (
            <article>Save problems from Practice to start your plan.</article>
          )}
          {plan.map(({ p, due, stage, mistake, note, assisted }) => (
            <article key={id(p)}>
              <Link p={p} />
              <p>
                {stage
                  ? "Completed · Review " + new Date(due).toLocaleDateString()
                  : "In queue"}{" "}
                {due <= now && "· Due today"}
              </p>
              <div className="filters">
                <select
                  aria-label="Mistake category"
                  value={mistake}
                  onChange={(e) => change(p, { mistake: e.target.value })}
                >
                  {[
                    "Unclassified",
                    "Algorithm",
                    "Implementation",
                    "Edge case",
                    "Time management",
                    "Complexity",
                  ].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
                <label>
                  <input
                    type="checkbox"
                    checked={assisted}
                    onChange={(e) => change(p, { assisted: e.target.checked })}
                  />{" "}
                  Used editorial
                </label>
              </div>
              <textarea
                aria-label="Mistake journal"
                value={note}
                placeholder="What will you check next time?"
                onChange={(e) => change(p, { note: e.target.value })}
              />
              <div className="filters">
                <button
                  className="primary"
                  onClick={() =>
                    change(p, {
                      stage: stage + 1,
                      due: now + 86400000 * ([1, 3, 7, 14][stage] ?? 30),
                    })
                  }
                >
                  {stage ? "Reviewed" : "Complete"}
                </button>
                <button onClick={() => change(p, { stage: 0, due: 0 })}>
                  Reset
                </button>
                <button onClick={() => change(p, null)}>Remove</button>
              </div>
            </article>
          ))}
        </>
      )}
    </>
  );
}
