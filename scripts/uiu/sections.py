"""Reads section lists: the CSE class routine, and the university's room list.

The class routine (PDF, Word, Excel or a table on the notice page) names the
faculty. The room list (Excel) does not, but has the same sections and times.
"""
import csv
import html
import io
import re
import zipfile

from .codes import PROGRAMS
from .exams import BadNotice
from .scan import clean, read_document, rows_of

DAYS = ("Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri")
TIME = r"(\d{1,2})\s*:\s*(\d{2})\s*:?\s*([AP])\.?M\.?"
NO_FACULTY = re.compile(r"^(|tba|to be announced.*|n/?a|-+)$", re.I)

_HEADERS = {
    "sl": "serial", "program": "program", "coursecode": "code", "formalcode": "code", "title": "title",
    "coursetitle": "title", "section": "section", "room": "room1", "room1": "room1", "room2": "room2",
    "day": "day1", "day1": "day1", "day2": "day2", "time": "time1", "time1": "time1", "time2": "time2",
    "starttime": "start", "endtime": "end", "facultyname": "faculty", "faculty": "faculty",
    "facultyinitial": "initial", "initial": "initial", "credit": "credit", "cr": "credit",
}  # fmt: skip
_REQUIRED = {"program", "code", "title", "section", "day1"}


def minutes(text):
    m = re.fullmatch(rf"\s*{TIME}\s*", str(text), re.I)
    if not m or not (1 <= int(m[1]) <= 12 and int(m[2]) < 60):
        raise ValueError(f"not a time: {text!r}")
    return int(m[1]) % 12 * 60 + int(m[2]) + (720 if m[3].upper() == "P" else 0)


def time_range(text):
    parts = re.findall(TIME, str(text), re.I)
    if len(parts) != 2:
        raise ValueError(f"not a time range: {text!r}")
    start, end = (minutes(f"{h}:{m} {half}M") for h, m, half in parts)
    if not 20 <= end - start <= 360:
        raise ValueError(f"impossible class time: {text!r}")
    return start, end


def _header(row):
    """Maps column numbers to field names, or returns None if this is no header."""
    names = {i: _HEADERS.get(re.sub(r"[^a-z0-9]", "", str(v or "").lower())) for i, v in enumerate(row)}
    names = {i: n for i, n in names.items() if n}
    fields = set(names.values())
    return names if _REQUIRED <= fields and fields & {"time1", "start"} else None


def sections_from_rows(rows):
    """Turns table rows, header included, into sections. Returns (sections, warnings)."""
    columns, sections, warnings, seen = None, [], [], set()
    for number, row in enumerate(rows, 1):
        header = _header(row)
        if header:
            columns = header
            continue
        if not columns:
            continue
        cell = {n: clean(str(row[i] if i < len(row) and row[i] is not None else "")) for i, n in columns.items()}
        program = cell["program"].upper()
        if program not in PROGRAMS:
            continue
        try:
            section = _section(cell, program)
        except ValueError as error:
            warnings.append(f"Row {number}, {cell['code']} {cell['section']}: {error}")
            continue
        key = (program, section["code"], section["section"])
        if key in seen:
            warnings.append(f"Row {number}: {' '.join(key)} is listed twice; the first is used")
            continue
        seen.add(key)
        section["serial"] = len(sections) + 1
        sections.append(section)
    if columns is None:
        raise BadNotice("no section table found")
    return sections, warnings


def _section(cell, program):
    code = re.sub(r"^([A-Za-z]+)\s*(\d+[A-Za-z]?)$", r"\1 \2", cell["code"]).upper()
    if not re.fullmatch(r"[A-Z]{2,4} \d{3,4}[A-Z]?", code):
        raise ValueError("unreadable course code")
    # "A (If Required)" and "BA (New)" are sections A and BA.
    name = re.sub(r"\(.*|\bif\s+requir.*", "", cell["section"], flags=re.I).strip()
    if not re.fullmatch(r"[A-Za-z]{1,3}\d?", name):
        raise ValueError(f"unreadable section {cell['section']!r}")
    if not cell["title"]:
        raise ValueError("no title")

    meetings = []
    for k in ("1", "2"):
        day = cell.get(f"day{k}", "").title()[:3]
        if not day:
            continue
        if day not in DAYS:
            raise ValueError(f"unreadable day {cell[f'day{k}']!r}")
        if "start" in cell:
            start, end = minutes(cell["start"]), minutes(cell["end"])
            if not 20 <= end - start <= 360:
                raise ValueError(f"impossible class time {cell['start']} - {cell['end']}")
        else:
            start, end = time_range(cell.get(f"time{k}") or cell["time1"])
        room = cell.get(f"room{k}") or cell.get("room1", "")
        if room.count("(") > room.count(")"):  # cut off at the edge of its column
            room += ")"
        meetings.append({"day": day, "start": start, "end": end, "room": room})
    if not meetings:
        raise ValueError("no class time")
    faculty = cell.get("faculty", "")
    return {
        "program": program,
        "code": code,
        "title": cell["title"],
        "section": name,
        "faculty": "TBA" if NO_FACULTY.match(faculty) else faculty,
        "initial": cell.get("initial", ""),
        "credit": cell.get("credit", ""),
        "meetings": meetings,
        "serial": 0,
        "notes": "(If Required)" if re.search(r"if\s+requir", cell["section"], re.I) else "",
        "uncertain": [],
    }


def html_rows(page):
    """Rows of every table in a notice page."""
    for row in re.findall(r"<tr\b.*?</tr>", page, re.I | re.S):
        cells = re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]>", row, re.I | re.S)
        yield [clean(html.unescape(re.sub(r"<[^>]+>", " ", c))) for c in cells]


def _xlsx_rows(data):
    from openpyxl import load_workbook

    for sheet in load_workbook(io.BytesIO(data), read_only=True, data_only=True):
        yield from sheet.values


def _xls_rows(data):
    import xlrd

    for sheet in xlrd.open_workbook(file_contents=data).sheets():
        yield from (sheet.row_values(i) for i in range(sheet.nrows))


def _docx_rows(data):
    from docx import Document

    for table in Document(io.BytesIO(data)).tables:
        yield from ([c.text for c in row.cells] for row in table.rows)


def file_rows(data):
    """Rows of the tables in a file, whatever its name says it is."""
    if data[:4] == b"PK\x03\x04":
        names = zipfile.ZipFile(io.BytesIO(data)).namelist()
        return list(_docx_rows(data) if "word/document.xml" in names else _xlsx_rows(data))
    if data[:4] == b"\xd0\xcf\x11\xe0":
        return list(_xls_rows(data))
    if data[:4] in (b"%PDF", b"\x89PNG") or data[:3] == b"\xff\xd8\xff":
        return [[c.text for c in row] for page in read_document(data) for row in _aligned_rows(page)]
    return list(csv.reader(io.StringIO(data.decode("utf-8-sig"))))


def _aligned_rows(page):
    """Rows with an empty cell wherever the header has a column and the row does not."""
    rows = rows_of(page)
    widest = max(rows, key=len, default=[])
    for row in rows:
        if len(row) == len(widest):
            yield row
        else:
            slots = [next((c for c in row if c.x0 <= w.cx <= c.x1), None) for w in widest]
            yield [c or type(w)(w.x0, w.y0, w.x1, w.y1) for c, w in zip(slots, widest)]


def parse_sections(data):
    return sections_from_rows(file_rows(data))


def complete(sections, *others):
    """Fills in credits and cut-off titles that another list knows."""
    titles, credits = {}, {}
    for s in [x for group in (sections, *others) for x in group]:
        key = (s["program"], s["code"])
        if len(s["title"]) > len(titles.get(key, "")):
            titles[key] = s["title"]
        if s.get("credit"):
            credits.setdefault(key, str(s["credit"]))
    for s in sections:
        key = (s["program"], s["code"])
        if titles[key].lower().startswith(s["title"].lower()[:12]):
            s["title"] = titles[key]
        s["credit"] = str(s["credit"] or credits.get(key, ""))
    return sections
