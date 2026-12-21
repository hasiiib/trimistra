import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { HISTORY_KEY } from "./lib/history";

// The real rules and dates change every trimester, so the tests use fixed ones.
vi.mock("./lib/uiu.json", () => import("./lib/fall-2026.fixture.json"));

const field = (name: RegExp | string) => screen.getByLabelText(name);
const group = (name: RegExp) => within(screen.getByRole("group", { name }));

async function fill(id = "0112520456", credits = "12") {
  const user = userEvent.setup();
  await user.type(field("Student ID"), id);
  await user.type(field("Registered credits"), credits);
  await user.type(field("Fee per credit (Tk.)"), "6500");
  return user;
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ now: new Date("2026-12-19T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("App", () => {
  it("shows the plan for a batch 252 student, then marks it out of date and resets", async () => {
    render(<App />);
    const user = await fill();
    await user.click(group(/spouse/i).getByLabelText("No"));
    await user.click(group(/other/i).getByLabelText("No"));
    await user.click(screen.getByRole("button", { name: "Calculate" }));

    const stubs = screen.getAllByRole("heading", { level: 3 }).slice(0, 4).map((h) => h.closest("li")!.textContent!.replaceAll("\u00a0", " "));
    expect(stubs[0]).toContain("Tk. 20,000");
    expect(stubs[1]).toMatch(/22 Nov 2026.*Tk\. 25,800.*Tk\. 45,800.*has passed/);
    expect(stubs[3]).toMatch(/13 Jan 2027.*Tk\. 19,350.*Tk\. 84,500/);
    expect(stubs[3]).not.toContain("has passed");
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Your payment plan" }));
    expect(localStorage.getItem(HISTORY_KEY)).toBe('["0112520456"]');
    expect(localStorage).toHaveLength(1);

    await user.type(field("Registered credits"), "3");
    expect(screen.getByRole("status").textContent).toContain("Calculate");
    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.queryByText("Your payment plan")).toBeNull();
  });

  it("shows only the current trimester, and none once its last deadline has passed", () => {
    render(<App />);
    expect(screen.getByText("Trimester").parentElement!.textContent).toContain("Fall 2026");
    expect(screen.queryByRole("combobox", { name: "Trimester" })).toBeNull();
    cleanup();
    vi.setSystemTime(new Date("2027-01-14T06:00:00Z"));
    render(<App />);
    expect(screen.getByText("Trimester").parentElement!.textContent).toContain("not published yet");
  });

  it("warns about unverified and stacked awards", async () => {
    render(<App />);
    const user = await fill("0112310456", "15");
    await user.click(group(/spouse/i).getByLabelText("Yes"));
    await user.click(group(/other/i).getByLabelText("Yes"));
    await user.type(field(/percentage/), "25");
    await user.click(screen.getByRole("button", { name: "Calculate" }));

    expect(screen.getByText("Batch rule not verified — confirm with UIU")).toBeTruthy();
    expect(screen.getByText(/would be Tk\. 82,875, not Tk\. 67,600/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Registration" })).toBeNull();
  });

  it("separates retake and non-eligible credits, and blocks too many", async () => {
    render(<App />);
    const user = await fill("0112520456", "15");
    await user.type(field(/^First-time Retake/), "3");
    await user.type(field(/^Credits Not Eligible for Regular Waiver\/Scholarship/), "14");
    await user.click(group(/spouse/i).getByLabelText("No"));
    await user.click(group(/other/i).getByLabelText("Yes"));
    await user.type(field(/percentage/), "25");
    await user.click(screen.getByRole("button", { name: "Calculate" }));
    expect(document.activeElement).toBe(field(/^Credits Not Eligible/));
    expect(screen.getByText(/add up to 17, but you registered 15/)).toBeTruthy();

    // Correcting the registered credits clears the error on the other field too.
    await user.clear(field("Registered credits"));
    expect(screen.queryByText(/add up to 17/)).toBeNull();
    await user.type(field("Registered credits"), "15");
    await user.clear(field(/^Credits Not Eligible/));
    await user.type(field(/^Credits Not Eligible/), "4");
    await user.click(screen.getByRole("button", { name: "Calculate" }));

    const amount = (label: string) => screen.getByText(label).closest(".line")!.querySelector("dd")!.textContent!.replaceAll("\u00a0", " ");
    expect(amount("Regular eligible tuition")).toBe("Tk. 52,000");
    expect(amount("Scholarship or other waiver")).toBe("−Tk. 13,000");
    expect(amount("First-time retake/repeat reduction")).toBe("−Tk. 9,750");
    expect(amount("Non-waivable course tuition")).toBe("Tk. 26,000");
    expect(amount("Final payable tuition")).toBe("Tk. 74,750");
    expect(screen.getByText(/works once for each course/)).toBeTruthy();
  });

  it("adds ticked and detected late fines to the total", async () => {
    render(<App />);
    const user = await fill();
    await user.click(group(/spouse/i).getByLabelText("No"));
    await user.click(group(/other/i).getByLabelText("No"));
    await user.type(field(/^Already paid/), "46000");
    await user.click(field("Late registration"));
    await user.click(screen.getByRole("button", { name: "Calculate" }));

    // Registration was ticked. The 2nd deadline has passed with too little paid.
    const line = (label: string) => screen.getByText(label).closest(".line")!.textContent!.replaceAll("\u00a0", " ");
    expect(line("Late fines")).toContain("Registration, 2nd installment, Tk. 500 eachTk. 1,000");
    expect(line("Total for the trimester")).toContain("Tk. 85,500");
    expect(screen.getAllByText(/late fine added to your total/)).toHaveLength(2);
    const third = screen.getByRole("heading", { name: "3rd installment" }).closest("li")!.textContent!.replaceAll("\u00a0", " ");
    expect(third).toMatch(/should reach Tk\. 85,500.*includes Tk\. 1,000 in late fines/);

    await user.click(field("Late registration"));
    await user.click(screen.getByRole("button", { name: "Calculate" }));
    expect(line("Total for the trimester")).toContain("Tk. 85,000");
  });

  it("focuses the first invalid field and shows no result", async () => {
    render(<App />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Calculate" }));
    expect(document.activeElement).toBe(field("Student ID"));
    expect(screen.getAllByText("Choose Yes or No.")).toHaveLength(2);
    expect(screen.queryByText("Your payment plan")).toBeNull();
  });

  it("suggests earlier IDs by keyboard and clears them", async () => {
    localStorage.setItem(HISTORY_KEY, '["0112310456","0112520001"]');
    render(<App />);
    const user = userEvent.setup();
    await user.type(field("Student ID"), "252");
    expect(within(screen.getByRole("listbox")).getAllByRole("option")).toHaveLength(1);
    await user.keyboard("{ArrowDown}{Enter}");
    expect((field("Student ID") as HTMLInputElement).value).toBe("0112520001");
    await user.click(screen.getByRole("button", { name: "Clear history" }));
    expect(localStorage.getItem(HISTORY_KEY)).toBeNull();
  });
});
