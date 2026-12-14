import { modes } from "./modes";

export const sections = {
  today: "Today",
  practice: "Practice",
  revision: "Revision & Journal",
  progress: "Progress & History",
};
export type Section = keyof typeof sections;
export function trainingPath(section: Section) {
  return section === "today" ? "/training" : "/training/" + section;
}

export function drillOptions(search: string) {
  const q = new URLSearchParams(search);
  const topic = q.get("topic")?.trim().toLowerCase();
  const mode = modes.find((m) => m === q.get("mode"));
  return {
    ...(topic && /^[a-z0-9][a-z0-9 +.-]{0,59}$/.test(topic) ? { topic } : {}),
    ...(mode ? { mode } : {}),
  };
}

// Explore may suggest a handle, never choose one. An explicit drill on a
// different profile carries only the requested tag into the user's training.
export function practiceUrlFor(
  active: string | null,
  explored: string,
  topic?: string,
  upsolve = false,
) {
  const q = new URLSearchParams();
  if (!active) q.set("suggest", explored);
  if (topic) q.set("topic", topic);
  if (upsolve) q.set("mode", "Upsolve");
  return "/training/practice" + (q.size ? "?" + q : "");
}
