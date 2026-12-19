import { useEffect, useState } from 'react';
import { Logo } from './Logo';

export interface Step {
  id: string;
  label: string;
  done: boolean;
}

/** Sticky top bar: step links (highlighting the one in view) and overall progress. */
export function Header({ steps }: { steps: Step[] }) {
  const [active, setActive] = useState<string | null>(null);
  const ids = steps.map((s) => s.id).join(' ');
  const doneCount = steps.filter((s) => s.done).length;

  useEffect(() => {
    const inView = new Set<string>();
    const order = ids.split(' ');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) inView.add(e.target.id);
          else inView.delete(e.target.id);
        }
        setActive(order.find((id) => inView.has(id)) ?? null);
      },
      // A band a third of the way down the window decides which step is current.
      { rootMargin: '-30% 0px -60% 0px' },
    );
    for (const id of order) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [ids]);

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/90 backdrop-blur">
      <div className="wrap flex h-16 items-center justify-between gap-4">
        <a href="#top" className="flex min-h-11 items-center">
          <Logo />
        </a>
        <nav aria-label="Steps" className="hidden items-center gap-7 md:flex">
          {steps.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              aria-current={active === s.id ? 'step' : undefined}
              className="group relative flex min-h-11 items-center text-sm text-body transition-colors hover:text-ink aria-[current]:text-accent"
            >
              {s.label}
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-2 h-px origin-left scale-x-0 bg-accent transition-transform duration-300 group-hover:scale-x-100 group-aria-[current]:scale-x-100"
              />
            </a>
          ))}
        </nav>
        <span className="font-mono text-xs text-muted md:hidden">
          {doneCount}/{steps.length}
          <span className="sr-only"> steps done</span>
        </span>
      </div>
      <div
        aria-hidden="true"
        className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-done transition-transform duration-500 ease-out-soft"
        style={{ transform: `scaleX(${doneCount / steps.length})` }}
      />
    </header>
  );
}
