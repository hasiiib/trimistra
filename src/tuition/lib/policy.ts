import uiu from "./uiu.json";

export interface RegistrationRule {
  /** First and last admission batch the rule covers, inclusive. */
  cohortFrom: number;
  cohortTo: number;
  /** Fixed amount due at registration, before the percentage milestones. */
  registrationPayment: number;
}

/** What a trimester's calendar says about paying. It can differ between trimesters. */
export interface PaymentRules {
  /** Charged for late registration and for each missed installment deadline. */
  lateFine: number;
  installmentRates: number[];
  /**
   * The newer batches pay a fixed amount at registration and the milestones
   * apply to the remainder. For the others they apply to the whole bill.
   */
  registrationRules: RegistrationRule[];
}

export interface Trimester {
  id: string;
  name: string;
  /** Last dates of the 1st, 2nd and 3rd installments, ISO format. */
  deadlines: string[];
  sourceUrl: string;
  rules: PaymentRules;
}

export interface Problem {
  title: string;
  url: string;
  reason: string;
}

const UIU = "https://www.uiu.ac.bd";

/**
 * Every UIU policy value the app uses. Those in uiu.json are read from UIU's
 * website every day by scripts/update-fees.mjs; the ones written here are not
 * on the pages it reads, so change them by hand.
 */
export const policy = {
  ...uiu.fees,
  lastVerifiedAt: uiu.checked,
  /** Pages that changed in a way the daily check could not read. */
  problems: uiu.problems as Problem[],
  trimesters: uiu.trimesters as Trimester[],

  secondAwardCreditCap: 13,
  /**
   * First batch that needs the minimum GPA to *start* receiving a spouse
   * waiver. UIU has not published it, so it stays null. Set it only from a
   * dated UIU notice or written confirmation.
   */
  spouseInitialGpaFromBatch: null as number | null,

  sources: [
    { name: "Tuition fees and waivers", url: `${UIU}/admission/tuition-fees-payment-policies/tuition-fees-waiver/` },
    {
      name: "Scholarship and waiver policy",
      url: `${UIU}/admission/tuition-fees-payment-policies/scholarship-tuition-fee-and-other-fees-waiver-policy/`,
    },
    { name: "Retake and repeat fee notice", url: `${UIU}/notice/notice-regarding-waiver-of-course-fee-of-retake-repeat-courses/` },
    { name: "Admission procedure", url: `${UIU}/admission/admission-procedure/` },
    { name: "Academic calendar", url: `${UIU}/academics/calendar/` },
    { name: "UIU contacts", url: `${UIU}/important-contact/` },
  ],
};

/** The payment rules of a trimester, or the latest known ones if it has no calendar yet. */
export const paymentRules = (trimesterId = ""): PaymentRules =>
  (policy.trimesters.find((t) => t.id === trimesterId) ?? policy.trimesters.at(-1)!).rules;

export function findRegistrationRule(batch: number, rules: RegistrationRule[]): RegistrationRule | null {
  return rules.find((r) => batch >= r.cohortFrom && batch <= r.cohortTo) ?? null;
}

/** The trimester still being paid for on `today` (ISO date), if one is configured. */
export function currentTrimester(today: string): Trimester | null {
  return policy.trimesters.find((t) => today <= t.deadlines[2]) ?? null;
}
