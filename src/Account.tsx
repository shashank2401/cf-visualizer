import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronDown,
  Download,
  ExternalLink,
  LogOut,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import type { Account } from "../server/auth";
import { normalizeZone } from "./calendar";
import { isValidHandle } from "./lib/utils";
import { load } from "./data";
import { BrandMark } from "./components/BrandMark";
import { ZonePicker } from "./components/ZonePicker";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";

type Session = {
  user: Account | null;
  enabled: boolean;
  github: boolean;
  google: boolean;
  workspaceSchema?: {
    readerVersion: number;
    writerVersion: number;
  };
};
export const Identity = createContext<Session | undefined>(undefined);
export const guestHandleKey = "cf-training-handle";

function subscribeGuest(change: () => void) {
  window.addEventListener("storage", change);
  return () => window.removeEventListener("storage", change);
}

function guestHandle() {
  const h = localStorage.getItem(guestHandleKey) ?? "";
  return isValidHandle(h) ? h.toLowerCase() : null;
}

export function useTrainingHandle() {
  const session = useContext(Identity);
  const guest = useSyncExternalStore(subscribeGuest, guestHandle);
  if (!session) return null;
  return session.user ? session.user.trainingHandle : guest;
}

export const Clock = createContext("UTC");

export function Zone({
  value,
  set,
  className,
}: {
  value: string;
  set: (zone: string) => void;
  className?: string;
}) {
  return <ZonePicker value={value} set={set} className={className} />;
}

export async function privateRequest<T>(
  user: Account,
  path: string,
  method = "GET",
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch("/api/private/" + path, {
    method,
    cache: "no-store",
    signal,
    headers: {
      "x-csrf": user.csrf,
      ...(path.startsWith("workspace/")
        ? { "x-training-version": String(user.trainingVersion) }
        : {}),
      ...(data ? { "content-type": "application/json" } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!signal?.aborted && (res.status === 401 || res.status === 403))
    location.reload();
  if (!res.ok) throw Error((await res.json()).error || "Save failed");
  return res.json();
}

export function IdentityProvider({ children }: { children: ReactNode }) {
  const query = useQueryClient();
  const { data, error } = useQuery({
    queryKey: ["account"],
    queryFn: ({ signal }) => load<Session>("auth/session", "GET", signal),
    refetchOnWindowFocus: "always",

    retry: 0,
  });
  useEffect(() => {
    // Drop the previous identity immediately, even while session refresh is pending.
    const change = () => void query.resetQueries({ queryKey: ["account"] });
    const chan = new BroadcastChannel("cf-account");
    chan.onmessage = change;
    if (location.search.includes("account=1")) chan.postMessage("changed");
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => {
      chan.close();
      window.removeEventListener("pageshow", restore);
    };
  }, [query]);
  const session = error ? undefined : data;
  return (
    <Identity.Provider value={session}>
      <Clock.Provider
        key={session?.user?.csrf ?? "guest"}
        value={
          normalizeZone(session?.user?.zone) ??
          normalizeZone(localStorage.getItem("cf-zone")) ??
          "UTC"
        }
      >
        {children}
      </Clock.Provider>
    </Identity.Provider>
  );
}

export function AccountMenu() {
  const session = useContext(Identity);
  const user = session?.user;
  const training = useTrainingHandle();
  const clockZone = useContext(Clock);
  const [open, setOpen] = useState(false);
  const [zone, setZone] = useState(clockZone);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState("");
  const [dangerOpen, setDangerOpen] = useState(false);
  useEffect(() => {
    function show() {
      setOpen(true);
    }
    window.addEventListener("cf-account-menu", show);
    return () => window.removeEventListener("cf-account-menu", show);
  }, []);
  const failed = location.search.includes("signin=failed");

  useEffect(() => {
    setZone(clockZone);
  }, [clockZone]);

  useEffect(() => {
    if (failed || (user && location.search.includes("account=1"))) {
      setOpen(true);
    }
  }, [user, failed]);

  async function send(path: string, method: string, data?: unknown) {
    if (!user) return;
    // A browser unload warning would fire after logout or deletion had committed.
    if (
      !window.dispatchEvent(
        new Event("cf-before-account-change", { cancelable: true }),
      )
    ) {
      setDangerOpen(false);
      setMessage(
        "Finish saving or discard your journal edits before changing account settings or signing out.",
      );
      return;
    }
    setMessage("");
    try {
      await privateRequest(user, path, method, data);
      const chan = new BroadcastChannel("cf-account");
      chan.postMessage("changed");
      chan.close();
      location.replace("/");
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  return (
    <>
      <Button
        size="sm"
        aria-label={user ? "Account" : "Guest"}
        className="max-lg:px-2"
        onClick={() => setOpen(true)}
      >
        <UserRound className="h-3.5 w-3.5 text-muted" />
        <span className="hidden lg:inline">{user ? "Account" : "Guest"}</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-label="Personal workspace">
          <DialogHeader>
            <div className="flex items-center gap-2 eyebrow mb-1">
              <BrandMark className="h-4 w-4" />
              <span>CF Intelligence</span>
            </div>
            <DialogTitle>
              {user
                ? user.preferred
                  ? "Account settings"
                  : "Set up your workspace"
                : "Personal training workspace"}
            </DialogTitle>
            <DialogDescription>
              {user
                ? "Sign-in protects your account. It does not verify ownership of a Codeforces handle. Your preferred profile is only a suggestion."
                : "Sign in for a private workspace, or keep practicing on this device."}
            </DialogDescription>
          </DialogHeader>

          <a
            href="/training"
            className="mt-4 flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface p-3 text-sm font-medium text-accent"
          >
            My Training · {training ?? "Choose a handle"}{" "}
            <ExternalLink className="h-3 w-3" />
          </a>

          {message && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-negative/30 bg-negative-soft px-3 py-2 text-xs text-fg"
            >
              {message}
            </div>
          )}

          {!user ? (
            <div className="mt-5 space-y-3">
              <ul className="hero-wash space-y-2 p-4 text-sm">
                <li>✓&ensp;Sync sessions across devices</li>
                <li>✓&ensp;Keep your journal and review schedule</li>
                <li>✓&ensp;Export your data as JSON anytime</li>
              </ul>
              {failed && (
                <div
                  role="alert"
                  className="rounded-md border border-negative/30 bg-negative-soft px-3 py-2 text-xs text-fg"
                >
                  Sign-in was cancelled or could not be verified. Please try
                  again.
                </div>
              )}
              {session?.github && (
                <a
                  href="/api/auth/github"
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-zinc-900 text-sm font-medium text-white border border-border-strong hover:bg-zinc-800"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Continue with GitHub
                </a>
              )}
              {session?.google && (
                <a
                  href="/api/auth/google"
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-md border border-border-strong bg-white px-4 text-sm font-medium text-zinc-900 shadow-2xs transition-colors hover:bg-zinc-50"
                >
                  <ShieldCheck className="h-4 w-4 text-teal-700" />
                  Continue with Google
                </a>
              )}
              {!session?.enabled && (
                <div className="rounded-md border border-border bg-surface px-3 py-2.5 text-xs text-muted">
                  Sign-in is unavailable on this server. Guest mode remains
                  fully functional using local browser storage.
                </div>
              )}
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => setOpen(false)}
              >
                Continue as guest
              </Button>
            </div>
          ) : (
            <div className="mt-5 space-y-5">
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send("settings", "PUT", {
                    preferred:
                      String(
                        new FormData(e.currentTarget).get("handle"),
                      ).trim() || null,
                    zone,
                  });
                }}
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="acct-preferred-handle"
                    className="block text-xs font-medium text-fg-secondary"
                  >
                    Preferred handle
                  </label>
                  <Input
                    id="acct-preferred-handle"
                    name="handle"
                    placeholder="Preferred Codeforces handle"
                    aria-label="Preferred handle"
                    maxLength={24}
                    defaultValue={user.preferred ?? ""}
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-fg-secondary">
                    Default calendar timezone
                  </span>
                  <ZonePicker
                    value={zone}
                    set={setZone}
                    className="h-9 w-full"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <Button type="submit" variant="primary" size="sm">
                    Save settings
                  </Button>
                </div>
              </form>

              <div className="border-t border-border pt-4">
                <div className="mb-2.5 eyebrow">Sessions & Data</div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => send("logout", "POST")}>
                    <LogOut className="h-3.5 w-3.5 text-muted" />
                    Sign out
                  </Button>
                  <Button size="sm" onClick={() => send("revoke", "POST")}>
                    Sign out everywhere
                  </Button>
                  <Button size="sm" variant="ghost" asChild>
                    <a href="/api/private/export">
                      <Download className="h-3.5 w-3.5" />
                      Export my data
                    </a>
                  </Button>
                </div>
              </div>

              <div className="rounded-md border border-border bg-surface/50 p-3">
                <button
                  type="button"
                  onClick={() => setDangerOpen((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-negative cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Delete account
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${dangerOpen ? "rotate-180" : ""}`}
                  />
                </button>
                {dangerOpen && (
                  <div className="mt-3 space-y-2.5 border-t border-border pt-3">
                    <p className="text-xs leading-relaxed text-muted">
                      This permanently deletes private sessions and notes.
                      Shared Codeforces analytics and browser guest data stay.
                      Type{" "}
                      <span className="font-mono font-semibold text-fg">
                        DELETE
                      </span>{" "}
                      to confirm.
                    </p>
                    <Input
                      aria-label="Confirm deletion"
                      placeholder="Type DELETE"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                    />
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={confirm !== "DELETE"}
                      onClick={() => send("account", "DELETE", { confirm })}
                    >
                      Permanently delete
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
