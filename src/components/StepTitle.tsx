/** Contents of a step's legend or heading: "01 / Label", a tick when done, then the title. */
export function StepTitle({
  n,
  label,
  title,
  done = false,
}: {
  n: number;
  label: string;
  title: string;
  done?: boolean;
}) {
  return (
    <>
      <span className="eyebrow mb-3 flex h-5 items-center gap-2.5 tracking-[0.08em]">
        <span aria-hidden="true">0{n} /</span> {label}
        {done && <Tick />}
      </span>
      {title}
    </>
  );
}

export function Tick({ className = '' }: { className?: string }) {
  return (
    <span
      className={`grid size-5 shrink-0 animate-pop place-items-center rounded-full bg-done text-white ${className}`}
    >
      <svg viewBox="0 0 12 12" className="size-3" fill="none" aria-hidden="true">
        <path d="M2.5 6.5 5 9l4.5-5.5" stroke="currentColor" strokeWidth="1.6" />
      </svg>
      <span className="sr-only">Done</span>
    </span>
  );
}
