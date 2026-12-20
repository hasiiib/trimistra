"""Reads the exam routine template: which course sits on which exam day and slot."""
import re

from .codes import PREFIXES, find_codes, is_current
from .scan import clean, read_document, rows_of, vote

TIME = re.compile(r"(\d{1,2})[:.](\d{2})\s*(?:AM|PM)?\s*[-–—]+\s*(\d{1,2})[:.](\d{2})\s*(AM|PM)", re.I)
# "(BSCSE/BSDS)", allowing for the ways OCR breaks it, such as (8SCSE/BSCS).
_CSE, _DS = r"[B8S3E£]{1,2}[S5]?C[S5]E", r"E?[B83S£][S5£]?[DCO][S5]"
TAG = re.compile(rf"[({{\[]\s*({_CSE}|{_DS})(?:\s*[/,&]\s*({_CSE}|{_DS}))?\s*[)}}\]]", re.I)
SLOTS = (3, 2, 4, 5)  # exams a day, the usual number first


class BadNotice(Exception):
    """The notice does not look the way this reader expects."""


def read_time(text):
    """'11:45 -1:45 PM' -> (705, 825), in minutes from midnight."""
    m = TIME.search(text)
    if not m:
        return None
    h1, m1, h2, m2 = (int(m[i]) for i in range(1, 5))
    # UIU's exam times are always on a multiple of five, so 11:09 is a misread 11:00.
    if not (1 <= h1 <= 12 and 1 <= h2 <= 12 and m1 < 60 and m2 < 60) or m1 % 5 or m2 % 5:
        return None
    end = h2 % 12 * 60 + m2 + (720 if m[5].upper() == "PM" else 0)
    start = h1 % 12 * 60 + m1
    if start + 720 < end:  # the start shares the end's half of the day
        start += 720
    return (start, end) if 60 <= end - start <= 240 else None


def parse_cell(text):
    """Splits one box into entries: the codes that share an exam, and for whom.

    'CSE 4451 /CSE 451 (BSCSE)/DS 4123 (BSDS) (Only Final Exam)' holds two.
    """
    text = clean(text)
    final_only = bool(re.search(r"only\s*final", text, re.I))
    codes = find_codes(text)
    entries, start = [], 0
    tags = list(TAG.finditer(text))
    for i, tag in enumerate(tags):
        mine = [c for a, _, c in codes if start <= a < tag.start()]
        start = tag.end()
        programs = sorted({"BSCSE" if re.fullmatch(_CSE, g, re.I) else "BSDS" for g in tag.groups() if g})
        if mine:
            entries.append((mine, programs))
    rest = [c for a, _, c in codes if a >= start]
    if rest:
        entries.append((rest, []))
    result = []
    for mine, programs in entries:
        for group in _split_current(list(dict.fromkeys(mine))):
            current = [c for c in group if is_current(c)]
            result.append(
                {
                    "code": (current or group)[0],
                    "aliases": [c for c in group if c != (current or group)[0]],
                    "programs": programs,
                    "finalOnly": final_only,
                }
            )
    return result


def _split_current(codes):
    """Two current codes in one tag are two courses; an old code goes with its neighbour."""
    current = [c for c in codes if is_current(c)]
    if len(current) <= 1:
        return [codes]
    groups = [[c] for c in current]
    for i, code in enumerate(codes):
        if code in current:
            continue
        after = next((c for c in codes[i + 1 :] if c in current), None)
        owner = after or current[-1]
        groups[current.index(owner)].append(code)
    return groups


def _key(entries):
    return tuple((e["code"], tuple(e["aliases"]), tuple(e["programs"]), e["finalOnly"]) for e in entries)


def read_cell(cell):
    """Parses every reading of a cell.

    Returns the winner, whether all agree, and the codes only the losers had.
    """
    parsed = [parse_cell(r) for r in cell.readings]
    parsed = [p for p in parsed if p]
    if not parsed:
        return [], True, []
    # Prefer readings whose prefixes UIU uses, so 'CS 221' loses to 'CSI 221'.
    known = [p for p in parsed if all(c.split()[0] in PREFIXES for e in p for c in [e["code"], *e["aliases"]])]
    winner_key = vote([_key(p) for p in known or parsed])
    winner = next(p for p in parsed if _key(p) == winner_key)
    codes = [{c for e in p for c in [e["code"], *e["aliases"]]} for p in known or parsed]
    mine = {c for e in winner for c in [e["code"], *e["aliases"]]}
    return winner, all(c == mine for c in codes) and bool(known), sorted(set().union(*codes) - mine)


def parse_exam_routine(data):
    """Returns the exam days, slot times and courses, or raises BadNotice."""
    pages = read_document(data)
    problem = None
    for per_day in SLOTS:  # with a wrong number the times of the slots contradict each other
        try:
            return _read_pages(pages, per_day)
        except BadNotice as error:
            problem = problem or error
    raise problem


def _read_pages(pages, per_day):
    slots = {"mid": [], "final": []}
    courses, days = [], 0
    for page in pages:
        days += _read_page(page, days, slots, courses, per_day)
    if not courses:
        raise BadNotice("no exam timetable found")
    return {
        "title": clean(" ".join(p.above for p in pages)),
        "days": days,
        "slots": slots,
        "fridaySlots": _friday_slots(" ".join(p.below for p in pages), per_day),
        "courses": _merge(courses),
        "scanned": any(p.scanned for p in pages),
    }


def _row_at(rows, y):
    return next((i for i, r in enumerate(rows) if r[0] < y < r[1]), None)


def _same_column(cells, known):
    """Every box with the same left and right edges as the known ones."""
    x0, x1 = (sorted(getattr(c, side) for c in known)[len(known) // 2] for side in ("x0", "x1"))
    return [c for c in cells if abs(c.x0 - x0) < 25 and abs(c.x1 - x1) < 25]


def _read_page(page, days, slots, courses, per_day):
    """Adds one page to `slots` and `courses`; returns how many days it covers."""
    timed = [(c, vote([t for t in map(read_time, c.readings) if t])) for c in page.cells]
    timed = [(c, t) for c, t in timed if t]
    if not timed:
        return 0
    # Mid-term times are printed on the left of the courses, final times on the right.
    sides = {
        "mid": [(c, t) for c, t in timed if c.cx < page.width / 2],
        "final": [(c, t) for c, t in timed if c.cx > page.width / 2],
    }
    if not all(sides.values()):
        raise BadNotice("the mid and final exam time columns were not both found")
    left = max(c.x1 for c, _ in sides["mid"])
    right = min(c.x0 for c, _ in sides["final"])

    # A slot is one box in a time column, whether or not its text was readable.
    rows = []
    boxes = [c for column in sides.values() for c in _same_column(page.cells, [c for c, _ in column])]
    for cell in sorted(boxes, key=lambda c: c.cy):
        if _row_at(rows, cell.cy) is None:
            rows.append((cell.y0, cell.y1))
    if len(rows) % per_day:
        raise BadNotice(f"{len(rows)} exam rows on a page is not a whole number of days")

    for exam, column in sides.items():
        for slot in range(per_day):
            # Every reading of the same slot on every day gets a vote.
            mine = [c for c, _ in column if _row_at(rows, c.cy) % per_day == slot]
            times = [t for c in mine for t in map(read_time, c.readings) if t]
            if not times:
                raise BadNotice(f"no {exam} time could be read for slot T{slot + 1}")
            time = vote(times)
            if times.count(time) <= len(times) / 2:
                raise BadNotice(f"{exam} slot T{slot + 1} has conflicting times: {times}")
            if len(slots[exam]) <= slot:
                slots[exam].append({"start": time[0], "end": time[1]})
            elif tuple(slots[exam][slot].values()) != time:
                raise BadNotice(f"{exam} slot T{slot + 1} changes time between pages")
        if any(a["end"] > b["start"] for a, b in zip(slots[exam], slots[exam][1:])):
            raise BadNotice(f"{exam} exam slots overlap: {slots[exam]}")

    for cell in page.cells:
        i = _row_at(rows, cell.cy)
        if i is None:
            continue
        day, slot = days + i // per_day + 1, i % per_day + 1
        if cell.x0 < left - 8 or cell.x1 > right + 8:
            label = vote([m[1] for r in cell.readings if (m := re.fullmatch(r"\W*Day\s*(\d)\W*", r, re.I))])
            if label and int(label) != day:
                raise BadNotice(f"the label Day {label} is where day {day} should be")
            continue
        entries, sure, doubts = read_cell(cell)
        if not entries and re.search(r"\d{3}", cell.text):
            raise BadNotice(f"could not read this box: {cell.text!r}")
        courses += [{**entry, "day": day, "slot": slot, "check": not sure, "doubts": doubts} for entry in entries]
    return len(rows) // per_day


def _merge(courses):
    """Joins entries for the same code, slot and rule that were printed twice."""
    merged = {}
    for c in courses:
        key = (c["code"], c["day"], c["slot"], c["finalOnly"])
        if key in merged:
            old = merged[key]
            # No tag means every program, so it stays that way.
            old["programs"] = sorted({*old["programs"], *c["programs"]}) if old["programs"] and c["programs"] else []
            old["aliases"] = list(dict.fromkeys([*old["aliases"], *c["aliases"]]))
            old["check"] = old["check"] or c["check"]
        else:
            merged[key] = dict(c)
    return list(merged.values())


def _friday_slots(notes, per_day=3):
    """Times for an exam day that falls on a Friday, if the notes give them.

    Returns one entry per slot, None where the normal time still applies.
    """
    m = re.search(r"held on Friday(.{0,300})", notes, re.I | re.S)
    if not m:
        return None
    result = []
    for slot in range(1, per_day + 1):
        part = re.search(rf"Slot\s*{slot}\s*:?(.*?)(?=Slot\s*\d|$)", m[1], re.I | re.S)
        time = read_time(part[1]) if part else None
        result.append({"start": time[0], "end": time[1]} if time else None)
    return result if any(result) else None
