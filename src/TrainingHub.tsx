import { useContext, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Moon, Sun } from "lucide-react";
import {
  AccountMenu,
  guestHandleKey,
  Identity,
  privateRequest,
  useTrainingHandle,
} from "./Account";
import { BrandMark } from "./components/BrandMark";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "./components/ui/card";
import { ErrorState } from "./components/ui/state";
import { cn, isValidHandle, navigate } from "./lib/utils";
import { syncMessage, useProfile } from "./data";
import {
  drillOptions,
  sections,
  trainingPath,
  type Section,
} from "./trainingRoutes";
import Training from "./Training";

type WorkspaceSummary = {
  handle: string;
  sessions: number;
  notes: number;
  active: number;
};
function localHandles() {
  return [
    ...new Set(
      Object.keys(localStorage)
        .filter((k) => /^cf-(work|plan):/.test(k))
        .map((k) => k.split(":")[1])
        .filter(isValidHandle),
    ),
  ].sort();
}

function ChooseHandle({
  current,
  suggestion,
  destination,
  mismatch,
}: {
  current: string | null;
  suggestion: string;
  destination: string;
  mismatch: boolean;
}) {
  const identity = useContext(Identity)!;
  const [user] = useState(identity.user);
  const [value, setValue] = useState(
    suggestion || (!current && user?.preferred) || "",
  );
  const [local] = useState(localHandles);
  const [saved, setSaved] = useState<WorkspaceSummary[]>([]);
  const [listError, setListError] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [controller] = useState(() => new AbortController());
  const handle = value.trim().toLowerCase();
  useEffect(() => {
    if (user) {
      privateRequest<{ workspaces: WorkspaceSummary[] }>(
        user,
        "workspaces",
        "GET",
        undefined,
        controller.signal,
      )
        .then((result) => setSaved(result.workspaces))
        .catch(() =>
          setListError(
            "Could not load saved workspaces. Reload or enter your handle below.",
          ),
        );
    }
    return () => controller.abort();
  }, [user, controller]);

  async function confirm() {
    if (pending) return;
    if (!isValidHandle(handle)) {
      setError(
        "Use 1–24 letters, digits, dots, underscores or hyphens, including a letter or digit.",
      );
      return;
    }
    setPending(true);
    try {
      if (user) {
        await privateRequest(
          user,
          "training-handle",
          "PUT",
          { handle, version: user.trainingVersion },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const channel = new BroadcastChannel("cf-account");
        channel.postMessage("changed");
        channel.close();
      } else {
        localStorage.setItem(guestHandleKey, handle);
      }
      location.replace(destination);
    } catch (e) {
      setError((e as Error).message);
      setPending(false);
    }
  }

  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader>
        <CardTitle>
          {current ? "Switch training handle" : "Choose your training handle"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        {mismatch && (
          <p role="alert" className="rounded-md bg-warning-soft p-3">
            This link is for <strong>{suggestion}</strong>. Your active training
            handle is <strong>{current}</strong>. Choose which workspace to
            open.
          </p>
        )}
        <p className="text-muted">
          Practice uses this handle’s public rating, submissions and acceptance
          evidence. Ownership is unverified.{" "}
          {user
            ? "Sign-in protects your private workspace across devices."
            : "Guest training stays in this browser and is visible to anyone using it."}
        </p>
        {current && (
          <div className="space-y-2">
            <p>
              Sessions and notes for <strong>{current}</strong> stay saved.
              Active session timers continue while you’re away.
            </p>
            <Button asChild size="sm">
              <a href={destination}>Continue with {current}</a>
            </Button>
          </div>
        )}
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          <label className="block space-y-1.5 font-medium">
            Codeforces training handle
            <Input
              autoComplete="off"
              spellCheck={false}
              value={value}
              disabled={pending}
              maxLength={24}
              placeholder="Enter a Codeforces handle"
              onChange={(e) => {
                setValue(e.target.value);
                setError("");
              }}
            />
          </label>
          {error && (
            <p role="alert" className="text-negative">
              {error}
            </p>
          )}
          <Button
            type="submit"
            variant="primary"
            disabled={pending || current === handle}
          >
            {pending
              ? "Saving…"
              : current
                ? "Confirm switch"
                : "Confirm training handle"}{" "}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </form>
        {listError && <p role="alert">{listError}</p>}
        {!!saved.length && (
          <div className="space-y-2">
            <h2 className="font-semibold">Your saved workspaces</h2>
            {saved.map((w) => (
              <button
                key={w.handle}
                type="button"
                disabled={pending}
                onClick={() => setValue(w.handle)}
                className="flex w-full flex-wrap items-center justify-between gap-1 rounded-md border border-border p-3 text-left hover:bg-accent-soft"
              >
                <span className="font-mono text-accent">{w.handle}</span>
                <span className="text-xs text-muted">
                  {w.sessions} {w.sessions === 1 ? "session" : "sessions"} ·{" "}
                  {w.notes} {w.notes === 1 ? "note" : "notes"}
                  {w.active ? " · Active session" : ""}
                </span>
              </button>
            ))}
          </div>
        )}
        {!!local.length && (
          <div className="space-y-2">
            <h2 className="font-semibold">Guest data on this device</h2>
            {user && (
              <p className="text-xs text-muted">
                Choose the matching handle to review the import option.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {local.map((h) => (
                <Button
                  key={h}
                  disabled={pending}
                  size="sm"
                  onClick={() => setValue(h)}
                >
                  {h}
                </Button>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ActiveTraining({ h, section }: { h: string; section: Section }) {
  const { data, error, refresh } = useProfile(h);
  const [retryError, setRetryError] = useState("");
  const ready = data?.state === "complete";
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            {sections[section]}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Training with <strong className="font-mono text-fg">{h}</strong> ·
            Unverified public handle
          </p>
        </div>
        <Button asChild size="sm">
          <a href={trainingPath(section) + "?switch=1"}>Switch handle</a>
        </Button>
      </div>
      <nav
        aria-label="My Training"
        className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-surface p-1 sm:grid-cols-4"
      >
        {(Object.keys(sections) as Section[]).map((key) => (
          <a
            key={key}
            href={trainingPath(key)}
            aria-current={section === key ? "page" : undefined}
            onClick={(e) => {
              if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                navigate(trainingPath(key));
              }
            }}
            className={cn(
              "rounded-md px-1 py-2 text-center text-xs font-medium sm:text-sm",
              section === key
                ? "bg-accent-soft text-accent"
                : "text-muted hover:bg-card hover:text-fg",
            )}
          >
            {sections[key]}
          </a>
        ))}
      </nav>
      {error && (
        <ErrorState message={error.message} onRetry={() => location.reload()} />
      )}
      {!ready && !error && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface p-3 text-sm"
        >
          <span>
            {data ? syncMessage(data) : "Checking public history…"}{" "}
            {data?.state === "failed" &&
              "Check the handle or switch profiles. Saved work is still available."}
          </span>
          {data?.state === "failed" && (
            <Button
              size="xs"
              disabled={data.cooldown > 0}
              onClick={() => {
                setRetryError("");
                void refresh().catch((e) => setRetryError(e.message));
              }}
            >
              {data.cooldown ? "Wait " + data.cooldown + "s" : "Retry sync"}
            </Button>
          )}
          {retryError && <span role="alert">{retryError}</span>}
        </div>
      )}
      <Training
        h={h}
        section={section}
        ready={ready}
        version={[data?.state, data?.progress, data?.updated].join("/")}
      />
    </>
  );
}

export default function TrainingHub({
  legacy,
  section: raw,
  dark,
  toggleTheme,
}: {
  legacy: string | null;
  section?: string;
  dark: boolean;
  toggleTheme: () => void;
}) {
  const session = useContext(Identity);
  const h = useTrainingHandle();
  const section =
    raw && Object.hasOwn(sections, raw) ? (raw as Section) : "today";
  const params = new URLSearchParams(location.search);
  const candidate = legacy ?? params.get("suggest") ?? "";
  const suggestion = isValidHandle(candidate) ? candidate.toLowerCase() : "";
  const drill = new URLSearchParams(drillOptions(location.search));
  const destination =
    trainingPath(section) +
    (drill.size && section === "practice" ? "?" + drill : "");
  const mismatch = !!legacy && !!h && h !== legacy;
  useEffect(() => {
    if (legacy && legacy === h) {
      history.replaceState(null, "", destination);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  }, [legacy, h, destination]);
  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-6">
          <a href="/" className="flex items-center gap-2 text-sm font-semibold">
            <BrandMark className="h-5 w-5" />
            <span className="hidden sm:inline">CF Intelligence</span>
            <span className="text-accent">My Training</span>
          </a>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" asChild>
              <a href={h ? "/u/" + h : "/"}>
                <ArrowLeft className="h-3.5 w-3.5" />
                Explore
              </a>
            </Button>
            <AccountMenu />
            <Button
              size="icon"
              variant="ghost"
              aria-label="Toggle theme"
              onClick={toggleTheme}
            >
              {dark ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-4 px-3 py-6 sm:px-6">
        {!session ? (
          <p role="status">
            Checking workspace access…{" "}
            <Button size="xs" onClick={() => location.reload()}>
              Retry
            </Button>
          </p>
        ) : !h || mismatch || params.get("switch") === "1" ? (
          <ChooseHandle
            key={[h, session.user?.trainingVersion, suggestion].join("/")}
            current={h}
            suggestion={suggestion}
            destination={destination}
            mismatch={mismatch}
          />
        ) : (
          <ActiveTraining
            key={[h, session.user?.trainingVersion].join("/")}
            h={h}
            section={section}
          />
        )}
      </main>
    </div>
  );
}
