import { IdentityProvider, AccountMenu } from "./Account";
import { createRoot } from "react-dom/client";
import { lazy, Suspense, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  ArrowRight,
  Search,
  Moon,
  Sun,
  GitCompareArrows,
  ChartNoAxesCombined,
  Crosshair,
  BookOpenCheck,
  RefreshCw,
  ExternalLink,
} from "lucide-react";
import { num, useProfile } from "./data";
import "./style.css";
const Dashboard = lazy(() => import("./Dashboard"));
const query = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30000 },
  },
});
const path = location.pathname.split("/");
const h =
  /^[\w.-]{1,24}$/.test(path[2] ?? "") && /[a-z0-9]/i.test(path[2] ?? "")
    ? path[2]
    : "";
const compare = path[1] === "compare";
function SearchForm({ small = false }: { small?: boolean }) {
  const [error, set] = useState("");
  return (
    <form
      className={small ? "search small" : "search"}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const names = [String(data.get("one")).trim()];
        if (compare && !small) names.push(String(data.get("two")).trim());
        if (
          names.some((n) => !/^([\w.-]{1,24})$/.test(n) || !/[a-z0-9]/i.test(n))
        )
          return set("Enter a valid Codeforces handle");
        location.href =
          names.length === 2 ? "/compare/" + names.join("/") : "/u/" + names[0];
      }}
    >
      <div className="input">
        <Search size={19} />
        <input
          name="one"
          required
          aria-label="Codeforces handle"
          placeholder={small ? "Search handle" : "Enter Codeforces handle"}
        />
        {compare && !small && (
          <input
            name="two"
            required
            aria-label="Second handle"
            placeholder="Second handle"
          />
        )}
        <button className="primary" aria-label={small ? "Search" : "Analyze"}>
          {!small && (compare ? "Compare" : "Analyze")}
          <ArrowRight size={17} />
        </button>
      </div>
      {error && <small role="alert">{error}</small>}
    </form>
  );
}
function Landing() {
  return (
    <main className="landing">
      <section className="hero">
        <div>
          <div className="eyebrow">
            <span /> CODEFORCES / PERFORMANCE LAB
          </div>
          <h1>
            {compare ? (
              "Compare two profiles."
            ) : (
              <>
                Read your results.
                <br />
                <em>Plan your practice.</em>
              </>
            )}
          </h1>
          <p>
            Find which topics cost you attempts, replay a contest and build a
            practice session around your next goal.
          </p>
          <SearchForm />
          <div className="examples">
            Try a profile{" "}
            {["tourist", "shashank2401", "Petr"].map((n) => (
              <a key={n} href={"/u/" + n}>
                {n}
              </a>
            ))}
          </div>
        </div>
        <svg className="art" viewBox="0 0 480 400" aria-hidden="true">
          <defs>
            <pattern
              id="grid"
              width="52"
              height="30"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M0 0L52 30M0 30L52 0"
                fill="none"
                stroke="currentColor"
                opacity=".12"
              />
            </pattern>
          </defs>
          <path fill="url(#grid)" d="M0 245L260 95 480 222 220 372Z" />
          {[0, 1, 2, 3, 4].map((i) => (
            <g
              key={i}
              transform={
                "translate(" + (62 + i * 76) + "," + (240 - i * 45) + ")"
              }
            >
              <path
                fill={
                  ["#abded3", "#76cbbb", "#3db49f", "#199e8a", "#068574"][i]
                }
                d={"M0 0l50 29v" + (40 + i * 39) + "l-50 -29Z"}
              />
              <path
                fill={
                  ["#72b9ad", "#409f90", "#1b877a", "#086c63", "#05554f"][i]
                }
                d={"M50 29l52 -30v" + (40 + i * 39) + "l-52 30Z"}
              />
              <path
                fill={
                  ["#def6ef", "#b7efdf", "#8de7d1", "#5cdbbc", "#2ec8a7"][i]
                }
                d="M0 0l52 -30 50 29 -52 30Z"
              />
            </g>
          ))}
          <path stroke="currentColor" strokeWidth="3" d="M413 62V5" />
          <path fill="#ff8052" d="M414 5l44 12 -44 12Z" />
          <g stroke="#f88959" strokeWidth="3" fill="none">
            <path d="M40 174l88 -52 40 10 132 -78m-25 -4 25 4 -8 25" />
          </g>
        </svg>
      </section>
      <div className="features">
        {[
          [
            ChartNoAxesCombined,
            "Track progress",
            "Explore rating changes, streaks and solve history.",
          ],
          [
            Crosshair,
            "Find weak topics",
            "See how difficulty and first attempts shape your results.",
          ],
          [
            BookOpenCheck,
            "Plan practice",
            "Build a queue of unsolved problems and schedule reviews.",
          ],
        ].map(([Icon, title, text]) => (
          <article key={String(title)}>
            <Icon />
            <h3>{String(title)}</h3>
            <p>{String(text)}</p>
          </article>
        ))}
      </div>
    </main>
  );
}
function Profile() {
  const { data: s, error, refresh } = useProfile(h);
  const [broken, hide] = useState(false);
  const [message, set] = useState("");
  if (error)
    return (
      <main role="alert">
        {error.message} <button onClick={() => location.reload()}>Retry</button>
      </main>
    );
  if (!s) return <main className="skeleton">Looking up {h}…</main>;
  const i = s.info;
  const busy = ["queued", "syncing"].includes(s.state);
  return (
    <main>
      <div className="profile">
        {i?.avatar && !broken ? (
          <img alt="" src={i.avatar} onError={() => hide(true)} />
        ) : (
          <span className="avatar">{h.slice(0, 2).toUpperCase()}</span>
        )}
        <div>
          <h2>
            <a href={"https://codeforces.com/profile/" + h}>
              {i?.handle ?? h} <ExternalLink size={15} />
            </a>
          </h2>
          <span
            className="rank"
            style={{
              color: !i?.rating
                ? undefined
                : i.rating < 1200
                  ? "var(--muted)"
                  : i.rating < 1400
                    ? "var(--green)"
                    : i.rating < 1600
                      ? "#009999"
                      : i.rating < 1900
                        ? "var(--blue)"
                        : i.rating < 2100
                          ? "#bd52c2"
                          : i.rating < 2400
                            ? "#dc8100"
                            : "#e55353",
            }}
          >
            {i?.rank ?? (i ? "Unrated" : "")}
          </span>{" "}
          {[i?.organization, i?.city, i?.country].filter(Boolean).join(" · ")}
        </div>
        <div className="fresh" role="status">
          {busy
            ? (s.progress && !s.updated ? "Partial · " : "") +
              s.state +
              " · " +
              num(s.progress) +
              " submissions"
            : (s.error ??
              (s.stale ? "Stale · " : "Synced · ") +
                new Date(s.updated!).toLocaleString())}
          {!busy && (
            <button
              disabled={s.cooldown > 0}
              onClick={() => refresh().catch((e) => set(e.message))}
            >
              <RefreshCw size={14} />
              {s.cooldown ? "Wait " + s.cooldown + "s" : "Refresh"}
            </button>
          )}
          {message}
        </div>
      </div>
      {s.state !== "complete" && (
        <p className="notice">
          {s.updated
            ? "Showing the last successful snapshot."
            : "Partial history. Counts may change."}{" "}
          Training unlocks after a successful sync.
        </p>
      )}
      {i ? (
        <Suspense fallback={<div className="skeleton" />}>
          <Dashboard h={h} status={s} />
        </Suspense>
      ) : (
        busy && <div className="skeleton" />
      )}
    </main>
  );
}
function App() {
  const [dark, set] = useState(localStorage.theme === "dark");
  return (
    <div data-theme={dark ? "dark" : "light"}>
      <header>
        <div className="wrap">
          <a className="logo" href="/">
            <img src="/favicon.svg" alt="" />
            CF Intelligence
          </a>
          {h && <SearchForm small />}
          <a className="compare" href={h ? "/u/" + h + "/compare" : "/compare"}>
            <GitCompareArrows size={17} />
            Compare
          </a>
          <AccountMenu />
          <button
            aria-label="Toggle theme"
            onClick={() => {
              localStorage.theme = dark ? "light" : "dark";
              set(!dark);
            }}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>
      {h ? <Profile /> : <Landing />}
      <footer>
        CF Intelligence · Public Codeforces data · Public history can omit
        restricted activity
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={query}>
    <IdentityProvider>
      <App />
    </IdentityProvider>
  </QueryClientProvider>,
);
