import type { ReactNode, Ref } from "react";
import { calculateFees, calculateInstallments, type FeeBreakdown, type PaymentPlan, type Stage, type StageId } from "../lib/calculator";
import type { ParsedForm } from "../lib/form";
import { formatCredits, formatDate, formatNumber, formatTaka } from "../lib/format";
import { findRegistrationRule, paymentRules, policy, type PaymentRules } from "../lib/policy";

const STAGE_NAMES: Record<StageId, string> = {
  registration: "Registration",
  first: "1st installment",
  second: "2nd installment",
  third: "3rd installment",
  fine: "Fine for the 3rd installment",
};

interface Props {
  ref: Ref<HTMLHeadingElement>;
  result: ParsedForm | null;
  stale: boolean;
  today: string;
}

export function PaySlip({ ref, result, stale, today }: Props) {
  if (!result) {
    return (
      <section className="panel blank" aria-label="Your payment plan">
        <div className="panel-title">No payment plan yet</div>
        <p className="muted">Fill in the form and choose Calculate. Your fee and the amount to pay by each deadline will appear here.</p>
        {["Registration", "1st installment", "2nd installment", "3rd installment"].map((name) => (
          <div className="stub" key={name} aria-hidden="true">
            <span>{name}</span>
            <span className="rule" />
          </div>
        ))}
      </section>
    );
  }

  const fees = calculateFees({
    credits: result.credits,
    feePerCredit: result.feePerCredit,
    firstRetakeCredits: result.firstRetakeCredits,
    nonWaivableCredits: result.nonWaivableCredits,
    spousePercent: result.hasSpouseWaiver ? policy.spouseWaiverPercent : 0,
    otherWaiverPercent: result.otherPercent,
  });
  const rules = paymentRules(result.trimesterId);
  const rule = findRegistrationRule(Number(result.batch), rules.registrationRules);
  const trimester = policy.trimesters.find((t) => t.id === result.trimesterId);
  const deadlineOf = (id: StageId) =>
    id === "registration" || id === "fine" ? undefined : trimester?.deadlines[{ first: 0, second: 1, third: 2 }[id]];
  const hasPassed = (id: StageId) => today > (deadlineOf(id) ?? today);
  const plan = calculateInstallments(fees.total, rule?.registrationPayment ?? 0, rules, {
    alreadyPaid: result.alreadyPaid,
    late: result.late,
    passed: (["first", "second", "third"] as const).filter(hasPassed),
  });
  const paid = result.alreadyPaid ?? 0;

  return (
    <section className="slip" aria-labelledby="slip-title">
      <div className="panel">
        {stale && (
          <p className="notice" role="status">
            You changed the form. Choose Calculate to update this plan.
          </p>
        )}
        <div className="slip-head">
          <h2 id="slip-title" ref={ref} tabIndex={-1}>
            Your payment plan
          </h2>
          <span className="pill">Total: {formatTaka(plan.totalDue)}</span>
        </div>
        <p className="muted">
          Batch {result.batch}, {trimester?.name ?? "dates not set"}
        </p>

        {paid > 0 && <Progress paid={paid} total={plan.totalDue} stages={plan.stages} />}

        <ol className="stubs">
          {plan.stages.map((stage) => (
            <Stub key={stage.id} stage={stage} deadline={deadlineOf(stage.id)} passed={hasPassed(stage.id)} paid={paid} lateFine={rules.lateFine} />
          ))}
        </ol>
        {trimester ? (
          <p className="after-stubs">
            Dates are from the <a href={trimester.sourceUrl} target="_blank" rel="noreferrer">{trimester.name} calendar</a>.
            UIU can revise them.
          </p>
        ) : (
          <p className="after-stubs">
            Find your installment dates in the <a href="https://www.uiu.ac.bd/academics/calendar/" target="_blank" rel="noreferrer">UIU academic calendar</a>.
          </p>
        )}
      </div>

      <Breakdown input={result} fees={fees} plan={plan} lateFine={rules.lateFine} />
      <Notices input={result} fees={fees} fines={plan.fines} rules={rules} hasRule={rule !== null} registrationPayment={rule?.registrationPayment ?? 0} />
    </section>
  );
}

function Progress({ paid, total, stages }: { paid: number; total: number; stages: Stage[] }) {
  const percent = (n: number) => Math.min(100, (n / total) * 100);
  return (
    <div className="progress">
      <div
        className="track"
        role="progressbar"
        aria-label="Paid so far"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={Math.min(paid, total)}
        aria-valuetext={`${formatTaka(paid)} of ${formatTaka(total)}`}
      >
        <span className="fill" style={{ width: `${percent(paid)}%` }} />
        {stages.slice(0, -1).map((s) => (
          <span key={s.id} className="tick" style={{ left: `${percent(s.target)}%` }} />
        ))}
      </div>
      <p>
        {paid >= total ? "Paid in full: " : "Paid so far: "}
        <strong>{formatTaka(paid)}</strong> of {formatTaka(total)}
      </p>
    </div>
  );
}

function Stub({ stage, deadline, passed, paid, lateFine }: { stage: Stage; deadline?: string; passed: boolean; paid: number; lateFine: number }) {
  const name = STAGE_NAMES[stage.id];
  const done = stage.stillNeeded === 0;
  const isInstallment = stage.id !== "registration" && stage.id !== "fine";
  const fine = formatTaka(lateFine);

  return (
    <li className={`stub${done ? " done" : ""}`}>
      <div className="stub-head">
        <h3>{name}</h3>
        <p>
          {stage.id === "registration" ? (
            "When you register"
          ) : stage.id === "fine" ? (
            "With anything you still owe"
          ) : deadline ? (
            <>
              By <time dateTime={deadline}>{formatDate(deadline)}</time>
            </>
          ) : (
            "Date not set"
          )}
        </p>
      </div>
      <p className="amount">
        <span className="caption">{done ? "Nothing more to pay" : "Pay at this stage"}</span>
        <strong>{formatTaka(stage.payAtThisStage)}</strong>
      </p>
      <p className="detail">
        {isInstallment ? `By the ${name} deadline` : stage.id === "fine" ? "To clear your bill" : "At registration"}, your total paid should reach{" "}
        <b>{formatTaka(stage.target)}</b>. {paid > 0 && <>You have paid {formatTaka(paid)}. </>}
        You still need to pay <b>{formatTaka(stage.stillNeeded)}</b>
        {stage.stillNeeded > stage.payAtThisStage && ", including the earlier stages"}.
        {stage.finesIncluded > 0 && <> Your total now includes {formatTaka(stage.finesIncluded)} in late fines.</>}
      </p>
      {stage.late && (
        <p className="fine">
          {fine} late fine added to your total{stage.id !== "registration" && ", counted from the next payment"}.
        </p>
      )}
      {isInstallment && !stage.late && !done && (
        <p className={passed ? "fine" : "detail"}>
          {passed
            ? `This date has passed. If you had not paid ${formatTaka(stage.target)} by then, tick “${name} late” in the form to add the ${fine} fine.`
            : `Missing this can add a ${fine} fine.`}
        </p>
      )}
    </li>
  );
}

function Breakdown({ input, fees, plan, lateFine }: { input: ParsedForm; fees: FeeBreakdown; plan: PaymentPlan; lateFine: number }) {
  const hasSpecialCredits = input.firstRetakeCredits > 0 || input.nonWaivableCredits > 0;
  const atFullRate = (credits: number) => `${formatCredits(credits)} at ${formatTaka(input.feePerCredit)} each`;
  return (
    <div className="panel">
      <h3>How the fee adds up</h3>
      <dl>
        {(fees.regularCredits > 0 || !hasSpecialCredits) && (
          <Line label={hasSpecialCredits ? "Regular eligible tuition" : "Tuition"} note={atFullRate(fees.regularCredits)}>
            {formatTaka(fees.regularTuition)}
          </Line>
        )}
        {fees.spouseAmount > 0 && (
          <>
            <Line
              label="Spouse waiver"
              note={`${policy.spouseWaiverPercent}% of ${formatTaka(fees.regularTuition)}, all ${hasSpecialCredits ? "regular " : ""}credits`}
            >
              −{formatTaka(fees.spouseAmount)}
            </Line>
            <Line label={hasSpecialCredits ? "Regular tuition after spouse waiver" : "Tuition after spouse waiver"}>
              {formatTaka(fees.tuitionAfterSpouse)}
            </Line>
          </>
        )}
        {fees.secondAwardPercent > 0 && fees.secondAwardCredits > 0 && (
          <Line
            label="Scholarship or other waiver"
            note={`${formatNumber(fees.secondAwardPercent)}% of ${formatTaka(fees.secondAwardBase)}, on ${formatCredits(fees.secondAwardCredits)}`}
          >
            −{formatTaka(fees.secondAwardAmount)}
          </Line>
        )}
        {input.firstRetakeCredits > 0 && (
          <>
            <Line label="First-time retake/repeat tuition" note={atFullRate(input.firstRetakeCredits)}>
              {formatTaka(fees.firstRetakeTuition)}
            </Line>
            <Line label="First-time retake/repeat reduction" note={`${policy.firstRetakeReductionPercent}%, first attempt only`}>
              −{formatTaka(fees.firstRetakeReduction)}
            </Line>
          </>
        )}
        {input.nonWaivableCredits > 0 && (
          <Line label="Non-waivable course tuition" note={`${atFullRate(input.nonWaivableCredits)}, no discount`}>
            {formatTaka(fees.nonWaivableTuition)}
          </Line>
        )}
        <Line label="Final payable tuition">{formatTaka(fees.netTuition)}</Line>
        <Line label="Trimester fee" note="Never discounted">
          {formatTaka(fees.trimesterFee)}
        </Line>
        {plan.fines > 0 && (
          <Line
            label="Late fines"
            note={`${plan.lateFor.map((id) => STAGE_NAMES[id]).join(", ")}, ${formatTaka(lateFine)} each`}
          >
            {formatTaka(plan.fines)}
          </Line>
        )}
        <Line label="Total for the trimester" total>
          {formatTaka(plan.totalDue)}
        </Line>
      </dl>
    </div>
  );
}

function Line({ label, note, total, children }: { label: string; note?: string; total?: boolean; children: ReactNode }) {
  return (
    <div className={total ? "line total" : "line"}>
      <dt>
        {label}
        {note && <small>{note}</small>}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

interface NoticesProps {
  input: ParsedForm;
  fees: FeeBreakdown;
  fines: number;
  rules: PaymentRules;
  hasRule: boolean;
  registrationPayment: number;
}

function Notices({ input, fees, fines, rules, hasRule, registrationPayment }: NoticesProps) {
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  const milestones = `${percent(rules.installmentRates[0])}, ${percent(rules.installmentRates[0] + rules.installmentRates[1])} and 100%`;
  const payingBatch = rules.registrationRules.find((r) => r.registrationPayment > 0)?.cohortFrom;
  const gpa = policy.spouseMinimumGpa.toFixed(2);
  const { undergraduate, graduate } = policy.waiverMinimumCredits;
  const gpaBatch = policy.spouseInitialGpaFromBatch;
  const hasSecondAward = fees.secondAwardPercent > 0;
  const hasAward = input.hasSpouseWaiver || hasSecondAward;
  const notices: { title: string; text: string }[] = [];

  if (!hasRule)
    notices.push({
      title: "No registration rule for your batch",
      text: `The milestones above assume ${milestones} of the whole bill. Confirm the rule with UIU.`,
    });
  else if (registrationPayment === 0)
    notices.push({
      title: "Registration payment",
      text: `${payingBatch ? `For batches before ${payingBatch}, the` : "The"} UIU calendar sets the milestones at ${milestones} of the whole bill. UIU may still ask for a part payment before you register. It counts towards these totals.`,
    });

  if (fees.spouseAmount > 0 && fees.secondAwardAmount > 0)
    notices.push({
      title: "Custom calculation: two awards together",
      text: `This takes the spouse waiver first, then your other award. UIU’s published policy allows only the best single award. On that basis your total would be ${formatTaka(fees.bestAwardOnlyTotal + fines)}, not ${formatTaka(fees.total + fines)}. Ask UIU which applies before you pay.`,
    });

  if (input.hasSpouseWaiver) {
    if (gpaBatch === null)
      notices.push({
        title: "Batch rule not verified — confirm with UIU",
        text: `Newer batches may need GPA ${gpa} to start receiving a spouse waiver, but UIU has not published from which batch.`,
      });
    else if (Number(input.batch) >= gpaBatch)
      notices.push({
        title: `GPA ${gpa} needed to start this waiver`,
        text: `This applies from batch ${gpaBatch}. UIU must verify that you qualify.`,
      });
    notices.push({
      title: "Keeping your spouse waiver",
      text: `You need GPA ${gpa} in the qualifying trimester to keep it in the next one. Both spouses must register in the same trimester, with documents as proof.`,
    });
    if (input.credits < undergraduate)
      notices.push({
        title: "You may have too few credits for the spouse waiver",
        text: `UIU asks for at least ${undergraduate} credits for undergraduate programs and ${graduate} for graduate programs.`,
      });
  }

  if (hasSecondAward && fees.regularCredits > policy.secondAwardCreditCap)
    notices.push({
      title: `Limited to ${policy.secondAwardCreditCap} credits`,
      text: `Your scholarship or other waiver is not applied to credits above ${policy.secondAwardCreditCap}. Confirm with UIU that this limit applies to your award.`,
    });

  if (hasAward && fees.regularCredits === 0)
    notices.push({
      title: "Your waiver or scholarship is not used",
      text: "All your credits are in courses that regular waivers and scholarships do not cover.",
    });
  else if (hasAward && input.firstRetakeCredits === 0 && input.nonWaivableCredits === 0)
    notices.push({
      title: "Courses without a waiver or scholarship",
      text: "Thesis, project, internship, retake and repeat courses are not covered. If you have any, enter their credits in the form.",
    });

  if (input.firstRetakeCredits > 0)
    notices.push({
      title: `${policy.firstRetakeReductionPercent}% off works once for each course`,
      text: "It applies only the first time you retake or repeat a course. Enter later attempts as credits not eligible for regular waiver/scholarship, at full fee.",
    });

  if (notices.length === 0) return null;
  return (
    <div className="panel notices">
      <h3>Check these with UIU</h3>
      <ul>
        {notices.map((n) => (
          <li key={n.title}>
            <strong>{n.title}</strong>
            <span>{n.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
