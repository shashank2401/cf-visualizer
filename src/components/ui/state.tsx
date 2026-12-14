import type { ReactNode } from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import { Button } from "./button";
import { cn } from "../../lib/utils";

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-surface/40 px-6 py-10 text-center",
        className,
      )}
    >
      <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-md border border-border bg-card text-muted">
        <Inbox className="h-4 w-4" />
      </div>
      <p className="text-sm font-medium text-fg">{title}</p>
      {description && (
        <p className="mt-1 max-w-md text-xs leading-relaxed text-muted">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-negative/30 bg-negative-soft px-4 py-3 text-sm text-fg",
        className,
      )}
    >
      <div className="flex items-center gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0 text-negative" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </Button>
      )}
    </div>
  );
}

export function MetricCard({
  label,
  value,
  subtext,
  valueClassName,
  tooltip,
}: {
  label: string;
  value: ReactNode;
  subtext?: ReactNode;
  valueClassName?: string;
  tooltip?: ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-1 bg-card px-4 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted">
          {label}
        </span>
        {tooltip}
      </div>
      <div
        className={cn(
          "font-mono text-2xl font-semibold tracking-tight text-fg tabular-nums",
          valueClassName,
        )}
      >
        {value}
      </div>
      {subtext && (
        <div className="text-xs text-muted truncate">{subtext}</div>
      )}
    </div>
  );
}
