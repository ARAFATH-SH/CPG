/**
 * The horizontal logo from public/logo-kit. The wordmark is live text rather than the kit's SVG,
 * because an SVG in an <img> can't use the page's Inter font.
 */
export function Logo({ oneColor = false }: { oneColor?: boolean }) {
  const icon = oneColor ? '04-one-color-navy-icon' : '03-icon-only';
  return (
    <span className="inline-flex items-center gap-1.5 text-[1.0625rem] leading-[1.02] font-extrabold tracking-[-0.04em]">
      <img src={`/logo-kit/${icon}.svg`} alt="" width={48} height={48} className="size-12" />
      <span>
        <span className="block text-accent">Cover Page </span>
        <span className={`block ${oneColor ? 'text-accent' : 'text-done'}`}>Generator</span>
      </span>
    </span>
  );
}
