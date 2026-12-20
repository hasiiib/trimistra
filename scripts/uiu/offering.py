"""Reads a course offering: credits, prerequisites and the exam day of each course."""
import re

from .codes import find_codes
from .exams import BadNotice
from .scan import read_document, rows_of, vote

COLUMNS = ("serial", "code", "title", "credit", "prerequisite", "day", "slot")


def _looks(cell, row):
    # Titles are mostly known already; everything else is read three times.
    if len(row) != len(COLUMNS):
        return 1
    return {"code": 3, "credit": 3, "prerequisite": 3, "day": 3, "slot": 3}.get(COLUMNS[row.index(cell)], 1)


def _code(cell):
    found = [f[0][2] for r in cell.readings if len(f := find_codes(r)) == 1]
    return vote(found)


def _number(cell, pattern):
    return vote([int(m[1].translate(str.maketrans("lIi|]!", "111111"))) for r in cell.readings if (m := re.search(pattern, r))])


def _title(cell):
    text = re.sub(r"\s*\(.*?Trimester\)?\s*$", "", cell.text, flags=re.I)  # "(It will be offered in ...)"
    return re.sub(r"\bAl\b", "AI", re.sub(r"\s+[|l]$", " I", re.sub(r"\s+(Il|I1|ll|Ii)$", " II", text)))


def _prerequisites(cell):
    """The codes that most readings agree on."""
    read = [tuple(dict.fromkeys(c for _, _, c in find_codes(r))) for r in cell.readings]
    counts = {code: sum(code in r for r in read) for r in read for code in r}
    return [code for code, n in counts.items() if n > len(read) / 2]


def parse_offering(data):
    """Returns one entry per course and program, with exam day and slot or None."""
    program, courses, scanned, title = None, {}, False, ""
    for page in read_document(data, looks=_looks):
        scanned = scanned or page.scanned
        title += " " + page.above
        for row in rows_of(page):
            heading = re.search(r"Program\s*:?\s*(BSCSE|BSDS)", " ".join(c.text for c in row), re.I)
            if heading:
                program = heading[1].upper()
            if len(row) != len(COLUMNS):
                continue
            cells = dict(zip(COLUMNS, row))
            code = _code(cells["code"])
            if not code:
                continue
            none = re.search(r"N\s*/?\s*A", cells["day"].text + " " + cells["slot"].text)
            day = _number(cells["day"], r"Day\s*([\dlIi|\]!])(?!\w)")
            slot = _number(cells["slot"], r"T\s*([1-3lIi|\]!])")
            credit = _number(cells["credit"], r"^\W*?([\dlIi|\]!])(?:\.0+)?\W*$")
            courses.setdefault(
                (program, code),
                {
                    "program": program,
                    "code": code,
                    "title": _title(cells["title"]),
                    "credit": credit,
                    "prerequisites": _prerequisites(cells["prerequisite"]),
                    "day": None if none else day,
                    "slot": None if none else slot,
                },
            )
    if len(courses) < 20:
        raise BadNotice(f"only {len(courses)} courses could be read from the offering")
    return {"title": title.strip(), "scanned": scanned, "courses": list(courses.values())}
