const FACTS = [
  ['4', 'cover types'],
  ['PDF + Word', 'in and out'],
  ['50 MB', 'upload limit'],
  ['None', 'accounts needed'],
] as const;

const delay = (ms: number) => ({ animationDelay: `${ms}ms` });

export function Hero() {
  return (
    <section id="top" className="overflow-hidden border-b border-line">
      <div className="wrap grid items-center gap-12 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_300px] lg:py-24">
        <div>
          <p className="eyebrow flex animate-rise items-center gap-2.5">
            <span aria-hidden="true" className="flex">
              <span className="h-0.5 w-5 bg-accent" />
              <span className="h-0.5 w-2.5 bg-done" />
            </span>
            Assignments · Lab reports
          </p>
          <h1
            className="mt-5 max-w-[12ch] animate-rise text-[clamp(2.6rem,8.5vw,4.5rem)] leading-[0.98] font-bold tracking-[-0.05em]"
            style={delay(70)}
          >
            Put the right cover on your report
          </h1>
          <p
            className="mt-6 max-w-[56ch] animate-rise text-lg leading-relaxed text-body"
            style={delay(140)}
          >
            Pick a cover type, fill in your details and add your file. You get it back with the
            cover as page one and everything else unchanged.
          </p>
          <div className="mt-8 flex animate-rise flex-wrap gap-3" style={delay(210)}>
            <a href="#cover-type" className="btn-primary">
              Make a cover page
              <span aria-hidden="true" className="arrow">
                →
              </span>
            </a>
            <a href="#upload" className="btn-secondary">
              Add your report
              <span aria-hidden="true" className="arrow arrow-down">
                ↓
              </span>
            </a>
          </div>
          <dl
            className="mt-12 grid animate-rise grid-cols-2 gap-x-9 gap-y-5 sm:flex sm:flex-wrap"
            style={delay(280)}
          >
            {FACTS.map(([value, label]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div
          aria-hidden="true"
          className="stack relative hidden aspect-[612/792] w-[260px] lg:block"
        >
          <div className="sheet sheet-back" />
          <div className="sheet sheet-mid" />
          <div className="sheet sheet-cover flex flex-col items-center p-7">
            <span className="mt-3 size-9 rounded-full border-2 border-accent" />
            <span className="mt-5 h-2.5 w-36 rounded-full bg-accent" />
            <span className="mt-2.5 h-1.5 w-20 rounded-full bg-neutral-300" />
            <span className="mt-7 grid w-full grid-cols-4 border-t border-l border-neutral-300">
              {Array.from({ length: 12 }, (_, i) => (
                <span key={i} className="h-5 border-r border-b border-neutral-300" />
              ))}
            </span>
            <span className="mt-auto grid w-full gap-2.5">
              {['w-4/5', 'w-3/5', 'w-2/3', 'w-1/2'].map((w) => (
                <span key={w} className={`h-1.5 rounded-full bg-neutral-300 ${w}`} />
              ))}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
