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
        : q.state.data?.state === "failed"
          ? q.state.data.cooldown
            ? 2000
            : false
          : q.state.data?.state === "complete"
            ? q.state.data.cooldown
              ? 5000
              : false
            : q.state.data?.deferredUntil
              ? Math.min(
                  2147000000,
                  Math.max(
                    3000,
                    Date.parse(q.state.data.deferredUntil) - Date.now(),
                  ),
                )
              : 3000,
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
