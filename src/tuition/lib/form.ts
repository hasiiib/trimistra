import type { LateStage } from "./calculator";
import { formatNumber } from "./format";
import { parseBatch } from "./studentId";

export type YesNo = "" | "yes" | "no";

export interface FormValues {
  studentId: string;
  credits: string;
  firstRetakeCredits: string;
  nonWaivableCredits: string;
  feePerCredit: string;
  spouse: YesNo;
  other: YesNo;
  otherPercent: string;
  alreadyPaid: string;
  late: LateStage[];
  trimesterId: string;
}

export interface ParsedForm {
  batch: string;
  credits: number;
  firstRetakeCredits: number;
  nonWaivableCredits: number;
  feePerCredit: number;
  hasSpouseWaiver: boolean;
  otherPercent: number;
  /** Null when left empty. */
  alreadyPaid: number | null;
  late: LateStage[];
  trimesterId: string;
}

export type FormErrors = Partial<Record<keyof FormValues, string>>;

/** Plain non-negative decimals, optionally with thousands commas. */
export function parseNumber(text: string): number | null {
  const t = text.trim();
  if (!/^(\d+|\d{1,3}(,\d{2,3})*,\d{3})(\.\d+)?$/.test(t)) return null;
  return Number(t.replaceAll(",", ""));
}

const optionalNumber = (text: string) => (text.trim() === "" ? 0 : parseNumber(text));

export function validateForm(v: FormValues): { errors: FormErrors; data: ParsedForm | null } {
  const errors: FormErrors = {};
  const batch = parseBatch(v.studentId);
  const credits = parseNumber(v.credits);
  const feePerCredit = parseNumber(v.feePerCredit);
  const otherPercent = v.other === "yes" ? parseNumber(v.otherPercent) : 0;
  const firstRetakeCredits = optionalNumber(v.firstRetakeCredits);
  const nonWaivableCredits = optionalNumber(v.nonWaivableCredits);
  const alreadyPaid = optionalNumber(v.alreadyPaid);

  if (batch === null) errors.studentId = "Enter a full student ID. Its 4th to 6th digits must show your batch, like 0112310456.";
  if (credits === null || credits <= 0) errors.credits = "Enter the credits you registered, such as 12.";
  else if (credits > 60) errors.credits = "That is more credits than one trimester can hold. Check the number.";
  if (firstRetakeCredits === null) errors.firstRetakeCredits = "Enter 0 or more credits, or leave this empty.";
  if (nonWaivableCredits === null) errors.nonWaivableCredits = "Enter 0 or more credits, or leave this empty.";
  if (!errors.credits && firstRetakeCredits !== null && nonWaivableCredits !== null) {
    const special = firstRetakeCredits + nonWaivableCredits;
    // The tolerance absorbs floating-point error in sums such as 0.1 + 0.2.
    if (special > credits! + 1e-9) {
      const field = firstRetakeCredits > credits! ? "firstRetakeCredits" : "nonWaivableCredits";
      errors[field] =
        `First-time retakes and other non-eligible credits add up to ${formatNumber(special)}, but you registered ${formatNumber(credits!)}.`;
    }
  }
  if (feePerCredit === null || feePerCredit <= 0) errors.feePerCredit = "Enter your fee for one credit, such as 6500.";
  else if (feePerCredit > 1_000_000) errors.feePerCredit = "That fee is too high for one credit. Check the number.";
  if (v.spouse === "") errors.spouse = "Choose Yes or No.";
  if (v.other === "") errors.other = "Choose Yes or No.";
  if (otherPercent === null || otherPercent > 100) errors.otherPercent = "Enter a percentage from 0 to 100.";
  if (alreadyPaid === null) errors.alreadyPaid = "Enter the amount in taka, or leave this empty.";

  if (Object.keys(errors).length > 0) return { errors, data: null };
  return {
    errors,
    data: {
      batch: batch!,
      credits: credits!,
      firstRetakeCredits: firstRetakeCredits!,
      nonWaivableCredits: nonWaivableCredits!,
      feePerCredit: feePerCredit!,
      hasSpouseWaiver: v.spouse === "yes",
      otherPercent: otherPercent!,
      alreadyPaid: v.alreadyPaid.trim() === "" ? null : alreadyPaid,
      late: v.late,
      trimesterId: v.trimesterId,
    },
  };
}
