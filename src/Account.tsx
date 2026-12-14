import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { UserRound, X } from "lucide-react";
import type { Account } from "../server/auth";
import { normalizeZone, zones } from "./calendar";
import { load } from "./data";
type Session = { user: Account | null; enabled: boolean };
export const Identity = createContext<Session | undefined>(undefined);
export const Clock = createContext("UTC");
const local =
  normalizeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? "UTC";
export function Zone({
  value,
  set,
}: {
  value: string;
  set: (zone: string) => void;
}) {
  const safe = normalizeZone(value) ?? "UTC";
  return (
    <select
      aria-label="Timezone"
      value={safe}
      onChange={(e) => set(e.target.value)}
    >
      {zones.map((z) => (
        <option key={z} value={z}>
          {(z === local ? "Local · " : "") +
            (z === "Etc/GMT-3"
              ? "CF calendar · UTC+3"
              : z === "Asia/Kolkata"
                ? "IST · Kolkata"
                : z)}
        </option>
      ))}
    </select>
  );
}
export async function privateRequest<T>(
  user: Account,
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const res = await fetch("/api/private/" + path, {
    method,
    cache: "no-store",
    headers: {
      "x-csrf": user.csrf,
      ...(data ? { "content-type": "application/json" } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (res.status === 401 || res.status === 403) location.replace("/");
  if (!res.ok) throw Error((await res.json()).error || "Save failed");
  return res.json();
}
export function IdentityProvider({ children }: { children: ReactNode }) {
  const { data, error, refetch } = useQuery({
    queryKey: ["account"],
    queryFn: () => load<Session>("auth/session"),
    refetchOnWindowFocus: "always",
    refetchInterval: 60000,
    retry: 0,
  });
  useEffect(() => {
    const change = () => void refetch();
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
  }, [refetch]);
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
  const dialog = useRef<HTMLDialogElement>(null);
  const user = session?.user;
  const [zone, setZone] = useState(useContext(Clock));
  const [message, set] = useState("");
  const [confirm, change] = useState("");
  const failed = location.search.includes("signin=failed");
  useEffect(() => {
    if (failed || (user && location.search.includes("account=1")))
      dialog.current?.showModal();
  }, [user, failed]);
  async function send(path: string, method: string, data?: unknown) {
    if (!user) return;
    try {
      await privateRequest(user, path, method, data);
      const chan = new BroadcastChannel("cf-account");
      chan.postMessage("changed");
      chan.close();
      location.replace("/");
    } catch (e) {
      set((e as Error).message);
    }
  }
  return (
    <>
      <button onClick={() => dialog.current?.showModal()}>
        <UserRound size={16} />
        {user ? "Account" : "Guest"}
      </button>
      <dialog ref={dialog} aria-label="Personal workspace">
        <button
          className="close"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          <X size={16} />
        </button>
        <div className="eyebrow">CF INTELLIGENCE</div>
        <h2>
          {user
            ? user.preferred
              ? "Account settings"
              : "Set up your workspace"
            : "Your training workspace"}
        </h2>
        {message && <p role="alert">{message}</p>}
        {!user ? (
          <>
            <p>
              Sign in to sync your sessions, mistake journal and revision
              history across devices. Public analytics stay open to everyone.
            </p>
            {failed && (
              <p role="alert">
                Sign-in was cancelled or could not be verified. Please try
                again.
              </p>
            )}
            {session?.enabled ? (
              <a className="google" href="/api/auth/google">
                Continue with Google
              </a>
            ) : (
              <p className="notice">
                Google sign-in is unavailable on this server.
              </p>
            )}
            <button onClick={() => dialog.current?.close()}>
              Continue as guest
            </button>
          </>
        ) : (
          <>
            <p>
              Your Google sign-in grants access to your private workspace. Your
              preferred Codeforces handle is public and unverified.
            </p>
            <form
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
              <input
                name="handle"
                placeholder="Preferred Codeforces handle"
                aria-label="Preferred handle"
                maxLength={24}
                defaultValue={user.preferred ?? ""}
              />
              <Zone value={zone} set={setZone} />
              <button className="primary">Save settings</button>
            </form>
            {user.preferred && (
              <p>
                <a
                  className="accent"
                  href={"/u/" + user.preferred + "/practice"}
                >
                  Open training for {user.preferred} →
                </a>
              </p>
            )}
            <div className="filters">
              <button onClick={() => send("logout", "POST")}>Sign out</button>
              <button onClick={() => send("revoke", "POST")}>
                Sign out everywhere
              </button>
              <a href="/api/private/export">Export my data</a>
            </div>
            <details>
              <summary>Delete account</summary>
              <p>
                This permanently deletes private sessions and notes. Shared
                Codeforces analytics and browser guest data stay. Type DELETE to
                confirm.
              </p>
              <input
                aria-label="Confirm deletion"
                value={confirm}
                onChange={(e) => change(e.target.value)}
              />
              <button
                disabled={confirm !== "DELETE"}
                onClick={() => send("account", "DELETE", { confirm })}
              >
                Permanently delete
              </button>
            </details>
          </>
        )}
      </dialog>
    </>
  );
}
