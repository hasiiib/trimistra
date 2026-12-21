import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { clashesWith, findClashes, formatTime, search, type Course } from "./exams";

const course = (code: string, day: number | null, slot: number | null, more: Partial<Course> = {}): Course => ({
  code, day, slot, aliases: [], title: `Title of ${code}`, credit: 3, prerequisites: [], programs: ["BSCSE"], finalOnly: false, check: false, ...more,
});
const os = course("CSE 4509", 1, 1, { aliases: ["CSI 309"] });
const ipe = course("IPE 3401", 1, 1, { programs: ["BSCSE", "BSDS"] });
const ged = course("GED 1005", 1, 1, { finalOnly: true });
const maths = course("MATH 1151", 2, 2);
const lab = course("CSE 1112", null, null, { credit: 1 });
const routine = {
  trimester: "Spring 2027",
  days: 2,
  slots: {
    mid: [{ start: 540, end: 660 }, { start: 705, end: 825 }, { start: 840, end: 960 }],
    final: [{ start: 540, end: 660 }, { start: 705, end: 825 }, { start: 870, end: 990 }],
  },
  fridaySlots: [{ start: 510, end: 630 }, { start: 660, end: 780 }, null],
  source: { title: "Exam Routine Spring 2027", url: "https://cse.uiu.ac.bd/notice/x/", published: "2026-12-15" },
  courses: [os, ipe, ged, maths, lab],
};

function serve(status: object, exams: object | null = routine) {
  vi.stubGlobal("fetch", async (url: string) => {
    const body = url.includes("status") ? status : exams;
    return { ok: body !== null, status: body ? 200 : 500, json: async () => body };
  });
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("exam rules", () => {
  it("finds clashes, and knows a final-only course has no mid-term", () => {
    expect(findClashes([os, maths, lab])).toEqual([]);
    expect(findClashes([os, ipe])).toEqual([{ courses: [os, ipe], exams: ["mid", "final"] }]);
    expect(findClashes([os, ged])).toEqual([{ courses: [os, ged], exams: ["final"] }]);
    expect(findClashes([os, ipe, ged])).toEqual([
      { courses: [os, ipe], exams: ["mid"] },
      { courses: [os, ipe, ged], exams: ["final"] },
    ]);
    expect(clashesWith(lab, [lab, course("CSE 1116", null, null)])).toEqual([]);
  });

  it("formats times and searches old codes", () => {
    expect(formatTime({ start: 540, end: 660 })).toBe("9:00–11:00 AM");
    expect(formatTime({ start: 705, end: 825 })).toBe("11:45 AM–1:45 PM");
    expect(search(routine.courses, "csi309", "All")).toEqual([os]);
    expect(search(routine.courses, "", "BSDS")).toEqual([ipe]);
  });
});

describe("Course Selection", () => {
  it("adds up the credits, and says which are not published", async () => {
    serve({}, { ...routine, courses: [...routine.courses, course("BDS 1202", 2, 1, { title: "", credit: null })] });
    render(<App />);
    const user = userEvent.setup();
    const total = () => screen.getByText(/Total Credits/).textContent;
    await user.click(await screen.findByRole("button", { name: "Add CSE 4509" }));
    expect(total()).toBe("Total Credits: 3");
    await user.click(screen.getByRole("button", { name: "Add CSE 1112" }));
    expect(total()).toBe("Total Credits: 4");
    await user.click(screen.getByRole("button", { name: "Add BDS 1202" }));
    expect(total()).toBe("Total Credits: 4+");
    expect(screen.getByText(/not published the credits for BDS 1202/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove CSE 4509" }));
    expect(total()).toBe("Total Credits: 1+");
  });

  it("places courses in the routine and warns about clashes", async () => {
    serve({ upcoming: "Spring 2027", problems: {} });
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add CSE 4509" }));
    await user.click(screen.getByRole("button", { name: "Add MATH 1151" }));
    expect(screen.getByText(/No exam clashes/)).toBeTruthy();
    const day2 = screen.getByRole("rowheader", { name: "Day 2" }).closest("tr")!;
    expect(within(day2).getAllByRole("cell").map((c) => c.textContent)).toEqual(["", "MATH 1151Title of MATH 1151", ""]);

    expect(screen.getAllByText("Clashes with CSE 4509")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Add GED 1005" }));
    expect(screen.getByText(/Exam clash: CSE 4509 and GED 1005/).closest("p")!.textContent).toContain("in the final exam.");

    // The final-only course is missing from the mid-term table.
    const day1 = () => screen.getByRole("rowheader", { name: "Day 1" }).closest("tr")!.textContent;
    expect(day1()).not.toContain("GED 1005");
    await user.click(screen.getByRole("radio", { name: "Final" }));
    expect(day1()).toContain("GED 1005");
    expect(screen.getByRole("columnheader", { name: /2:30–4:30 PM/ })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Remove GED 1005" }));
    expect(screen.queryByText(/Exam clash/)).toBeNull();
  });

  it("says when the routine is for another trimester, unreadable or missing", async () => {
    serve({ upcoming: "Summer 2027" });
    render(<App />);
    expect(await screen.findByText(/Summer 2027 exam routine is not published yet/)).toBeTruthy();
    cleanup();
    serve({ upcoming: "Spring 2027", problems: { exams: { trimester: "Spring 2027", source: routine.source } } });
    render(<App />);
    expect(await screen.findByText(/could not be read automatically/)).toBeTruthy();
    cleanup();
    serve({}, null);
    render(<App />);
    expect(await screen.findByText(/could not be loaded/)).toBeTruthy();
  });
});
