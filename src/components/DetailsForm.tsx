import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { StepTitle } from './StepTitle';
import { DESIGNATIONS, SEASONS, type CoverDataInput } from '../lib/coverData';

type Name = keyof CoverDataInput;

interface Props {
  register: UseFormRegister<CoverDataInput>;
  errors: FieldErrors<CoverDataInput>;
  /** Every required field is filled in correctly. */
  done: boolean;
  onClear: () => void;
}

function Field({
  name,
  label,
  register,
  errors,
  placeholder,
  hint,
  list,
  autoComplete = 'off',
  className = '',
}: {
  name: Name;
  label: string;
  register: Props['register'];
  errors: Props['errors'];
  placeholder?: string;
  hint?: string;
  list?: string;
  autoComplete?: string;
  className?: string;
}) {
  const err = errors[name]?.message;
  const id = `f-${name}`;
  const describedBy = [hint ? `${id}-hint` : '', err ? `${id}-err` : ''].filter(Boolean).join(' ');
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <input
        id={id}
        type="text"
        className="field"
        placeholder={placeholder}
        list={list}
        autoComplete={autoComplete}
        aria-invalid={err ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...register(name)}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      {err && (
        <p id={`${id}-err`} className="field-error">
          {String(err)}
        </p>
      )}
    </div>
  );
}

export function DetailsForm({ register, errors, done, onClear }: Props) {
  const common = { register, errors };
  return (
    <div className="relative">
      <fieldset>
        <legend className="step-title">
          <StepTitle n={2} label="Details" title="What goes on the cover?" done={done} />
        </legend>
        <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <span className="field-label" id="semester-label">
              Semester
            </span>
            <div className="grid grid-cols-2 gap-3" role="group" aria-labelledby="semester-label">
              <div>
                <label htmlFor="f-season" className="sr-only">
                  Season
                </label>
                <select id="f-season" className="field" {...register('season')}>
                  {SEASONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="f-year" className="sr-only">
                  Year
                </label>
                <input
                  id="f-year"
                  type="number"
                  inputMode="numeric"
                  min={1990}
                  max={2200}
                  className="field"
                  aria-invalid={errors.year ? true : undefined}
                  aria-describedby={errors.year ? 'f-year-err' : undefined}
                  {...register('year')}
                />
                {errors.year && (
                  <p id="f-year-err" className="field-error">
                    {String(errors.year.message)}
                  </p>
                )}
              </div>
            </div>
          </div>
          <Field
            {...common}
            name="studentName"
            label="Student name"
            className="sm:col-span-2"
            hint="For group work, separate names with commas."
            autoComplete="name"
          />
          <Field {...common} name="studentId" label="Student ID" placeholder="221-15-xxxx" />
          <div className="grid grid-cols-2 gap-3">
            <Field {...common} name="batch" label="Batch" />
            <Field {...common} name="section" label="Section" />
          </div>
          <Field {...common} name="courseCode" label="Course code" placeholder="CSE221" />
          <Field {...common} name="courseName" label="Course name" />
          <Field {...common} name="teacherName" label="Course teacher name" />
          <Field {...common} name="designation" label="Designation" list="designations" />
          <datalist id="designations">
            {DESIGNATIONS.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
          <div>
            <label htmlFor="f-submissionDate" className="field-label">
              Submission date <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id="f-submissionDate"
              type="date"
              className="field"
              {...register('submissionDate')}
            />
            <p className="mt-1 text-sm text-muted">Leave empty to print a blank date line.</p>
          </div>
        </div>
      </fieldset>
      <button type="button" onClick={onClear} className="btn-quiet absolute -top-3 right-0">
        Clear
      </button>
    </div>
  );
}
