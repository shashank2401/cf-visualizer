import { ArrowRight, ScanLine } from "lucide-react";
import type { TopicAssessmentV2 as Topic } from "../../server/assessment";
import { useTrainingHandle } from "../Account";
import { practiceUrlFor } from "../trainingRoutes";
import { Button } from "./ui/button";

export const topicLabel = (tag: string) =>
  tag === "dp"
    ? "Dynamic programming"
    : tag === "dsu"
      ? "Disjoint set union"
      : tag;

export function Gauge({ gap }: { gap: number }) {
  const width = Math.min(50, Math.abs(gap) / 5);
  return (
    <div className="relative h-2 rounded-full bg-border" aria-hidden="true">
      <span
        className={
          "absolute h-full rounded-full " +
          (gap >= 0 ? "bg-positive" : "bg-negative")
        }
        style={{ left: (gap >= 0 ? 50 : 50 - width) + "%", width: width + "%" }}
      />
      <span className="absolute -top-1 left-1/2 h-4 w-px bg-muted" />
    </div>
  );
}
export function groupOf(t: Topic) {
  if (
    t.confidence === "low" ||
    t.confidence === "unseen" ||
    ["coverage_gap", "low_evidence", "unseen"].includes(t.status)
  )
    return 3;
  if (t.status === "stale") return 1;
  if (t.status === "strength" || t.status === "on_track") return 2;
  return 0;
}
export function Spotlight({
  h,
  topics,
  gaps,
  overview = false,
}: {
  h: string;
  topics: Topic[];
  gaps: Topic[];
  overview?: boolean;
}) {
  const active = useTrainingHandle();
  const t =
    topics.find((t) => groupOf(t) === 0) ??
    topics.find((t) => groupOf(t) === 1) ??
    gaps[0];
  const z = t?.targetZone;
  const sparse = t && groupOf(t) === 3;
  const action = sparse ? "Explore" : t?.stale ? "Refresh" : "Practice";
  return (
    <section className="hero-wash flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="hidden rounded-xl border border-accent/20 bg-card p-2.5 text-accent sm:block">
          <ScanLine size={21} />
        </span>
        <div>
          <p className="text-xs font-semibold text-coaching">
            Estimated ·{" "}
            {sparse
              ? "Topic to explore"
              : t?.stale
                ? "Time to revisit"
                : "Practice focus"}
          </p>
          <h2 className="mt-1 text-xl font-semibold">
            {t ? (
              <span className="first-letter:uppercase inline-block">
                {topicLabel(t.tag)}
              </span>
            ) : (
              "Start with a balanced set"
            )}
            {t && !sparse && t.proficiency != null && (
              <span className="ml-3 font-mono text-sm font-medium text-muted">
                ~{Math.round(t.proficiency)}
              </span>
            )}
          </h2>
          <p className="mt-1 text-[13px] text-muted">
            {!t
              ? "Try a warm-up, a target problem and a stretch."
              : sparse
                ? "Try a few rated problems before drawing conclusions about this topic."
                : t.stale
                  ? "No recent rated attempts. A short drill can refresh this estimate."
                  : z?.bottleneck
                    ? `Stuck at ${z.min}–${z.max} · ${z.wins} of ${z.count} solved in this range.`
                    : `${t.n - t.wins} of ${t.n} rated problems still unresolved.`}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {overview && (
          <Button asChild variant="ghost" size="sm">
            <a href={"/u/" + h + "/skills"}>Inspect Skill Map</a>
          </Button>
        )}
        <Button
          asChild
          variant="primary"
          className="max-w-full whitespace-normal h-auto py-2"
        >
          <a href={practiceUrlFor(active, h, t?.tag)}>
            {t ? action + " " + topicLabel(t.tag) : "Build session"}
            {active && active !== h.toLowerCase() ? " for " + active : ""}
            <ArrowRight size={15} />
          </a>
        </Button>
      </div>
    </section>
  );
}
