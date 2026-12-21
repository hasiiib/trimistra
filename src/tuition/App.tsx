import { useEffect, useRef, useState } from "react";
import { CalculatorForm } from "./components/CalculatorForm";
import { PaySlip } from "./components/PaySlip";
import { validateForm, type FormErrors, type FormValues, type ParsedForm } from "./lib/form";
import { formatDate, todayInDhaka } from "./lib/format";
import { saveToHistory, loadHistory, clearHistory } from "./lib/history";
import { currentTrimester, paymentRules, policy } from "./lib/policy";

const emptyForm = (): FormValues => ({
  studentId: "",
  credits: "",
  firstRetakeCredits: "",
  nonWaivableCredits: "",
  feePerCredit: "",
  spouse: "",
  other: "",
  otherPercent: "",
  alreadyPaid: "",
  late: [],
  trimesterId: currentTrimester(todayInDhaka())?.id ?? "",
});

/** These are checked against each other, so editing one clears errors on all. */
const CREDIT_FIELDS = ["credits", "firstRetakeCredits", "nonWaivableCredits"] as const;

export function App() {
  const [values, setValues] = useState(emptyForm);
  const [errors, setErrors] = useState<FormErrors>({});
  const [result, setResult] = useState<ParsedForm | null>(null);
  const [stale, setStale] = useState(false);
  const [history, setHistory] = useState(loadHistory);
  const [submissions, setSubmissions] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const slipRef = useRef<HTMLHeadingElement>(null);

  // After each Calculate, move to the slip, or to the first field to fix.
  useEffect(() => {
    if (submissions === 0) return;
    const invalid = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    const target = invalid?.matches("fieldset") ? invalid.querySelector("input") : invalid;
    (target ?? slipRef.current)?.focus();
  }, [submissions]);

  function change(patch: Partial<FormValues>) {
    setValues((v) => ({ ...v, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      for (const key of Object.keys(patch) as (keyof FormValues)[]) delete next[key];
      if (CREDIT_FIELDS.some((key) => key in patch)) for (const key of CREDIT_FIELDS) delete next[key];
      return next;
    });
    setStale(true);
  }

  function calculate() {
    const { errors, data } = validateForm(values);
    setErrors(errors);
    if (data) {
      setResult(data);
      setStale(false);
      setHistory(saveToHistory(values.studentId));
    }
    setSubmissions((n) => n + 1);
  }

  function reset() {
    setValues(emptyForm());
    setErrors({});
    setResult(null);
    setStale(false);
    formRef.current?.querySelector("input")?.focus();
  }

  const trimester = policy.trimesters.find((t) => t.id === values.trimesterId);

  return (
    <main>
      <div className="section-top">
        <span className="eyebrow">TUITION FEE CALCULATOR</span>
        {trimester && <span className="pill">{trimester.name}</span>}
      </div>
      <h1>Plan your payments</h1>
      <p className="muted">
        See how much to pay by each deadline so you don’t get the Tk. {paymentRules(values.trimesterId).lateFine} late fine. This is an
        unofficial estimate, made independently of UIU.
      </p>

      {policy.problems.length > 0 && (
        <div className="notice" role="status">
          <strong>A rule or date here may be out of date</strong>
          <p>
            UIU has changed something this calculator could not read automatically. Check{" "}
            {policy.problems.map((p, i) => (
              <span key={p.url}>
                {i > 0 && ", "}
                <a href={p.url} target="_blank" rel="noreferrer">
                  {p.title}
                </a>
              </span>
            ))}{" "}
            before you pay.
          </p>
        </div>
      )}

      <div className="fee-layout">
        <CalculatorForm
          ref={formRef}
          values={values}
          errors={errors}
          history={history}
          onChange={change}
          onSubmit={calculate}
          onReset={reset}
          onClearHistory={() => {
            clearHistory();
            setHistory(loadHistory());
          }}
        />
        <PaySlip ref={slipRef} result={result} stale={stale} today={todayInDhaka()} />
      </div>

      <footer className="panel fee-notes">
        <div className="panel-title">About this estimate</div>
        <p>
          This calculator provides an estimate based on the inputs and the UIU policy settings currently configured. It
          is not an official UIU bill. Scholarship/waiver eligibility, cohort-specific registration payment, deadlines,
          and late fees must be confirmed with UIU Finance &amp; Accounts or the Registrar’s Office. Other charges, such
          as transport or gymnasium fees, are not included. B. Pharm runs on semesters and is not covered.
        </p>
        <p>
          UIU’s fees page, waiver policy and academic calendar are checked every day. Last recorded check: <time dateTime={policy.lastVerifiedAt}>{formatDate(policy.lastVerifiedAt)}</time>.
          The rules come from these UIU pages:
        </p>
        <ul>
          {policy.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer">
                {s.name}
              </a>
            </li>
          ))}
        </ul>
      </footer>

      <div className="nav">
        <a className="secondary back" href="/">
          ← Back
        </a>
      </div>
    </main>
  );
}
