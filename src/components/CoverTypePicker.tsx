import { COVER_TITLES, COVER_TYPES, type CoverType } from '../lib/coverData';

const HINTS: Record<CoverType, string> = {
  theory: 'Out of 5',
  labPerformance: 'Out of 10',
  labReport: 'Out of 25',
  labFinal: 'Out of 40',
};

export function CoverTypePicker({
  value,
  onChange,
}: {
  value: CoverType | null;
  onChange: (t: CoverType) => void;
}) {
  return (
    <fieldset>
      <legend className="step-title">
        <span className="step-num" aria-hidden="true">
          1
        </span>
        Cover type
      </legend>
      <div className="grid grid-cols-2 gap-3">
        {COVER_TYPES.map((t) => (
          <label
            key={t}
            className="relative flex min-h-16 cursor-pointer flex-col justify-center rounded-lg border border-line bg-surface px-4 py-3 transition-colors hover:border-accent has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
          >
            <input
              type="radio"
              name="coverType"
              value={t}
              checked={value === t}
              onChange={() => onChange(t)}
              className="sr-only"
            />
            <span className="font-medium leading-snug">{COVER_TITLES[t]}</span>
            <span className="text-sm text-muted">{HINTS[t]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
