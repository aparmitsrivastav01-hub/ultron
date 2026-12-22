export default function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-2.5 ${className ?? ""}`}
      aria-label="ULTRON"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.2" opacity="0.45" />
        <circle cx="10" cy="10" r="2.4" fill="currentColor" />
        <circle cx="10" cy="2" r="1.2" fill="currentColor" opacity="0.7" />
        <circle cx="17" cy="14.5" r="1.2" fill="currentColor" opacity="0.7" />
        <circle cx="3" cy="14.5" r="1.2" fill="currentColor" opacity="0.7" />
      </svg>
      <span className="text-[15px] font-semibold tracking-[0.16em]">
        ULTRON
      </span>
    </span>
  );
}
