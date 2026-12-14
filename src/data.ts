import { useQuery } from "@tanstack/react-query";
import type { Status } from "../server/api";
export async function load<T>(
  path: string,
  method = "GET",
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch("/api/" + path, { method, signal });
  if (!res.ok) throw Error((await res.json()).error || "Request failed");
  return res.json();
}
export function useData<T>(path: string, version = "", enabled = true) {
  return useQuery({
    queryKey: [path, version],
    queryFn: ({ signal }) => load<T>(path, "GET", signal),
    enabled,
  });
}
export function useProfile(h: string) {
  const initial = useQuery({
    queryKey: ["start", h],
    queryFn: () => load<Status>(h + "/sync", "POST"),
    enabled: !!h,
    staleTime: 60000,
  });
  const status = useQuery({
    queryKey: ["status", h, initial.dataUpdatedAt],
    queryFn: () => load<Status>(h + "/status"),
    enabled: !!initial.data,
    refetchInterval: (q) =>
      q.state.error || q.state.dataUpdateCount >= 200
        ? false
        : pollInterval(q.state.data),
  });
  return {
    data: status.data ?? initial.data,
    error: initial.error ?? status.error,
    refresh: async () => {
      await load(h + "/sync?force=1", "POST");
      await status.refetch();
    },
  };
}
export const num = (v: number) => v.toLocaleString("en-US");
export const date = (t: number) =>
  new Date(t * 1000).toISOString().slice(0, 10);

function resumeTime(status: Status) {
  return Math.max(
    status.nextRetryAt ? Date.parse(status.nextRetryAt) : 0,
    status.deferredUntil ? Date.parse(status.deferredUntil) : 0,
  );
}

export function pollInterval(status?: Status, now = Date.now()) {
  if (!status) return 3000;
  if (status.state === "failed") return status.cooldown ? 2000 : false;
  if (status.state === "complete") return status.cooldown ? 5000 : false;
  return Math.min(2147000000, Math.max(3000, resumeTime(status) - now));
}

export function syncMessage(status: Status) {
  if (status.state === "failed") return status.error ?? "Sync failed.";
  switch (status.worker) {
    case "waiting-lock":
      return "Queued. Waiting for another sync worker to release the queue. Retrying automatically.";
    case "retrying":
      return "Sync interrupted. Retrying the database connection shortly.";
    case "inactive":
    case "stalled":
    case "delayed":
      return "Sync stalled. Progress is saved. Reopen the profile to check again.";
  }
  if (resumeTime(status) > Date.now()) {
    const until = new Date(resumeTime(status)).toLocaleString();
    const reason = status.deferredUntil
      ? "Codeforces cooldown until " +
        new Date(status.deferredUntil).toLocaleString() +
        ". "
      : "Codeforces temporarily unavailable. ";
    return (
      reason +
      (status.nextRetryAt
        ? "Automatic retry " +
          status.retryCount +
          " of 4 scheduled for " +
          until +
          "."
        : "Sync will retry automatically.")
    );
  }
  if (status.retryCount && status.state === "syncing")
    return (
      "Retrying sync from saved progress (attempt " +
      status.retryCount +
      " of 4)."
    );
  return status.state === "queued"
    ? "Queued. Waiting for synchronization to start."
    : num(status.progress) +
        " submissions synchronized. If updates stop, reopen the profile.";
}
