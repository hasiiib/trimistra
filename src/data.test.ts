// Guards the data files: the daily update is published only if these pass.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}.json`, "utf8"));
const TERM = /^(Spring|Summer|Fall) 20\d\d$/;

describe("published data", () => {
  it("has a usable exam routine", () => {
    const exams = read("exams");
    expect(exams.trimester).toMatch(TERM);
    expect(exams.source.url).toMatch(/^https:\/\/([a-z]+\.)*uiu\.ac\.bd\//);
    for (const exam of ["mid", "final"]) {
      expect(exams.slots[exam].length).toBeGreaterThanOrEqual(2);
      expect(exams.slots[exam]).toHaveLength(exams.slots.mid.length);
      for (const t of exams.slots[exam]) expect(t.end).toBeGreaterThan(t.start);
    }
    expect(exams.courses.length).toBeGreaterThan(35);
    const seen = new Set();
    for (const c of exams.courses) {
      expect(c.code).toMatch(/^[A-Z]{2,4} \d{3,4}[A-Z]?$/);
      expect(c.programs.length).toBeGreaterThan(0);
      if (c.day !== null) {
        expect(c.day).toBeGreaterThanOrEqual(1);
        expect(c.day).toBeLessThanOrEqual(exams.days);
        expect(exams.slots.mid[c.slot - 1]).toBeDefined();
      }
      const id = [c.code, c.programs, c.day, c.slot].join("|");
      expect(seen.has(id), id).toBe(false);
      seen.add(id);
    }
  });

  it("has a usable section list", () => {
    const { trimester, sections } = read("sections");
    expect(trimester).toMatch(TERM);
    expect(sections.length).toBeGreaterThan(100);
    const seen = new Set();
    for (const s of sections) {
      const id = [s.program, s.code, s.section].join("|");
      expect(seen.has(id), id).toBe(false);
      seen.add(id);
      expect(["BSCSE", "BSDS"]).toContain(s.program);
      expect(s.title && s.faculty).toBeTruthy();
      for (const m of s.meetings) {
        expect(["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"]).toContain(m.day);
        expect(m.end).toBeGreaterThan(m.start);
      }
    }
  });

  it("has usable tuition rules", () => {
    const { checked, fees, trimesters, problems } = JSON.parse(readFileSync("src/tuition/lib/uiu.json", "utf8"));
    expect(checked).toMatch(/^20\d\d-\d\d-\d\d$/);
    const amounts = { ...fees, ...fees.waiverMinimumCredits, waiverMinimumCredits: 1 };
    for (const [name, value] of Object.entries(amounts)) expect(value, name).toBeGreaterThan(0);
    expect(trimesters.length).toBeGreaterThan(0);
    for (const { deadlines, rules } of trimesters) {
      expect([...deadlines].sort()).toEqual(deadlines);
      expect(deadlines).toHaveLength(3);
      expect(rules.installmentRates.reduce((sum: number, r: number) => sum + r, 0)).toBeCloseTo(1);
      expect(rules.lateFine).toBeGreaterThan(0);
      expect(rules.registrationRules[0].cohortFrom).toBe(0);
      expect(rules.registrationRules.at(-1).cohortTo).toBe(999);
    }
    for (const p of problems) expect(p.url).toMatch(/^https:\/\/www\.uiu\.ac\.bd\//);
  });

  it("names the upcoming trimester", () => {
    expect(read("status").upcoming).toMatch(TERM);
  });
});
