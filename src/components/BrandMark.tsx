export function BrandMark({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        width="32"
        height="32"
        rx="7"
        className="fill-fg dark:fill-[#141419]"
      />
      <rect
        x="0.5"
        y="0.5"
        width="31"
        height="31"
        rx="6.5"
        className="stroke-border"
      />
      <rect x="7" y="18" width="4" height="7" rx="1" fill="#71717A" />
      <rect x="14" y="13" width="4" height="12" rx="1" fill="#0D9488" />
      <rect x="21" y="7" width="4" height="18" rx="1" fill="#2DD4BF" />
    </svg>
  );
}
