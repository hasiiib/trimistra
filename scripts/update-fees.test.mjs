import { describe, expect, it } from "vitest";
import { parseDeadlines, parseFees, parsePaymentRules, parseSpouseWaiver, update } from "./update-fees.mjs";

const row = (date, day, event) => `<tr><td>${date}</td><td>${day}</td><td>${event}</td></tr>`;
const ROWS = [
  row("Nov 22, 2026", "Sun", "Last date of 1<sup>st</sup> Installment*"),
  row("Dec 15, 2026", "Tue", "Last&nbsp;date of 2nd Installment**"),
  row("Dec 25, 2027", "Fri", "Holiday: Christmas Day"),
  row("Jan 13, 2027", "Wed", "Last date of 3rd installment***"),
];
const note = (stage, share) =>
  `<p>* Last date of ${stage} installment: A fine of Tk. 500/- will be imposed if ${share}% Tuition Fee and Trimester Fee is not paid within this date.</p>`;
const NOTES = `<p>Last day of Course Advising and Registration with a Fine of Tk. 500/-</p>${note("1<sup>st</sup>", 40)}
<p>For 252 and onwards students:&nbsp; Students are required to pay Tk. 20,000/- at the time of registration, and 40% of the remaining tuition and trimester fees must be paid by this date. Otherwise, a fine of Tk. 500/- will be imposed.</p>
${note("2nd", 70)}${note("3rd", 100)}`;
const calendar = (rows = ROWS, notes = NOTES) => `<table>${rows.join("\n")}</table>${notes}`;

const FEES = `<table><tr><td>MSCSE</td><td>36</td><td>7000</td></tr><tr><td>BSCSE</td><td>141</td><td>6500</td><td>12 Trimester</td></tr>
<tr><td>BSDS</td><td>138</td><td>6500</td><td>12 Trimester</td></tr></table>
<p>Per Trimester Fee Taka 6500/- &amp; Per Semester Fee Taka 9750/- (B. Pharm)</p>
<p>Number of Credits Taken × Per Credit Fee + Trimester Fee (Tk. 6,500/-)</p>
<p>will have to pay the rest in three installments at 40%, 30% and 30% rates</p>
<p>will be allowed to avail only the best one from among the scholarships and waivers.</p>
<p>Course fee for each retake/repeat will be waived by 50%, only for the first time.</p>
<p>Tuition fee waiver/Scholarship is not applicable for Thesis/Project/Internship/Retake and Repeat courses.</p>`;
const WAIVER = `<p>04. Tuition Fee waiver for others</p><p>Waiver: 100%</p><p>minimum GPA of 3.50</p>
<h3>05. Tuition Fee waiver for Sibling/Spouse (Undergraduate and Graduate)</h3><p>Sibling/Spouse Tuition Fee Waiver: 20%</p>
<p>b. Both the siblings/spouse must register courses in the same trimester/semester.</p>
<p>A. BBA, BBA in AIS, BSECO: 09 credits</p><p>B. BSCSE, BSEEE, BSDS: 09 credits</p><p>E. B. PHARM: 14 credits</p>
<p>must register a minimum number of 06 (Six) credits</p>
<p>a minimum GPA of 3.00 in the qualifying trimester/semester examination for continuation of the waiver facility</p>
<h3>06. Tuition Fee waiver for Siblings of UIU alumni</h3><p>Sibling of UIU Alumni waiver: 25%</p>`;

describe("calendar dates", () => {
  it("reads the three dates", () => {
    expect(parseDeadlines(calendar())).toEqual(["2026-11-22", "2026-12-15", "2027-01-13"]);
  });

  it("refuses missing, repeated, mistyped, disordered or extra dates", () => {
    const third = (date, day) => [ROWS[0], ROWS[1], row(date, day, "Last date of 3rd installment")];
    expect(() => parseDeadlines(calendar(ROWS.slice(0, 3)))).toThrow("all three");
    expect(() => parseDeadlines(calendar([...ROWS, ROWS[0]]))).toThrow("two dates");
    expect(() => parseDeadlines(calendar(third("Jan 13, 2026", "Wed")))).toThrow("weekday");
    expect(() => parseDeadlines(calendar(third("Jan 13, 2026", "Tue")))).toThrow("order");
    expect(() => parseDeadlines(calendar([...ROWS, row("Jan 20, 2027", "Wed", "Last date of 4th installment")]))).toThrow("4th");
  });
});

describe("calendar rules", () => {
  it("reads today's rules", () => {
    expect(parsePaymentRules(calendar())).toEqual({
      lateFine: 500,
      installmentRates: [0.4, 0.3, 0.3],
      registrationRules: [
        { cohortFrom: 0, cohortTo: 251, registrationPayment: 0 },
        { cohortFrom: 252, cohortTo: 999, registrationPayment: 20000 },
      ],
    });
  });

  it("follows new amounts, percentages and batches", () => {
    const notes = NOTES.replaceAll("Tk. 500", "Tk. 1,000").replaceAll("40%", "50%").replace("70%", "80%").replace("20,000", "25,000").replace("252", "271");
    const rules = parsePaymentRules(calendar(ROWS, notes));
    expect(rules.lateFine).toBe(1000);
    expect(rules.installmentRates).toEqual([0.5, 0.3, 0.2]);
    expect(rules.registrationRules).toEqual([
      { cohortFrom: 0, cohortTo: 270, registrationPayment: 0 },
      { cohortFrom: 271, cohortTo: 999, registrationPayment: 25000 },
    ]);
    const two = NOTES + "<p>For 271 and onwards students: Students are required to pay Tk. 30,000/- at the time of registration, and 40% of the remaining fees</p>";
    expect(parsePaymentRules(calendar(ROWS, two)).registrationRules.map((r) => [r.cohortFrom, r.cohortTo, r.registrationPayment])).toEqual([
      [0, 251, 0],
      [252, 270, 20000],
      [271, 999, 30000],
    ]);
  });

  it("refuses rules it does not fully understand", () => {
    const refuses = (from, to, message) => expect(() => parsePaymentRules(calendar(ROWS, NOTES.replace(from, to)))).toThrow(message);
    refuses("with a Fine of Tk. 500", "with a Fine of Tk. 700", "different values");
    refuses("if 70%", "if 30%", "unlikely installment");
    refuses("40% of the remaining", "50% of the remaining", "batch 252 pays 50%");
    refuses("are required to pay", "should pay", "registration payment rule");
    refuses("imposed if 100% Tuition Fee", "imposed unless all", "worded differently");
  });
});

describe("fees and waivers", () => {
  it("reads today's values", () => {
    expect(parseFees(FEES)).toEqual({ publishedFeePerCredit: 6500, trimesterFee: 6500, firstRetakeReductionPercent: 50 });
    expect(parseSpouseWaiver(WAIVER)).toEqual({
      spouseWaiverPercent: 20,
      spouseMinimumGpa: 3,
      waiverMinimumCredits: { undergraduate: 9, graduate: 6 },
    });
  });

  it("follows new values and refuses contradictions", () => {
    const raised = FEES.replaceAll("<td>6500", "<td>7,000").replace("Taka 6500", "Taka 7500").replace("Tk. 6,500", "Tk. 7,500").replace("by 50%", "by 25%");
    expect(parseFees(raised)).toEqual({ publishedFeePerCredit: 7000, trimesterFee: 7500, firstRetakeReductionPercent: 25 });
    expect(() => parseFees(FEES.replace("Taka 6500", "Taka 7500"))).toThrow("different values for the trimester fee");
    expect(() => parseFees(FEES.replace("avail only the best one", "combine"))).toThrow("combining awards");
    expect(() => parseSpouseWaiver("<p>nothing</p>")).toThrow("sibling/spouse");
  });
});

describe("a daily update", () => {
  const SPRING = [
    row("Mar 01, 2027", "Mon", "Last date of 1st Installment*"),
    row("Apr 01, 2027", "Thu", "Last date of 2nd Installment**"),
    row("May 03, 2027", "Mon", "Last date of 3rd Installment***"),
  ];
  const site = (changes = {}) => async (url) => {
    for (const [part, html] of Object.entries(changes)) if (url.includes(part)) return html;
    if (url.includes("scholarship")) return WAIVER;
    if (url.includes("tuition-fees-waiver")) return FEES;
    return url.includes("fall-2026-trimester-undergraduate") ? calendar() : null;
  };
  const START = { checked: "", problems: [], fees: {}, trimesters: [] };

  it("gives each trimester its own rules", async () => {
    const old = await update(START, "2026-12-20", site());
    expect([old.problems, old.trimesters.map((t) => t.name), old.fees.trimesterFee]).toEqual([[], ["Fall 2026"], 6500]);
    const spring = calendar(SPRING, NOTES.replaceAll("Tk. 500", "Tk. 800"));
    const next = await update(old, "2026-12-21", site({ "spring-2027-trimester-undergraduate": spring }));
    expect(next.trimesters.map((t) => [t.name, t.rules.lateFine])).toEqual([["Fall 2026", 500], ["Spring 2027", 800]]);
    const later = await update(next, "2027-01-14", site({ "spring-2027-trimester-undergraduate": spring }));
    expect(later.trimesters.map((t) => t.name)).toEqual(["Spring 2027"]);
  });

  it("keeps the earlier values of a page it cannot read, and updates the rest", async () => {
    const old = await update(START, "2026-12-20", site());
    const next = await update(old, "2026-12-21", site({ "fall-2026": calendar(ROWS, "<p>New rules</p>"), scholarship: WAIVER.replace(": 20%", ": 15%") }));
    expect(next.trimesters).toEqual(old.trimesters);
    expect(next.fees.spouseWaiverPercent).toBe(15);
    expect(next.problems.map((p) => p.title)).toEqual(["Fall 2026 academic calendar"]);
    expect((await update(next, "2026-12-22", site())).problems).toEqual([]);
  });

  it("changes nothing when UIU's website is down, and keeps the last rules between trimesters", async () => {
    const old = await update(START, "2026-12-20", site());
    await expect(update(old, "2026-12-21", async () => { throw new Error("answered 500"); })).rejects.toThrow("500");
    expect((await update(old, "2027-01-20", site())).trimesters).toEqual(old.trimesters);
  });
});
