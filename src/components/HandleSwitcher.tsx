import { useEffect, useState } from "react";
import { ArrowRight, GitCompareArrows, History, Search } from "lucide-react";
import {
  getRecentHandles,
  isValidHandle,
  recordRecentHandle,
} from "../lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

const SAMPLE_HANDLES = ["tourist", "shashank2401", "Petr"];

export function HandleSwitcher({
  currentHandle,
  enableShortcut = true,
}: {
  currentHandle?: string;
  enableShortcut?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    if (!enableShortcut) return;
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openDialog();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("cf-search", openDialog);
    return () => {
      window.removeEventListener("cf-search", openDialog);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [enableShortcut]);

  function openDialog() {
    setRecent(getRecentHandles());
    setQuery("");
    setError("");
    setOpen(true);
  }

  function go(handleName: string, mode: "profile" | "compare" = "profile") {
    const clean = handleName.trim();
    if (!isValidHandle(clean)) {
      setError(
        "Enter a valid Codeforces handle (1–24 letters, digits, _, ., -)",
      );
      return;
    }
    recordRecentHandle(clean);
    setOpen(false);
    setQuery("");
    setError("");
    if (mode === "compare" && currentHandle) {
      location.assign("/compare/" + currentHandle + "/" + clean);
    } else {
      location.assign("/u/" + clean);
    }
  }

  const trimmed = query.trim();

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        aria-label="Explore a public profile"
        className="flex h-8 max-lg:w-8 max-lg:px-2 max-lg:border-transparent max-lg:bg-transparent items-center justify-between gap-2 rounded-md border border-border bg-surface/70 px-2.5 text-xs text-muted transition-colors hover:border-border-strong hover:bg-surface hover:text-fg cursor-pointer"
      >
        <span className="flex items-center gap-2 truncate">
          <Search className="h-3.5 w-3.5 shrink-0 text-subtle" />
          <span className="hidden lg:inline">Search or jump…</span>
        </span>
        <kbd className="hidden rounded border border-border bg-card px-1.5 py-0.5  text-[10px] text-subtle lg:inline-block">
          ⌘K
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="p-0 overflow-auto">
          <DialogHeader className="sr-only">
            <DialogTitle>Explore a public profile</DialogTitle>
            <DialogDescription>
              Jump directly to any public Codeforces handle or compare against
              the current profile. This does not switch My Training.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              go(query);
            }}
            className="flex items-center gap-2.5 border-b border-border px-4 py-3"
          >
            <Search className="h-4 w-4 shrink-0 text-subtle" />
            <input
              autoFocus
              type="text"
              value={query}
              aria-label="Enter Codeforces handle"
              placeholder="Enter Codeforces handle…"
              onChange={(e) => {
                setQuery(e.target.value);
                if (error) setError("");
              }}
              className="w-full bg-transparent text-sm text-fg placeholder:text-subtle focus:outline-none"
            />
          </form>

          <div className="p-2">
            {error && (
              <p role="alert" className="px-2.5 py-1.5 text-xs text-negative">
                {error}
              </p>
            )}

            {trimmed && (
              <div className="mb-2 space-y-1">
                <button
                  type="button"
                  onClick={() => go(trimmed, "profile")}
                  className="flex w-full items-center justify-between rounded-md bg-accent-soft px-2.5 py-2 text-left text-xs font-medium text-accent transition-colors hover:opacity-90 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <ArrowRight className="h-3.5 w-3.5" />
                    Analyze <span className="">{trimmed}</span>
                  </span>
                  <span className=" text-[10px]">Enter</span>
                </button>
                {currentHandle &&
                  currentHandle.toLowerCase() !== trimmed.toLowerCase() && (
                    <button
                      type="button"
                      onClick={() => go(trimmed, "compare")}
                      className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs text-fg transition-colors hover:bg-surface cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <GitCompareArrows className="h-3.5 w-3.5 text-muted" />
                        Compare <span className="">
                          {currentHandle}
                        </span> vs <span className="">{trimmed}</span>
                      </span>
                    </button>
                  )}
              </div>
            )}

            <div className="mb-2 grid grid-cols-2 gap-1">
              {["Today", "Practice", "Revision", "Progress"].map((label, i) => (
                <a
                  className="rounded-lg bg-surface p-2.5 text-xs font-medium hover:text-accent"
                  key={label}
                  href={i ? "/training/" + label.toLowerCase() : "/training"}
                >
                  {label}
                </a>
              ))}
            </div>
            {recent.length > 0 && (
              <div className="mb-2">
                <div className="px-2.5 py-1 eyebrow">Recent handles</div>
                <div className="space-y-0.5">
                  {recent.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => go(name)}
                      className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs text-fg transition-colors hover:bg-surface cursor-pointer"
                    >
                      <span className="flex items-center gap-2 ">
                        <History className="h-3.5 w-3.5 text-subtle" />
                        {name}
                      </span>
                      {currentHandle?.toLowerCase() === name.toLowerCase() && (
                        <span className="text-[11px] text-accent">Current</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="px-2.5 py-1 eyebrow">Public profiles</div>
              <div className="flex flex-wrap gap-1.5 px-2 py-1.5">
                {SAMPLE_HANDLES.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => go(name)}
                    className="rounded-md border border-border bg-surface px-2.5 py-1  text-xs text-fg transition-colors hover:border-border-strong hover:bg-card cursor-pointer"
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
