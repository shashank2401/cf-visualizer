import {
  createContext,
  useState,
  useEffect,
  useContext,
  type ReactNode,
  type MouseEvent,
} from "react";
import {
  Activity,
  ArrowLeftRight,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  ChartPie,
  Compass,
  ExternalLink,
  GitCompareArrows,
  Layers,
  Menu,
  Moon,
  Sun,
  Target,
  Trophy,
  X,
} from "lucide-react";
import { Identity, AccountMenu, useTrainingHandle } from "../Account";
import type { Status } from "../../server/api";
import { cn, getRecentHandles, navigate, rankInfo } from "../lib/utils";
import { sections, trainingPath, type Section } from "../trainingRoutes";
import { BrandMark } from "./BrandMark";
import { HandleSwitcher } from "./HandleSwitcher";
import { ProvenanceModal } from "./ProvenanceModal";
import { Button } from "./ui/button";
import { Dialog, SheetContent, DialogTitle } from "./ui/dialog";

export const tabs = [
  ["overview", "Overview", Activity],
  ["skills", "Skill Map", ChartPie],
  ["contests", "Contests", Trophy],
  ["submissions", "Submissions", Layers],
  ["compare", "Compare", GitCompareArrows],
] as const;
const personal = [
  ["today", CalendarDays],
  ["practice", Target],
  ["revision", BookOpen],
  ["progress", ChartNoAxesCombined],
] as const;
type ActivityState = { live: boolean; due: number };
const Indicators = createContext<((v: ActivityState) => void) | null>(null);
export function WorkspaceIndicators({ live, due }: ActivityState) {
  const update = useContext(Indicators);
  useEffect(() => {
    update?.({ live, due });
    return () => update?.({ live: false, due: 0 });
  }, [live, due, update]);
  return null;
}
export function AppShell({
  children,
  dark,
  toggleTheme,
  section,
  tab,
  profile,
  info,
  filters,
  sync,
}: {
  children: ReactNode;
  dark: boolean;
  toggleTheme: () => void;
  section?: Section;
  tab?: (typeof tabs)[number][0];
  profile?: string;
  info?: Status["info"];
  filters?: ReactNode;
  sync?: ReactNode;
}) {
  const training = useTrainingHandle();
  const session = useContext(Identity);
  const [drawer, setDrawer] = useState(false);
  const [broken, setBroken] = useState(false);
  const [{ live, due }, update] = useState<ActivityState>({
    live: false,
    due: 0,
  });
  const h = profile || getRecentHandles()[0] || training;
  const rank = rankInfo(info?.rating, info?.rank);
  const title = section
    ? sections[section]
    : tabs.find(([key]) => tab === key)?.[1];
  const suggest =
    !training && profile ? "?suggest=" + encodeURIComponent(profile) : "";
  function follow(e: MouseEvent<HTMLAnchorElement>, inPlace: boolean) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    setDrawer(false);
    if (inPlace) {
      e.preventDefault();
      navigate(e.currentTarget.pathname + e.currentTarget.search);
      window.scrollTo(0, 0);
    }
  }
  function search() {
    setDrawer(false);
    window.dispatchEvent(new Event("cf-search"));
  }
  function trainingLinks(bottom = false) {
    return personal.map(([key, Icon]) => {
      if (bottom && key === "progress") return null;
      return (
        <a
          key={key}
          className={bottom ? "dock-link" : "rail-link"}
          href={trainingPath(key) + suggest}
          onClick={(e) => follow(e, !!section)}
          aria-current={section === key ? "page" : undefined}
          aria-label={sections[key]}
        >
          <Icon size={bottom ? 18 : 16} />
          {bottom && key === "revision"
            ? "Review"
            : key === "progress"
              ? "Progress"
              : sections[key]}
          {live && (key === "today" || key === "practice") && (
            <span className="indicator text-accent">
              {!bottom && key === "practice" ? "Live" : "●"}
            </span>
          )}
          {key === "revision" && due > 0 && (
            <span className="indicator bg-warning-soft text-warning">
              {due}
            </span>
          )}
        </a>
      );
    });
  }
  function exploreLinks(strip = false) {
    return tabs.map(([key, label, Icon]) =>
      h ? (
        <a
          key={key}
          className="rail-link"
          aria-current={key === tab ? "page" : undefined}
          href={"/u/" + h + "/" + key}
          onClick={(e) => follow(e, !!tab)}
        >
          {!strip && <Icon size={16} />}
          {label}
        </a>
      ) : (
        <button key={key} className="rail-link" onClick={search}>
          <Icon size={16} />
          {label}
        </button>
      ),
    );
  }
  const theme = (
    <Button
      size="icon"
      variant="ghost"
      aria-label="Toggle theme"
      onClick={toggleTheme}
    >
      {dark ? <Sun size={17} /> : <Moon size={17} />}
    </Button>
  );
  const rail = (
    <>
      <div className="flex min-h-13 items-center justify-between border-b border-border px-5">
        <a
          href="/"
          className="flex items-center gap-2 text-[15px] font-bold tracking-tight"
        >
          <BrandMark />
          CF Intelligence
        </a>
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          aria-label="Close navigation"
          onClick={() => setDrawer(false)}
        >
          <X size={16} />
        </Button>
      </div>
      <nav aria-label="Explore navigation" className="flex-1 space-y-1 p-3">
        <a
          className="eyebrow block px-3 py-1.5 hover:text-accent"
          href={"/training" + suggest}
        >
          My Training
        </a>
        <a
          href={
            trainingPath(section ?? "today") +
            "?switch=1" +
            (suggest ? "&" + suggest.slice(1) : "")
          }
          aria-label="Switch handle"
          className="mb-3 flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs hover:border-accent"
        >
          <span className="truncate font-semibold">
            {training || "Set up handle"}
          </span>
          {training && (
            <span className="text-muted">
              · {session?.user ? "Private" : "Guest"}
            </span>
          )}
          <ArrowLeftRight size={14} className="ml-auto shrink-0 text-muted" />
        </a>
        {trainingLinks()}
        <div className="mt-4 flex items-center justify-between border-t border-border px-3 pt-4 pb-1">
          {h ? (
            <a
              aria-label="Explore"
              className="eyebrow hover:text-accent"
              href={"/u/" + h}
            >
              Explore Public
            </a>
          ) : (
            <span className="eyebrow">Explore Public</span>
          )}
          <button onClick={search} className="text-xs font-medium text-accent">
            Switch
          </button>
        </div>
        {h && (
          <div className="panel mb-3 flex items-center gap-2 p-2.5">
            {info?.avatar && !broken ? (
              <img
                className="size-8 rounded-full object-cover"
                src={info.avatar}
                alt=""
                onError={() => setBroken(true)}
              />
            ) : (
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-coaching-soft text-xs font-bold text-coaching">
                {h.slice(0, 2).toUpperCase()}
              </span>
            )}
            <div
              className="min-w-0"
              title={[info?.organization, info?.city, info?.country]
                .filter(Boolean)
                .join(" · ")}
            >
              <a
                className="flex items-center gap-1 text-[13px] font-semibold hover:text-accent"
                href={"https://codeforces.com/profile/" + h}
                target="_blank"
                rel="noreferrer"
              >
                <span className="truncate">{info?.handle || h}</span>
                <ExternalLink size={12} className="shrink-0 text-muted" />
              </a>
              {info && (
                <div className="mt-1 flex items-center gap-1 text-xs capitalize text-muted">
                  <span
                    className={cn("size-2 shrink-0 rounded-full", rank.dot)}
                  />
                  {rank.label} {info.rating}
                </div>
              )}
            </div>
          </div>
        )}
        {exploreLinks()}
      </nav>
      <div className="flex items-center justify-between border-t border-border px-4 py-3">
        <ProvenanceModal />
        <a className="text-xs text-muted hover:underline" href="/privacy">
          Privacy
        </a>
      </div>
    </>
  );
  return (
    <div className="min-h-dvh lg:pl-[232px]">
      <aside className="fixed inset-y-0 left-0 hidden w-[232px] flex-col overflow-auto border-r border-border bg-surface/70 lg:flex">
        {rail}
      </aside>
      <Dialog open={drawer} onOpenChange={setDrawer}>
        <SheetContent aria-describedby={undefined} className="overflow-auto">
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          {rail}
          <div className="px-4 pb-4">{theme}</div>
        </SheetContent>
      </Dialog>
      <header className="sticky top-0 z-30 border-b border-border bg-bg/95 backdrop-blur-md">
        <div className="flex h-13 items-center gap-1 px-2 sm:gap-2 sm:px-6">
          <a href="/" aria-label="CF Intelligence" className="mr-1 lg:hidden">
            <BrandMark />
          </a>
          <div className="mr-auto min-w-0 truncate text-[13px] text-muted">
            {(!section || !training) && (
              <span className="hidden lg:inline">
                {section ? "My Training" : "Explore"}&ensp;/&ensp;
              </span>
            )}
            {profile ? (
              <span className="font-semibold text-fg">
                {info?.handle ?? profile}
              </span>
            ) : (
              training && (
                <span className="block truncate text-[11px] lg:inline lg:text-[13px]">
                  Training with {training}
                </span>
              )
            )}
            <h1
              className={cn(
                "font-semibold text-fg",
                profile ? "hidden lg:inline" : "inline",
              )}
            >
              {profile ? (
                <span className="font-normal text-subtle">&ensp;/&ensp;</span>
              ) : training ? (
                <span className="hidden font-normal text-subtle lg:inline">
                  &ensp;/&ensp;
                </span>
              ) : null}
              {title}
            </h1>
          </div>
          {filters}
          <HandleSwitcher currentHandle={h ?? undefined} />
          {sync}
          <AccountMenu />
          <div className="hidden lg:block">{theme}</div>
          <Button
            size="icon"
            variant="ghost"
            className="lg:hidden"
            aria-label="Open navigation"
            onClick={() => setDrawer(true)}
          >
            <Menu size={18} />
          </Button>
        </div>
        {tab && (
          <nav
            aria-label="Public sections"
            className="flex overflow-x-auto px-2 pb-1 lg:hidden"
          >
            {exploreLinks(true)}
          </nav>
        )}
      </header>
      <main className="mx-auto w-full max-w-[1160px] space-y-5 px-3 pt-3 pb-24 sm:px-6 sm:pt-6 lg:pb-10">
        <Indicators.Provider value={update}>{children}</Indicators.Provider>
      </main>
      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg lg:hidden"
        aria-label="Quick navigation"
      >
        {trainingLinks(true)}
        {h ? (
          <a
            className="dock-link"
            href={"/u/" + h + "/overview"}
            aria-current={tab ? "page" : undefined}
          >
            <Compass size={18} />
            Explore
          </a>
        ) : (
          <button className="dock-link" onClick={search}>
            <Compass size={18} />
            Explore
          </button>
        )}
        <button className="dock-link" onClick={() => setDrawer(true)}>
          <Menu size={18} />
          More
        </button>
      </nav>
    </div>
  );
}
