import { Privacy } from "./views/Privacy";
import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IdentityProvider } from "./Account";
import { useProfile } from "./data";
import { isValidHandle, recordRecentHandle } from "./lib/utils";
import { ToastProvider } from "./components/ui/toast";
import { TooltipProvider } from "./components/ui/tooltip";
import { Skeleton } from "./components/ui/skeleton";
import { Landing } from "./views/Landing";
import "./index.css";

const TrainingHub = lazy(() => import("./TrainingHub"));
const Dashboard = lazy(() => import("./Dashboard"));

const query = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30000 },
  },
});

// Apply persisted theme synchronously on documentElement before React mounts
// so Radix portals inherit theme tokens without flash or CSP-disallowed inline scripts.
const initialDark = localStorage.theme === "dark";
document.documentElement.dataset.theme = initialDark ? "dark" : "light";

function subscribeLocation(update: () => void) {
  window.addEventListener("popstate", update);
  return () => window.removeEventListener("popstate", update);
}

function ProfileRoute({
  h,
  dark,
  onToggleTheme,
}: {
  h: string;
  dark: boolean;
  onToggleTheme: () => void;
}) {
  const { data: status, error, refresh } = useProfile(h);

  useEffect(() => {
    recordRecentHandle(h);
  }, [h]);

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-bg p-6">
          <Skeleton className="h-12 w-full" />
          <div className="mt-6 grid grid-cols-2 gap-4 xl:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        </div>
      }
    >
      <Dashboard
        h={h}
        status={status}
        profileError={error}
        onRefresh={refresh}
        dark={dark}
        onToggleTheme={onToggleTheme}
      />
    </Suspense>
  );
}

function App() {
  const [dark, setDark] = useState(initialDark);
  const pathname = useSyncExternalStore(
    subscribeLocation,
    () => location.pathname + location.search,
  );

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);

  const parts = pathname.split("?")[0].split("/");
  const h = isValidHandle(parts[2] ?? "") ? parts[2] : "";
  const compareMode = parts[1] === "compare";

  function toggleTheme() {
    setDark((prev) => {
      const next = !prev;
      localStorage.theme = next ? "dark" : "light";
      document.documentElement.dataset.theme = next ? "dark" : "light";
      return next;
    });
  }

  if (parts[1] === "privacy") return <Privacy />;
  const legacy =
    parts[1] === "u" && h && ["practice", "revision"].includes(parts[3]);
  if (parts[1] === "training" || legacy) {
    return (
      <Suspense fallback={<Skeleton className="h-16" />}>
        <TrainingHub
          legacy={legacy ? h.toLowerCase() : null}
          section={legacy ? parts[3] : parts[2]}
          dark={dark}
          toggleTheme={toggleTheme}
        />
      </Suspense>
    );
  }
  if (h && (parts[1] === "u" || compareMode)) {
    return (
      <ProfileRoute
        key={h.toLowerCase()}
        h={h}
        dark={dark}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <Landing
      compareMode={compareMode}
      dark={dark}
      onToggleTheme={toggleTheme}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={query}>
    <TooltipProvider delayDuration={250}>
      <ToastProvider>
        <IdentityProvider>
          <App />
        </IdentityProvider>
      </ToastProvider>
    </TooltipProvider>
  </QueryClientProvider>,
);
