import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const source = { title: "Class Routine Spring 2027", url: "https://cse.uiu.ac.bd/notice/x/" };
const serve = (trimester, status) =>
  vi.stubGlobal("fetch", async (url) => ({ ok: true, json: async () => (url.includes("status") ? status : { trimester, sections: [{}] }) }));

describe("Section Planner on the welcome page", () => {
  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = `<a href="/section-planner/">Planner</a><dialog id="soon"><h2 id="soonTitle"></h2><p id="soonText"></p><button id="soonClose"></button></dialog>`;
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });
  afterEach(() => vi.unstubAllGlobals());
  const open = async () => {
    await import("../home/main.js");
    document.querySelector("a").click();
    await vi.waitFor(() => expect(document.getElementById("soon").open).toBe(true));
    return document.getElementById("soon");
  };

  it("says coming soon until the upcoming trimester's list is out", async () => {
    serve("Fall 2026", { upcoming: "Spring 2027" });
    const dialog = await open();
    expect(dialog.textContent).toMatch(/Coming soon.*Spring 2027/);
    document.getElementById("soonClose").click();
    expect(dialog.open).toBe(false);
  });

  it("links to a list that could not be read", async () => {
    serve("Fall 2026", { upcoming: "Spring 2027", problems: { sections: { source } } });
    expect((await open()).querySelector("a").href).toBe(source.url);
  });

  it("opens with the new list, and closes again for the next trimester", async () => {
    const { availability } = await import("./availability.js");
    serve("Spring 2027", { upcoming: "Spring 2027" });
    expect((await availability()).soon).toBeNull();
    serve("Spring 2027", { upcoming: "Summer 2027" });
    expect((await availability()).soon.trimester).toBe("Summer 2027");
  });
});
