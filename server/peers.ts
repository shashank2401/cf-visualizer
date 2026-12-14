import { sql } from "./db.ts";
import { analyze } from "./analytics.ts";
import type { Sub } from "./cf.ts";
export function summarize(samples: ReturnType<typeof analyze>[]) {
  const size = samples.length;
  if (size < 3) return { size, means: null };
  function mean(values: number[]) {
    return (
      Math.round((values.reduce((sum, n) => sum + n, 0) / values.length) * 10) /
      10
    );
  }
  const tags = [...new Set(samples.flatMap((s) => Object.keys(s.tags)))];
  return {
    size,
    means: {
      solved: mean(samples.map((s) => s.solved)),
      days: mean(samples.map((s) => Object.keys(s.activity).length)),
      tags: Object.fromEntries(
        tags.map((t) => [t, mean(samples.map((s) => s.tags[t] ?? 0))]),
      ),
    },
  };
}
export async function peers(h: string, zone = "UTC") {
  const users =
    await sql`select p.handle from profiles p join profiles target on target.handle=${h}
 where p.state='complete' and target.state='complete' and p.handle<>target.handle
 and abs((p.info->>'rating')::int-(target.info->>'rating')::int)<=150
 order by p.updated desc,p.handle limit 20`;
  if (users.length < 3) return { size: users.length, means: null };
  const samples = [];
  for (const user of users) {
    const rows =
      await sql`select data from submissions where handle=${user.handle}`;
    samples.push(
      analyze(
        rows.map((r) => r.data as Sub),
        undefined,
        undefined,
        { zone },
      ),
    );
  }
  return summarize(samples);
}
