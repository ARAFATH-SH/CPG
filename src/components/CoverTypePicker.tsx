import { StepTitle, Tick } from './StepTitle';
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
        <StepTitle
          n={1}
          label="Cover type"
          title="Which cover do you need?"
          done={value !== null}
        />
      </legend>
      <div className="grid grid-cols-2 gap-3">
        {COVER_TYPES.map((t) => (
          <label
            key={t}
            className="group relative flex min-h-24 cursor-pointer flex-col justify-between gap-3 rounded-2xl border border-field/60 bg-surface p-4 transition duration-200 hover:-translate-y-0.5 hover:border-accent has-checked:border-accent has-checked:bg-accent has-checked:text-accent-ink sm:p-5 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
          >
            <input
              type="radio"
              name="coverType"
              value={t}
              checked={value === t}
              onChange={() => onChange(t)}
              className="sr-only"
            />
            <span className="pr-7 leading-snug font-semibold tracking-[-0.01em]">
              {COVER_TITLES[t]}
            </span>
            <span className="text-sm text-muted transition-colors group-has-checked:text-accent-ink/75">
              {HINTS[t]}
            </span>
            {value === t && (
              <span aria-hidden="true" className="absolute top-4 right-4 sm:top-5 sm:right-5">
                <Tick className="bg-accent-ink! text-accent!" />
              </span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
