import type { Ref } from "react";
import type { LateStage } from "../lib/calculator";
import type { FormErrors, FormValues, YesNo } from "../lib/form";
import { formatTaka } from "../lib/format";
import { paymentRules, policy } from "../lib/policy";
import { StudentIdField } from "./StudentIdField";

const LATE_OPTIONS: [LateStage, string][] = [
  ["registration", "Late registration"],
  ["first", "1st installment late"],
  ["second", "2nd installment late"],
  ["third", "3rd installment late"],
];

interface Props {
  ref: Ref<HTMLFormElement>;
  values: FormValues;
  errors: FormErrors;
  history: string[];
  onChange: (patch: Partial<FormValues>) => void;
  onSubmit: () => void;
  onReset: () => void;
  onClearHistory: () => void;
}

export function CalculatorForm({ ref, values, errors, history, onChange, onSubmit, onReset, onClearHistory }: Props) {
  return (
    <form
      ref={ref}
      className="panel"
      noValidate
      aria-label="Your trimester"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="panel-title">Your trimester</div>
      <StudentIdField
        value={values.studentId}
        error={errors.studentId}
        history={history}
        onChange={(studentId) => onChange({ studentId })}
        onClearHistory={onClearHistory}
      />

      <p className="current-trimester">
        <span>Trimester</span>
        <strong>{policy.trimesters.find((t) => t.id === values.trimesterId)?.name ?? "Next calendar not published yet"}</strong>
      </p>

      <div className="pair">
        <NumberField
          id="credits"
          label="Registered credits"
          value={values.credits}
          error={errors.credits}
          onChange={(credits) => onChange({ credits })}
        />
        <NumberField
          id="feePerCredit"
          label="Fee per credit (Tk.)"
          hint={`UIU now lists ${formatTaka(policy.publishedFeePerCredit)}. Use your own rate.`}
          value={values.feePerCredit}
          error={errors.feePerCredit}
          onChange={(feePerCredit) => onChange({ feePerCredit })}
        />
      </div>

      <div className="panel-title">Retakes, waivers and scholarships</div>
      <NumberField
        id="firstRetakeCredits"
        label="First-time Retake/Repeat Credits (optional)"
        hint={`Only for courses you are retaking or repeating for the first time. These get ${policy.firstRetakeReductionPercent}% off, but no waiver or scholarship.`}
        value={values.firstRetakeCredits}
        error={errors.firstRetakeCredits}
        onChange={(firstRetakeCredits) => onChange({ firstRetakeCredits })}
      />
      <NumberField
        id="nonWaivableCredits"
        label="Credits Not Eligible for Regular Waiver/Scholarship (optional)"
        hint="Thesis, project or capstone, internship, and second or later retakes, all at full fee. Don’t count first-time retakes again here."
        value={values.nonWaivableCredits}
        error={errors.nonWaivableCredits}
        onChange={(nonWaivableCredits) => onChange({ nonWaivableCredits })}
      />

      <div className="pair">
        <YesNoField
          name="spouse"
          label="Spouse waiver?"
          value={values.spouse}
          error={errors.spouse}
          onChange={(spouse) => onChange({ spouse })}
        />
        <YesNoField
          name="other"
          label="Other scholarship or waiver?"
          value={values.other}
          error={errors.other}
          onChange={(other) => onChange({ other })}
        />
      </div>
      {values.other === "yes" && (
        <NumberField
          id="otherPercent"
          label="Scholarship or waiver percentage"
          hint="If you have both, enter only the higher one. They can’t be combined."
          value={values.otherPercent}
          error={errors.otherPercent}
          onChange={(otherPercent) => onChange({ otherPercent })}
        />
      )}
      <div className="panel-title">Payments so far</div>
      <NumberField
        id="alreadyPaid"
        label="Already paid this trimester (Tk., optional)"
        hint="Include your registration payment."
        value={values.alreadyPaid}
        error={errors.alreadyPaid}
        onChange={(alreadyPaid) => onChange({ alreadyPaid })}
      />

      <fieldset className="field" aria-describedby="late-note">
        <legend>Late fines (optional)</legend>
        <div className="day-filter">
          {LATE_OPTIONS.map(([stage, label]) => (
            <label className="filter-pill" key={stage}>
              <input
                type="checkbox"
                checked={values.late.includes(stage)}
                onChange={(e) =>
                  onChange({ late: e.target.checked ? [...values.late, stage] : values.late.filter((s) => s !== stage) })
                }
              />
              {label}
            </label>
          ))}
        </div>
        <p id="late-note" className="hint">
          Tick each one you were late for. Each adds {formatTaka(paymentRules(values.trimesterId).lateFine)} to your total.
        </p>
      </fieldset>

      <div className="actions">
        <button type="submit" className="primary">
          Calculate
        </button>
        <button type="button" className="secondary" onClick={onReset}>
          Reset
        </button>
      </div>
    </form>
  );
}

interface NumberFieldProps {
  id: string;
  label: string;
  hint?: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}

function NumberField({ id, label, hint, value, error, onChange }: NumberFieldProps) {
  const note = error ?? hint;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-invalid={!!error}
        aria-describedby={note ? `${id}-note` : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {note && (
        <p id={`${id}-note`} className={error ? "error" : "hint"}>
          {note}
        </p>
      )}
    </div>
  );
}

interface YesNoFieldProps {
  name: string;
  label: string;
  value: YesNo;
  error?: string;
  onChange: (value: YesNo) => void;
}

function YesNoField({ name, label, value, error, onChange }: YesNoFieldProps) {
  return (
    <fieldset className="field" aria-invalid={!!error} aria-describedby={error ? `${name}-note` : undefined}>
      <legend>{label}</legend>
      <div className="day-filter">
        {(["yes", "no"] as const).map((option) => (
          <label className="filter-pill" key={option}>
            <input type="radio" name={name} checked={value === option} onChange={() => onChange(option)} />
            {option === "yes" ? "Yes" : "No"}
          </label>
        ))}
      </div>
      {error && (
        <p id={`${name}-note`} className="error">
          {error}
        </p>
      )}
    </fieldset>
  );
}
