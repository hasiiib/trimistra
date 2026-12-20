import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calculateFees, calculateInstallments, type Stage } from "./calculator";
import { parseNumber, validateForm, type FormValues } from "./form";
import { todayInDhaka } from "./format";
import { clearHistory, HISTORY_KEY, loadHistory, saveToHistory } from "./history";
import { currentTrimester, findRegistrationRule, paymentRules } from "./policy";
import { parseBatch } from "./studentId";

// The real rules and dates change every trimester, so the tests use fixed ones.
vi.mock("./uiu.json", () => import("./fall-2026.fixture.json"));

describe("calculateFees", () => {
  it("Test A: no awards", () => {
    const f = calculateFees({ credits: 12, feePerCredit: 6500, spousePercent: 0 });
    expect(f).toMatchObject({ regularTuition: 78000, spouseAmount: 0, secondAwardAmount: 0, total: 84500 });
  });

  it("Test B: scholarship capped at 13 credits", () => {
    const f = calculateFees({ credits: 15, feePerCredit: 6500, spousePercent: 0, scholarshipPercent: 25 });
    expect(f).toMatchObject({ secondAwardCredits: 13, secondAwardBase: 84500, secondAwardAmount: 21125 });
  });

  it("Test C: the trimester fee is never discounted", () => {
    for (const credits of [1, 1.5, 13, 20])
      for (const pct of [0, 33.3, 100]) {
        const f = calculateFees({ credits, feePerCredit: 5555.5, spousePercent: 20, scholarshipPercent: pct });
        expect(f.trimesterFee).toBe(6500);
        expect(f.total - f.netTuition).toBe(6500);
        expect(f.netTuition).toBeGreaterThanOrEqual(0);
      }
  });

  it("Test D: spouse waiver on all 15 credits, larger second award on 13", () => {
    const f = calculateFees({
      credits: 15,
      feePerCredit: 6500,
      spousePercent: 20,
      otherWaiverPercent: 15,
      scholarshipPercent: 25,
    });
    expect(f).toMatchObject({
      regularTuition: 97500,
      spouseAmount: 19500,
      tuitionAfterSpouse: 78000,
      secondAwardBase: 67600,
      secondAwardPercent: 25,
      secondAwardAmount: 16900,
      netTuition: 61100,
      total: 67600,
    });
    // Best single award is the 25% scholarship: 97,500 - 21,125 + 6,500.
    expect(f.bestAwardOnlyTotal).toBe(82875);
  });

  it("keeps displayed lines adding up when amounts are fractional", () => {
    const f = calculateFees({ credits: 13.5, feePerCredit: 4333.33, spousePercent: 17.5, scholarshipPercent: 33.3 });
    expect(f.regularTuition - f.spouseAmount - f.secondAwardAmount).toBe(f.netTuition);
    for (const n of [f.regularTuition, f.spouseAmount, f.netTuition]) expect(Number.isInteger(n)).toBe(true);
  });

  describe("credits without regular awards", () => {
    const rate = { feePerCredit: 6500, spousePercent: 0 };

    it("halves first-time retakes and gives them no award", () => {
      const f = calculateFees({ ...rate, credits: 12, firstRetakeCredits: 3, scholarshipPercent: 25 });
      expect(f).toMatchObject({
        regularCredits: 9,
        regularTuition: 58500,
        secondAwardAmount: 14625,
        firstRetakeTuition: 19500,
        firstRetakeReduction: 9750,
        netTuition: 53625,
      });
    });

    it("charges the full fee for second or later retakes, thesis and capstone", () => {
      const f = calculateFees({ ...rate, credits: 12, nonWaivableCredits: 3, scholarshipPercent: 25 });
      expect(f).toMatchObject({ firstRetakeReduction: 0, nonWaivableTuition: 19500, secondAwardAmount: 14625, netTuition: 63375 });
    });

    it("keeps mixed categories apart, with every award on regular credits only", () => {
      const f = calculateFees({
        feePerCredit: 6500, credits: 15, firstRetakeCredits: 3, nonWaivableCredits: 4, spousePercent: 20, scholarshipPercent: 25,
      });
      expect(f).toMatchObject({
        regularCredits: 8,
        regularTuition: 52000,
        spouseAmount: 10400,
        secondAwardBase: 41600,
        secondAwardAmount: 10400,
        firstRetakeReduction: 9750,
        nonWaivableTuition: 26000,
        netTuition: 31200 + 9750 + 26000,
        total: 73450,
        // 25% of 52,000 beats the 20% spouse waiver.
        bestAwardOnlyTotal: 39000 + 9750 + 26000 + 6500,
      });
    });

    it("applies the 13-credit limit to regular credits", () => {
      const at = (nonWaivableCredits: number) =>
        calculateFees({ ...rate, credits: 18, nonWaivableCredits, scholarshipPercent: 25 }).secondAwardCredits;
      expect([at(0), at(5), at(6)]).toEqual([13, 13, 12]);
    });

    it("ignores awards when no credit is regular", () => {
      const f = calculateFees({ feePerCredit: 6500, credits: 6, firstRetakeCredits: 3, nonWaivableCredits: 3, spousePercent: 20, scholarshipPercent: 100 });
      expect(f).toMatchObject({ regularTuition: 0, spouseAmount: 0, secondAwardAmount: 0, netTuition: 29250 });
    });

    it("adds up and stays exact with fractional amounts", () => {
      for (let i = 0; i < 400; i++) {
        const input = { credits: 15, feePerCredit: 4333.33 + i * 0.37, firstRetakeCredits: 1.5, nonWaivableCredits: 2.25, spousePercent: 17.5, scholarshipPercent: 33.3 };
        const f = calculateFees(input);
        const sum = f.regularTuition - f.spouseAmount - f.secondAwardAmount + f.firstRetakeTuition - f.firstRetakeReduction + f.nonWaivableTuition;
        const exact = input.feePerCredit * (11.25 * 0.825 * 0.667 + 0.75 + 2.25);
        expect(sum).toBe(f.netTuition);
        expect(Math.abs(f.netTuition - exact)).toBeLessThanOrEqual(0.501);
      }
    });

    it("carries the reduction into every installment", () => {
      const { total } = calculateFees({ ...rate, credits: 12, firstRetakeCredits: 3 });
      expect(total).toBe(74750);
      expect(calculateInstallments(total, 20000, paymentRules()).stages.map((s) => s.amount)).toEqual([20000, 21900, 16425, 16425]);
    });
  });
});

describe("calculateInstallments", () => {
  const column = (stages: Stage[], key: "amount" | "target" | "stillNeeded" | "payAtThisStage") =>
    stages.map((s) => s[key]);

  it("Test A: Tk. 20,000 registration", () => {
    const s = calculateInstallments(84500, 20000, paymentRules()).stages;
    expect(column(s, "amount")).toEqual([20000, 25800, 19350, 19350]);
    expect(column(s, "target")).toEqual([20000, 45800, 65150, 84500]);
  });

  it("uses 40/70/100% of the whole bill without a registration payment", () => {
    const s = calculateInstallments(84500, 0, paymentRules()).stages;
    expect(s.map((x) => x.id)).toEqual(["first", "second", "third"]);
    expect(column(s, "target")).toEqual([33800, 59150, 84500]);
  });

  it("always reconciles to the total", () => {
    for (let total = 0; total < 3000; total++)
      for (const reg of [0, 1000]) {
        const s = calculateInstallments(total, reg, paymentRules()).stages;
        expect(column(s, "amount").reduce((a, b) => a + b, 0)).toBe(total);
        expect(Math.min(...column(s, "amount"))).toBeGreaterThanOrEqual(0);
      }
  });

  it("caps registration at the total", () => {
    expect(column(calculateInstallments(15000, 20000, paymentRules()).stages, "amount")).toEqual([15000, 0, 0, 0]);
  });

  it("counts money already paid once", () => {
    const s = calculateInstallments(84500, 20000, paymentRules(), { alreadyPaid: 50000 }).stages;
    expect(column(s, "stillNeeded")).toEqual([0, 0, 15150, 34500]);
    expect(column(s, "payAtThisStage")).toEqual([0, 0, 15150, 19350]);
    expect(column(calculateInstallments(84500, 20000, paymentRules(), { alreadyPaid: 90000 }).stages, "stillNeeded")).toEqual([0, 0, 0, 0]);
  });
});

describe("late fines", () => {
  const targets = (plan: ReturnType<typeof calculateInstallments>) => plan.stages.map((s) => s.target);

  it("adds late registration to the bill before any percentage", () => {
    const plan = calculateInstallments(84500, 20000, paymentRules(), { late: ["registration"] });
    // 85,000 in all, so the percentages apply to 65,000.
    expect(targets(plan)).toEqual([20000, 46000, 65500, 85000]);
    expect(plan).toMatchObject({ fines: 500, totalDue: 85000, lateFor: ["registration"] });
    expect(targets(calculateInstallments(84500, 0, paymentRules(), { late: ["registration"] }))).toEqual([34000, 59500, 85000]);
  });

  it("raises only the installments after a late one", () => {
    const plan = calculateInstallments(84500, 20000, paymentRules(), { late: ["first"] });
    expect(targets(plan)).toEqual([20000, 45800, 65500, 85000]);
    expect(plan.stages.map((s) => s.finesIncluded)).toEqual([0, 0, 500, 500]);
  });

  it("collects a fine for every late payment, the last one on its own", () => {
    const plan = calculateInstallments(84500, 20000, paymentRules(), { late: ["third", "first", "registration", "second"] });
    expect(targets(plan)).toEqual([20000, 46000, 65850, 86000, 86500]);
    expect(plan.stages.at(-1)).toMatchObject({ id: "fine", amount: 500 });
    expect(plan.lateFor).toEqual(["registration", "first", "second", "third"]);
    expect(plan.stages.reduce((sum, s) => sum + s.amount, 0)).toBe(plan.totalDue);
  });

  it("detects a missed deadline from the amount paid", () => {
    const passed: Stage["id"][] = ["first", "second"];
    const lateFor = (alreadyPaid: number | null, late: "first"[] = []) =>
      calculateInstallments(84500, 20000, paymentRules(), { alreadyPaid, passed, late }).lateFor;
    expect(lateFor(30000)).toEqual(["first", "second"]);
    expect(lateFor(45800)).toEqual(["second"]);
    expect(lateFor(65150)).toEqual([]);
    // Paid up now, but says the 1st was late: the fine lifts the 2nd target to 65,500.
    expect(lateFor(65500, ["first"])).toEqual(["first"]);
    expect(lateFor(65499, ["first"])).toEqual(["first", "second"]);
    expect(lateFor(null)).toEqual([]);
  });
});

describe("batch and policy lookup", () => {
  it("reads the batch from characters 4 to 6", () => {
    expect(parseBatch("01123104567")).toBe("231");
    expect(parseBatch(" 0112520001 ")).toBe("252");
    for (const bad of ["", "01123", "0112a10456", "011 231 045", "<b>123456"]) expect(parseBatch(bad)).toBeNull();
  });

  it("changes registration rule at batch 252", () => {
    expect(findRegistrationRule(251, paymentRules().registrationRules)?.registrationPayment).toBe(0);
    expect(findRegistrationRule(252, paymentRules().registrationRules)?.registrationPayment).toBe(20000);
    expect(findRegistrationRule(300, [])).toBeNull();
  });

  it("uses the given trimester's own rules", () => {
    const rules = { lateFine: 1000, installmentRates: [0.5, 0.3, 0.2], registrationRules: [] };
    const plan = calculateInstallments(84500, 24500, rules, { late: ["first"] });
    expect(plan.stages.map((s) => s.target)).toEqual([24500, 54500, 73300, 85500]);
    expect(plan.fines).toBe(1000);
  });

  it("drops a trimester once its last deadline passes", () => {
    expect(currentTrimester("2027-01-13")?.id).toBe("fall-2026");
    expect(currentTrimester("2027-01-14")).toBeNull();
  });

  it("uses the Dhaka date", () => {
    expect(todayInDhaka(new Date("2026-12-15T17:59:00Z"))).toBe("2026-12-15");
    expect(todayInDhaka(new Date("2026-12-15T18:01:00Z"))).toBe("2026-12-16");
  });
});

describe("form validation", () => {
  const valid: FormValues = {
    studentId: "0112520456", credits: "12", firstRetakeCredits: "", nonWaivableCredits: "", feePerCredit: "6,500", spouse: "no", other: "no",
    otherPercent: "", alreadyPaid: "", late: [], trimesterId: "",
  };

  it("parses numbers strictly", () => {
    expect(parseNumber("6,500")).toBe(6500);
    expect(parseNumber("1,20,000")).toBe(120000);
    expect(parseNumber("12.5")).toBe(12.5);
    for (const bad of ["", "-5", "1e5", "6,5", "abc"]) expect(parseNumber(bad)).toBeNull();
  });

  it("ignores a percentage whose award is off", () => {
    expect(validateForm({ ...valid, otherPercent: "900" }).data?.otherPercent).toBe(0);
  });

  it("reports each invalid field", () => {
    const { errors, data } = validateForm({
      studentId: "12", credits: "0", firstRetakeCredits: "-1", nonWaivableCredits: "x", feePerCredit: "-1", spouse: "", other: "yes",
      otherPercent: "101", alreadyPaid: "-3", late: [], trimesterId: "",
    });
    expect(data).toBeNull();
    expect(Object.keys(errors).sort()).toEqual([
      "alreadyPaid", "credits", "feePerCredit", "firstRetakeCredits", "nonWaivableCredits", "otherPercent", "spouse", "studentId",
    ]);
  });

  it("limits special credits to the registered credits", () => {
    const check = (firstRetakeCredits: string, nonWaivableCredits: string) =>
      Object.keys(validateForm({ ...valid, firstRetakeCredits, nonWaivableCredits }).errors);
    expect(check("", "")).toEqual([]);
    expect(check("6", "6")).toEqual([]);
    expect(check("6", "6.5")).toEqual(["nonWaivableCredits"]);
    expect(check("13", "")).toEqual(["firstRetakeCredits"]);
    expect(validateForm({ ...valid, credits: "0.3", firstRetakeCredits: "0.1", nonWaivableCredits: "0.2" }).data).not.toBeNull();
  });
});

describe("student ID history", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("keeps the latest 10 unique valid IDs", () => {
    for (let i = 0; i < 12; i++) saveToHistory(`01123104${i + 10}`);
    saveToHistory("0112310415");
    saveToHistory("nope");
    const history = loadHistory();
    expect(history).toHaveLength(10);
    expect(history[0]).toBe("0112310415");
    clearHistory();
    expect(loadHistory()).toEqual([]);
  });

  it("survives corrupt or tampered data", () => {
    localStorage.setItem(HISTORY_KEY, "{oops");
    expect(loadHistory()).toEqual([]);
    localStorage.setItem(HISTORY_KEY, '[1, "<script>", "0112310456"]');
    expect(loadHistory()).toEqual(["0112310456"]);
  });

  it("survives blocked storage", () => {
    const blocked = () => { throw new Error("blocked"); };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(blocked);
    expect(saveToHistory("0112310456")).toEqual([]);
    expect(() => clearHistory()).not.toThrow();
  });
});
