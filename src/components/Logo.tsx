/**
 * The horizontal logo from public/CPG-Logo-Kit. The wordmark is live text rather than the kit's
 * SVG, because an SVG in an <img> can't use the page's Inter font. The descriptor is a little
 * larger than in the kit so it stays readable at this size.
 */
export function Logo({ oneColor = false }: { oneColor?: boolean }) {
  const icon = oneColor ? '04-cpg-one-color-navy-icon' : '03-cpg-icon-only';
  return (
    <span className="inline-flex items-center gap-1.5 font-extrabold">
      <img src={`/CPG-Logo-Kit/${icon}.svg`} alt="" width={52} height={52} className="size-13" />
      <span className="whitespace-nowrap">
        <span className="block text-[1.75rem] leading-[0.95] tracking-[-0.045em] text-accent">
          CPG{' '}
        </span>
        <span
          className={`mt-0.5 block text-[0.625rem] leading-none tracking-[0.04em] ${oneColor ? 'text-accent' : 'text-done'}`}
        >
          COVER PAGE GENERATOR
        </span>
      </span>
    </span>
  );
}
