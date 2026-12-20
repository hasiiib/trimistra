// Reads the tuition rules and installment dates from UIU's website into
// src/tuition/lib/uiu.json. When a page no longer reads the way this script
// expects, its earlier values stay and the calculator links to the page instead.
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const DATA_FILE = new URL("../src/tuition/lib/uiu.json", import.meta.url);
const UIU = "https://www.uiu.ac.bd";
const FEES_URL = `${UIU}/admission/tuition-fees-payment-policies/tuition-fees-waiver/`;
const WAIVER_URL = `${UIU}/admission/tuition-fees-payment-policies/scholarship-tuition-fee-and-other-fees-waiver-policy/`;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const STAGES = ["1st", "2nd", "3rd"];

/** The page was fetched, but does not say what the calculator needs to know. */
export class PageChanged extends Error {}

const toText = (html) =>
  html
    .replace(/<[^>]+>/g, (tag) => (/^<\/?(td|th|p|div|li|br|tr|h\d)\b/i.test(tag) ? " " : ""))
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&amp;|&#0?38;/gi, "&")
    .replace(/\s+/g, " ");

/** The number a phrase contains. Refuses a missing, contradictory or absurd one. */
function number(text, pattern, what, min, max) {
  const values = [...new Set([...text.matchAll(pattern)].map((m) => Number(m[1].replaceAll(",", ""))))];
  if (values.length === 0) throw new PageChanged(`could not find the ${what}`);
  if (values.length > 1) throw new PageChanged(`different values for the ${what}: ${values.join(", ")}`);
  if (!(values[0] >= min && values[0] <= max)) throw new PageChanged(`unlikely ${what}: ${values[0]}`);
  return values[0];
}

function expect(text, pattern, what) {
  if (!pattern.test(text)) throw new PageChanged(`the rule about ${what} is worded differently`);
}

/** Returns the three deadlines as ISO dates. */
export function parseDeadlines(html) {
  const found = {};
  for (const row of html.split(/<\/tr>/i)) {
    const text = toText(row.slice(row.toLowerCase().lastIndexOf("<tr")));
    const stage = text.match(/Last date of (\d(?:st|nd|rd|th)) installment/i)?.[1].toLowerCase();
    const date = text.match(/^\s*([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4}) ([A-Za-z]{3})/);
    if (!stage || !date) continue;
    if (!STAGES.includes(stage)) throw new PageChanged(`there is a ${stage} installment now`);
    if (found[stage]) throw new PageChanged(`two dates for the ${stage} installment`);

    const month = MONTHS.indexOf(date[1].toLowerCase());
    const day = new Date(Date.UTC(Number(date[3]), month, Number(date[2])));
    // Catches typing mistakes on the page, such as a wrong year.
    if (month < 0 || WEEKDAYS[day.getUTCDay()] !== date[4].toLowerCase())
      throw new PageChanged(`date and weekday disagree for the ${stage} installment: ${date[0].trim()}`);
    found[stage] = day.toISOString().slice(0, 10);
  }

  const deadlines = STAGES.map((stage) => found[stage]);
  if (deadlines.some((d) => !d)) throw new PageChanged("could not find all three installment dates");
  if (!(deadlines[0] < deadlines[1] && deadlines[1] < deadlines[2])) throw new PageChanged("installment dates are out of order");
  return deadlines;
}

/** Reads the fine, the installment shares and the registration payment from a calendar's notes. */
export function parsePaymentRules(html) {
  const page = toText(html);
  const notes = [
    ...page.matchAll(
      /Last date of (1st|2nd|3rd) installment\s*:\s*A fine of Tk\.? ?([\d,]+)(?:\/-)? will be imposed if (\d+)% Tuition Fee and Trimester Fee/gi,
    ),
  ];
  if (notes.length !== 3 || notes.some((n, i) => n[1].toLowerCase() !== STAGES[i]))
    throw new PageChanged("the notes about the three installments are worded differently");
  const [first, second, third] = notes.map((n) => Number(n[3]));
  if (!(first > 0 && first < second && second < third && third === 100))
    throw new PageChanged(`unlikely installment percentages: ${first}%, ${second}%, ${third}%`);
  // One amount is used for every fine, so they all have to agree.
  const lateFine = number(page, /\bFine of Tk\.? ?([\d,]+)/gi, "late fine", 50, 10_000);

  const registrationRules = [];
  const batches = [
    ...page.matchAll(
      /For (\d{3}) and onwards students:\s*Students are required to pay Tk\.? ?([\d,]+)(?:\/-)? at the time of registration, and (\d+)% of the remaining/gi,
    ),
  ].sort((a, b) => a[1] - b[1]);
  if (batches.length === 0 || batches.length !== [...page.matchAll(/\d{3} and onwards/gi)].length)
    throw new PageChanged("the registration payment rule is worded differently");
  let from = 0;
  let payment = 0;
  for (const [, batch, amount, share] of batches) {
    if (Number(share) !== first) throw new PageChanged(`batch ${batch} pays ${share}% at the 1st installment, others ${first}%`);
    if (Number(batch) <= from) throw new PageChanged(`two registration rules for batch ${batch}`);
    registrationRules.push({ cohortFrom: from, cohortTo: Number(batch) - 1, registrationPayment: payment });
    from = Number(batch);
    payment = Number(amount.replaceAll(",", ""));
    if (!(payment >= 1000 && payment <= 200_000)) throw new PageChanged(`unlikely registration payment: ${payment}`);
  }
  registrationRules.push({ cohortFrom: from, cohortTo: 999, registrationPayment: payment });

  return { lateFine, installmentRates: [first / 100, (second - first) / 100, (third - second) / 100], registrationRules };
}

/** Reads the fees and the retake reduction from the "Tuition Fees & Waivers" page. */
export function parseFees(html) {
  const page = toText(html);
  expect(page, /three installments/i, "three installments");
  expect(page, /avail only the best one from among the scholarships and waivers/i, "combining awards");
  expect(page, /not applicable for Thesis\/Project\/Internship\/Retake and Repeat courses/i, "courses without a waiver");
  return {
    publishedFeePerCredit: number(page, /\b(?:BSCSE|BSDS) \d{2,3}(?:\.\d+)? ([\d,]{4,6}) /g, "fee per credit", 1000, 50_000),
    trimesterFee: number(page, /(?:Per Trimester Fee Taka|\+ Trimester Fee \(Tk\.?) ?([\d,]+)/gi, "trimester fee", 1000, 100_000),
    firstRetakeReductionPercent: number(page, /retake\/ ?repeat will be waived by (\d+)%, only for the first time/gi, "retake reduction", 1, 100),
  };
}

/** Reads the sibling/spouse waiver from the scholarship and waiver policy. */
export function parseSpouseWaiver(html) {
  const page = toText(html);
  const start = page.search(/Sibling\/Spouse Tuition Fee Waiver ?:/i);
  if (start < 0) throw new PageChanged("could not find the sibling/spouse waiver");
  const rest = page.slice(start);
  const next = rest.search(/Tuition Fee waiver for/i);
  const part = next < 0 ? rest.slice(0, 2500) : rest.slice(0, next);
  expect(part, /Both the siblings\/spouse must register/i, "both spouses registering");
  expect(part, /for continuation of the waiver/i, "keeping the spouse waiver");
  return {
    spouseWaiverPercent: number(part, /Waiver ?: ?(\d+)%/gi, "spouse waiver", 1, 100),
    spouseMinimumGpa: number(part, /minimum GPA of (\d(?:\.\d+)?)/gi, "GPA for the spouse waiver", 1, 4),
    waiverMinimumCredits: {
      undergraduate: number(part, /BSCSE[^:]{0,40}: ?(\d+) credits/gi, "undergraduate credits for the spouse waiver", 1, 30),
      graduate: number(part, /minimum number of (\d+) (?:\(\w+\) )?credits/gi, "graduate credits for the spouse waiver", 1, 30),
    },
  };
}

async function fetchPage(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; calendar-updater)" },
        signal: AbortSignal.timeout(60_000),
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      return await response.text();
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5000 * attempt));
    }
  }
}

/** The trimester's dates and rules, or null when UIU has not published its calendar. */
async function readTrimester({ id, name, url }, getPage) {
  const [undergraduate, graduate] = await Promise.all([getPage(url), getPage(url.replace("-undergraduate-", "-graduate-"))]);
  if (undergraduate === null) return null;
  const read = (html) => ({ deadlines: parseDeadlines(html), rules: parsePaymentRules(html) });
  const found = read(undergraduate);
  // The app shows one set of dates and rules to everyone.
  if (graduate !== null && JSON.stringify(read(graduate)) !== JSON.stringify(found))
    throw new PageChanged("the undergraduate and graduate calendars differ");
  return { id, name, deadlines: found.deadlines, sourceUrl: url, rules: found.rules };
}

/** Trimesters that can be running or coming up, with a date by which each is surely over. */
function candidates(today) {
  const year = Number(today.slice(0, 4));
  const seasons = [["Spring", "07-01", 0], ["Summer", "11-01", 0], ["Fall", "03-01", 1]];
  return [year - 1, year, year + 1]
    .flatMap((y) => seasons.map(([season, over, later]) => ({ season, year: y, over: `${y + later}-${over}` })))
    .filter((t) => today < t.over)
    .map((t) => {
      const id = `${t.season.toLowerCase()}-${t.year}`;
      return { id, name: `${t.season} ${t.year}`, url: `${UIU}/academics/calendar/${id}-trimester-undergraduate-programs/` };
    });
}

/** Returns the new contents of uiu.json. Each page that cannot be read keeps its earlier values. */
export async function update(old, today, getPage = fetchPage) {
  const problems = [];
  const attempt = async (title, url, read, fallback) => {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof PageChanged)) throw error;
      problems.push({ title, url, reason: error.message });
      return fallback;
    }
  };
  const readPage = (title, url, parse) =>
    attempt(
      title,
      url,
      async () => {
        const html = await getPage(url);
        if (html === null) throw new PageChanged("the page is gone");
        return parse(html);
      },
      {},
    );

  const [fees, waiver, ...trimesters] = await Promise.all([
    readPage("Tuition fees and waivers", FEES_URL, parseFees),
    readPage("Scholarship and waiver policy", WAIVER_URL, parseSpouseWaiver),
    ...candidates(today).map((t) => {
      const earlier = old.trimesters.find((o) => o.id === t.id) ?? null;
      return attempt(`${t.name} academic calendar`, t.url, async () => (await readTrimester(t, getPage)) ?? earlier, earlier);
    }),
  ]);
  if (!trimesters.some(Boolean) && problems.length === 0) throw new Error("no calendar found; UIU may have changed its page addresses");

  const current = trimesters
    .filter((t) => t && t.deadlines[2] >= today)
    .sort((a, b) => a.deadlines[2].localeCompare(b.deadlines[2]));
  problems.sort((a, b) => a.url.localeCompare(b.url));
  return {
    checked: today,
    problems,
    fees: { ...old.fees, ...fees, ...waiver },
    // Between two trimesters the last one stays, so that its payment rules still apply.
    trimesters: current.length > 0 ? current : old.trimesters,
  };
}

async function main() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
  const old = JSON.parse(await readFile(DATA_FILE, "utf8"));
  const next = await update(old, today);

  const known = old.problems.map((p) => p.url + p.reason);
  for (const p of next.problems) {
    console.log(`::warning::${p.title} could not be read: ${p.reason}. ${p.url}`);
    // Fails the run once for each new problem; after that the site's own notice is enough.
    if (!known.includes(p.url + p.reason)) process.exitCode = 1;
  }

  const same = JSON.stringify({ ...next, checked: old.checked }) === JSON.stringify(old);
  const days = (Date.parse(today) - Date.parse(old.checked)) / 86_400_000;
  // Saving the date alone once a week keeps the history short.
  if (same && days < 7) return console.log("Tuition rules and dates: nothing changed.");
  await writeFile(DATA_FILE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(same ? "Tuition rules and dates: checked, nothing changed." : "Tuition rules and dates: updated.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Tuition rules not updated: ${error.message}`);
    process.exitCode = 1;
  });
}
