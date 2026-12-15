import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "border-border bg-surface text-fg-secondary",
        accent: "border-accent/25 bg-accent-soft text-accent",
        coaching: "border-coaching/20 bg-coaching-soft text-coaching",
        positive: "border-positive/25 bg-positive-soft text-positive",
        warning: "border-warning/25 bg-warning-soft text-warning",
        negative: "border-negative/25 bg-negative-soft text-negative",
        outline: "border-border bg-transparent text-muted",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export type BadgeProps = HTMLAttributes<HTMLSpanElement> &
  VariantProps<typeof badgeVariants>;

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
