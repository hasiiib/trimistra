"""Checks UIU's websites and updates the data files in public/data.

Run every day by .github/workflows/update-data.yml. Nothing is replaced unless
the new notice was read in full and passed its checks; when one cannot be read,
the old data stays and the site links to the notice instead.
"""
import datetime
import json
import os
import re
import sys
import traceback
from pathlib import Path

from uiu.codes import is_current
from uiu.courses import read_plans
from uiu.exams import BadNotice, parse_exam_routine
from uiu.offering import parse_offering
from uiu.sections import complete, html_rows, parse_sections, sections_from_rows
from uiu.site import CSE, DS, MAIN, Term, fetch, fingerprint, notices, uploads

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
CATALOG = ROOT / "scripts" / "catalog.json"
# Raise this after improving a reader, so that notices it failed on are retried.
READER = 1
OTHER_PROGRAMS = re.compile(r"MSCSE|M\.?Sc|\bMDS\b|MBA|MSECO|Pharm|\bEEE\b", re.I)


def load(path, default=None):
    return json.loads(path.read_text("utf-8")) if path.exists() else default


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=1) + "\n", "utf-8")


def term_of(data):
    return Term.find(data["trimester"]) if data else None


def source_of(notice):
    return {"title": notice.title, "url": notice.url, "published": notice.published[:10]}


# --- exam routine -----------------------------------------------------------


def build_exams(term, exam_files, offering_files, catalog, tried):
    """Reads the exam routine and checks it against the course offerings."""
    parts = [parse_exam_routine(data) for data in exam_files]
    exams = parts[0]
    for part in parts[1:]:  # a notice may carry its pages as separate pictures
        if part["slots"] != exams["slots"]:
            raise BadNotice("the pages give different exam times")
        exams["courses"] += [{**c, "day": c["day"] + exams["days"]} for c in part["courses"]]
        exams["days"] += part["days"]
        exams["fridaySlots"] = exams["fridaySlots"] or part["fridaySlots"]
        exams["title"] += " " + part["title"]
    printed = Term.find(exams["title"])
    if printed and printed != term:
        raise BadNotice(f"the notice is for {term} but the file is for {printed}")
    if not 4 <= exams["days"] <= 12 or len(exams["courses"]) < 35:
        raise BadNotice(f"only {len(exams['courses'])} courses on {exams['days']} days were found")

    offered = []
    for data in offering_files:
        try:
            offered += parse_offering(data)["courses"]
            tried[fingerprint(str(READER), data)] = "no sections"
        except BadNotice as problem:
            print(f"  offering skipped: {problem}")
    return {
        "trimester": str(term),
        "days": exams["days"],
        "slots": exams["slots"],
        "fridaySlots": exams["fridaySlots"],
        "courses": combine(exams["courses"], offered, catalog, any(p["scanned"] for p in parts)),
    }


def combine(courses, offered, catalog, scanned=False):
    """Adds titles, credits and prerequisites, and marks entries to double-check."""
    if scanned:
        offered = [corrected(o, {c["code"] for c in courses}, catalog) for o in offered]
    offered = [o for o in offered if is_current(o["code"])]
    courses = [with_catalog(c, {o["code"] for o in offered}, catalog, scanned) for c in courses]
    disagreements = 0
    for c in courses:
        rows = [o for o in offered if o["code"] in (c["code"], *c["aliases"]) and o["program"] in (*c["programs"], None)]
        same = [o for o in rows if o["day"] == c["day"] and o["slot"] in (c["slot"], None)]
        clash = [o for o in rows if o["day"] and o not in same]
        if clash and not same:
            c["check"] = True
            disagreements += 1
        elif same:
            c["check"] = False
        details = (same or rows or [{}])[0]
        entry = catalog.get(c["code"], {})
        c["title"] = title_of(entry, details)
        c["credit"] = entry.get("credit") or details.get("credit")
        c["prerequisites"] = [p for p in details.get("prerequisites", []) if p != c["code"]]
    if offered and disagreements > max(3, len(courses) // 12):
        raise BadNotice(f"{disagreements} courses have a different exam day in the course offering")

    for c in courses:  # one course cannot have two exam slots
        for other in courses:
            if other is not c and other["code"] == c["code"] and set(other["programs"]) & set(c["programs"]):
                c["check"] = c["check"] or (other["day"], other["slot"]) != (c["day"], c["slot"])

    timed = {code for c in courses for code in (c["code"], *c["aliases"])}
    without = {}
    for o in offered:
        if o["day"] or o["code"] in timed:
            continue
        entry = catalog.get(o["code"], {})
        row = without.setdefault(
            o["code"],
            {
                "code": o["code"], "aliases": [], "programs": [], "finalOnly": False, "day": None, "slot": None,
                "check": scanned and not entry, "title": title_of(entry, o),
                "credit": entry.get("credit") or o["credit"], "prerequisites": o["prerequisites"],
            },
        )  # fmt: skip
        row["programs"] = sorted({*row["programs"], *([o["program"]] if o["program"] else [])})
    courses.sort(key=lambda c: (c["day"], c["slot"], c["code"]))
    return courses + sorted(without.values(), key=lambda c: c["code"])


def corrected(offer, timed, catalog):
    """Repairs a misread code whose title belongs to a code that differs by one digit."""
    if offer["code"] in catalog or offer["code"] in timed:
        return offer
    plain = lambda title: re.sub(r"\W", "", title).lower()  # noqa: E731
    likely = [k for k, e in catalog.items() if plain(e["title"]) == plain(offer["title"]) != "" and near(k, offer["code"])]
    return {**offer, "code": likely[0]} if len(likely) == 1 else offer


def title_of(entry, offer):
    """The known title, or the offering's when it names this trimester's special topic."""
    known, offered = entry.get("title", ""), offer.get("title", "")
    if known.startswith("Special Topic") and offered.startswith(known):
        return offered
    return known or offered


def with_catalog(course, offered, catalog, scanned):
    """Uses what earlier notices said about a course to catch misread ones."""
    c = {**course, "aliases": list(course["aliases"])}
    doubts = set(c.pop("doubts", []))
    if scanned and c["code"] not in catalog and c["code"] not in offered:
        # One wrong digit next to a correct old code: CSI 321/ CSE 3431 is CSE 3421.
        likely = [k for k, e in catalog.items() if set(e.get("aliases", [])) & set(c["aliases"]) and near(k, c["code"])]
        if len(likely) == 1:
            c["code"] = likely[0]
        else:
            c["check"] = True
    known = catalog.get(c["code"], {})
    if scanned and known.get("aliases"):
        c["aliases"] = [a if a in known["aliases"] else next((k for k in known["aliases"] if near(a, k)), a) for a in c["aliases"]]
    if not c["programs"]:
        c["programs"] = known.get("programs") or (["BSDS"] if c["code"].startswith("DS ") else ["BSCSE"])
    elif scanned and known.get("programs") and not set(known["programs"]) & set(c["programs"]):
        c["check"] = True
    elif known:  # in doubt only if another reading was a real course too
        c["check"] = bool(doubts & set(catalog))
    return c


def near(a, b):
    return len(a) == len(b) and sum(x != y for x, y in zip(a, b)) == 1


def with_credits(exams, catalog):
    """Fills in the titles and credits UIU has published or changed since the routine came out."""
    courses = []
    for c in exams["courses"]:
        entry = catalog.get(c["code"], {})
        courses.append({**c, "title": title_of(entry, c), "credit": entry.get("credit") or c["credit"]})
    return {**exams, "courses": courses}


def update_exams(found, old, status, catalog):
    exam = [n for n in found if re.search(r"exam\w*[\s_-]*(routine|template)", n.title, re.I) and n.files]
    if not exam:
        return old
    term = max(n.term for n in exam)
    if old and term < term_of(old):
        return old
    # The newest, which is the revised one. The Data Science site repeats the CSE department's notice.
    notice = min((n for n in exam if n.term == term), key=lambda n: n.url.startswith(DS))
    offerings = [n for n in found if n.term == term and is_offering(n)]
    files = [fetch(u) for u in notice.files]
    offering_files = list(dict.fromkeys(fetch(u) for n in offerings for u in n.files))
    mark = fingerprint(str(READER), *files, *offering_files)
    if old and old["fingerprint"] == mark and term == term_of(old):
        return old
    if seen_problem(status, "exams", mark):
        return old
    print(f"Reading {notice.title}: {notice.url}")
    try:
        new = build_exams(term, files, offering_files, catalog, status["tried"])
    except BadNotice as problem:
        add_problem(status, "exams", mark, notice, problem)
        return old
    status["problems"].pop("exams", None)
    return {**new, "source": source_of(notice), "offerings": [source_of(n) for n in offerings], "fingerprint": mark}


def is_offering(notice):
    return bool(re.search(r"course[\s_-]*offering", notice.title, re.I))


# --- sections ---------------------------------------------------------------


def section_candidates(found):
    """Everything that may hold a section list, the most useful first."""
    routines = [n for n in found if re.search(r"class[\s_-]*routine|section[\s_-]*(list|offer)", n.title, re.I)]
    files = []
    for site, word in ((CSE, "routine"), (CSE, "offering"), (CSE, "section"), (DS, "routine"), (DS, "section"), (MAIN, "section"), (MAIN, "class-routine")):
        files += uploads(site, word)
    listed = {u for n in found for u in n.files}
    files = [
        n
        for n in files
        if re.search(r"class[\s_-]*routine|section|offering", n.title, re.I)
        and not re.search(r"exam|notice|advis", n.title, re.I)
        and not OTHER_PROGRAMS.search(n.title)
        and n.url not in listed
    ]
    ordered = routines + [n for n in found if is_offering(n)] + sorted(files, key=lambda n: n.published, reverse=True)
    return [n for n in ordered if not re.search(r"\bexam", n.title, re.I)]


def update_sections(found, old, status, catalog, upcoming):
    """Takes the upcoming trimester's list, preferring one that names the faculty."""
    current = term_of(old)
    tried = status["tried"]
    best, problem = None, None
    for notice in section_candidates(found):
        if notice.term != upcoming or (current and notice.term < current):
            continue
        for url in notice.files or [None]:
            data = fetch(url) if url else notice.body.encode()
            mark = fingerprint(str(READER), data)
            if mark == old.get("fingerprint"):
                return old
            if tried.get(mark) == "no sections":
                continue
            try:
                sections, warnings = parse_sections(data) if url else sections_from_rows(html_rows(notice.body))
                check_sections(sections, warnings)
            except Exception as error:  # a file of another kind is normal here
                print(f"  not a section list: {notice.title}: {error}")
                tried[mark] = "no sections"
                if re.search(r"class[\s_-]*routine", notice.title, re.I):
                    problem = (mark, notice, error)
                continue
            named = sum(s["faculty"] != "TBA" for s in sections) > len(sections) * 0.2
            candidate = {"notice": notice, "mark": mark, "sections": sections, "warnings": warnings, "faculty": named}
            if best is None or named and not best["faculty"]:
                best = candidate
        if best and best["faculty"]:
            break
    if not best:
        if problem:
            add_problem(status, "sections", *problem)
        return old
    if current == best["notice"].term and old["hasFaculty"] and not best["faculty"]:
        return old  # never trade a list with faculty for one without
    status["problems"].pop("sections", None)
    print(f"New section list: {best['notice'].title}, {len(best['sections'])} sections")
    return sections_file(best["notice"].term, best["sections"], best["warnings"], best["mark"], source_of(best["notice"]), catalog)


def check_sections(sections, warnings):
    if len(sections) < 100:
        raise BadNotice(f"only {len(sections)} CSE and Data Science sections")
    if len(warnings) > len(sections) * 0.05:
        raise BadNotice(f"{len(warnings)} rows could not be read, such as: {warnings[0]}")


def sections_file(term, sections, warnings, mark, source, catalog):
    complete(sections, [{**catalog[s["code"]], "program": s["program"], "code": s["code"]} for s in sections if s["code"] in catalog])
    return {
        "trimester": str(term),
        "hasFaculty": any(s["faculty"] != "TBA" for s in sections),
        "source": source,
        "fingerprint": mark,
        "sections": sections,
        "warnings": warnings,
    }


def learn_plans(catalog, plans):
    """UIU's own course list decides titles and credits; other notices only fill the gaps."""
    for code, course in plans.items():
        entry = catalog.setdefault(code, {"programs": [], "aliases": []})
        if not (course["title"].startswith("Special Topic") and entry.get("title", "").startswith(course["title"])):
            entry["title"] = course["title"]
        entry["credit"] = course["credit"]
        entry["programs"] = sorted({*entry["programs"], *course["programs"]})
    return dict(sorted(catalog.items()))


def learn(catalog, sections):
    """Remembers titles and credits, so later notices can be completed and checked."""
    for s in sections:
        entry = catalog.setdefault(s["code"], {"title": "", "credit": None, "programs": [], "aliases": []})
        if len(s["title"]) > len(entry["title"]):
            entry["title"] = s["title"]
        if s["program"]:
            entry["programs"] = sorted({*entry.get("programs", []), s["program"]})
        if re.fullmatch(r"\d+(\.0+)?", str(s.get("credit") or "")):
            entry["credit"] = int(float(s["credit"]))
    return dict(sorted(catalog.items()))


# --- running ----------------------------------------------------------------


def seen_problem(status, kind, mark):
    return status["problems"].get(kind, {}).get("fingerprint") == mark


def add_problem(status, kind, mark, notice, error):
    print(f"::warning::{kind}: {notice.title} could not be read: {error}")
    if not seen_problem(status, kind, mark):
        status["new"] = True
    status["problems"][kind] = {
        "trimester": str(notice.term), "reason": str(error), "source": source_of(notice), "fingerprint": mark,
    }  # fmt: skip


def main():
    today = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=6))).date()
    status = load(DATA / "status.json", {})
    before = json.dumps(status, sort_keys=True)
    status = {"upcoming": None, "checked": None, "problems": {}, "tried": {}, **status}
    known_catalog = load(CATALOG, {})
    plans, unreadable = read_plans()
    for url in unreadable:
        print(f"::warning::The course list at {url} could not be read; earlier titles and credits stay.")
    catalog = learn_plans(load(CATALOG, {}), plans)
    old_exams, old_sections = load(DATA / "exams.json"), load(DATA / "sections.json")

    found = [n for n in notices(CSE) + notices(DS) if not OTHER_PROGRAMS.search(n.title)]
    relevant = [n for n in found if is_offering(n) or re.search(r"exam\w*[\s_-]*(routine|template)|class[\s_-]*routine", n.title, re.I)]
    # A notice cannot be for a trimester more than a year away; that is a typing mistake.
    terms = [n.term for n in relevant if n.term.year <= today.year + 1]
    known = [t for t in (Term.find(status["upcoming"] or ""), term_of(old_exams), term_of(old_sections)) if t]
    if not terms and not known:
        raise SystemExit("No trimester found; UIU may have changed its website.")
    upcoming = max(terms + known)
    status["upcoming"] = str(upcoming)
    status["problems"] = {k: p for k, p in status["problems"].items() if Term.find(p["trimester"]) == upcoming}
    status["tried"] = dict(list(status["tried"].items())[-60:])

    exams = update_exams([n for n in found if n.term <= upcoming], old_exams, status, catalog)
    sections = update_sections(found, old_sections, status, catalog, upcoming)
    if sections != old_sections:
        catalog = learn_plans(learn(catalog, sections["sections"]), plans)
    if exams:
        exams = with_credits(exams, catalog)
    changed = exams != old_exams or sections != old_sections
    if exams != old_exams:
        save(DATA / "exams.json", exams)
    if sections != old_sections:
        save(DATA / "sections.json", sections)
    if catalog != known_catalog:
        save(CATALOG, catalog)

    is_new = status.pop("new", False)
    changed = changed or json.dumps({**status, "checked": None}, sort_keys=True) != json.dumps(
        {**json.loads(before), "checked": None}, sort_keys=True
    )
    # A weekly commit at least: GitHub stops schedules in repositories idle for 60 days.
    last = datetime.date.fromisoformat(status["checked"]) if status["checked"] else None
    if changed or not last or (today - last).days >= 7:
        status["checked"] = today.isoformat()
        save(DATA / "status.json", status)
    print(f"Upcoming: {upcoming}. Exams: {exams and exams['trimester']}. Sections: {sections and sections['trimester']}.")
    if is_new and os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as out:
            out.write("unreadable=true\n")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
