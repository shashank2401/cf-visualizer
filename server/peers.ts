import { sql } from "./db.ts";
import type { analyze } from "./analytics.ts";
import { computePeerStats } from "./sync.ts";
type PeerRow = { solved: number; days: number; tags: Record<string, number> };
function mean(values: number[]) {
  return (
    Math.round((values.reduce((sum, n) => sum + n, 0) / values.length) * 10) /
    10
  );
}
export function summarizeRows(samples: PeerRow[]) {
  const size = samples.length;
  if (size < 3) return { size, means: null };
  const tags = [...new Set(samples.flatMap((s) => Object.keys(s.tags)))];
  return {
    size,
    means: {
      solved: mean(samples.map((s) => s.solved)),
      days: mean(samples.map((s) => s.days)),
      tags: Object.fromEntries(
        tags.map((t) => [t, mean(samples.map((s) => s.tags[t] ?? 0))]),
      ),
    },
  };
}
export function summarize(samples: ReturnType<typeof analyze>[]) {
  return summarizeRows(
    samples.map((s) => ({
      solved: s.solved,
      days: Object.keys(s.activity).length,
      tags: s.tags,
    })),
  );
}
export async function peers(h: string, zone = "UTC") {
  const users =
    await sql`select p.handle,p.peer_stats from profiles p join profiles target on target.handle=${h}
 where p.state='complete' and target.state='complete' and p.handle<>target.handle
 and abs((p.info->>'rating')::int-(target.info->>'rating')::int)<=150
 order by p.updated desc,p.handle limit 20`;
  if (users.length < 3) return { size: users.length, means: null };
  const handles = users.map((u) => u.handle as string);
  const dayRows =
    await sql`select handle,count(distinct (sent at time zone ${zone})::date)::int days from submissions where handle=any(${handles}) group by handle`;
  const daysByHandle = new Map(
    dayRows.map((r) => [r.handle as string, Number(r.days)]),
  );
  const samples: PeerRow[] = [];
  for (const user of users) {
    const uh = user.handle as string;
    let stats = user.peer_stats as
      | { solved: number; tags: Record<string, number> }
      | null;
    if (!stats) {
      stats = await computePeerStats(uh);
      await sql`update profiles set peer_stats=${sql.json(stats)} where handle=${uh}`;
    }
    samples.push({
      solved: stats.solved,
      days: daysByHandle.get(uh) ?? 0,
      tags: stats.tags,
    });
  }
  return summarizeRows(samples);
}
