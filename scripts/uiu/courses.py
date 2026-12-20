"""Reads course titles and credits from the curriculum pages on UIU's websites."""
import html
import re

from .codes import is_current
from .site import CSE, DS, fetch

# The first page that lists a course decides its title and credit.
PLANS = (
    (f"{CSE}/ug-program/course-plan/", "BSCSE"),
    (f"{CSE}/ug-program/course-description/", "BSCSE"),
    (f"{DS}/ug-program/course-plan/", "BSDS"),
)
_CODE = r"([A-Z]{2,4}) ?(\d{4}) ?([A-C])?"
_CREDIT = r"(\d{1,2})(?:\.\d+)?"


def _text(fragment):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).replace("\u200b", "").strip()


def _title(text):
    return re.sub(r"\s*[–—]\s*|\s+-\s+", " - ", text).strip(" :-")


def parse_plan(page):
    """Returns {code: {title, credit}} for each course a page describes."""
    page = re.sub(r"(?is)<(script|style)\b.*?</\1>", "", page)
    found = {}

    def add(code, title, credit):
        code = f"{code[1]} {code[2]}{code[3] or ''}"
        if is_current(code) and re.search(r"[A-Za-z]{3}", title) and 0 < int(credit) <= 12:
            found.setdefault(code, {"title": _title(title), "credit": int(credit)})

    for row in re.split(r"(?i)</tr>", page):  # | 1 | ENG 1011 | English I | 3.0 |
        cells = [_text(c) for c in re.findall(r"(?is)<t[dh]\b[^>]*>(.*?)</t[dh]>", row)]
        for code, title, credit in zip(cells, cells[1:], cells[2:]):
            code, credit = re.fullmatch(rf"(?:\d+ )?{_CODE}", code), re.fullmatch(_CREDIT, credit)
            if code and credit:
                add(code, title, credit[1])

    # ENG 1011: English I / Course Code: / ENG 1011 / Credit Hour: / 3.00
    text = _text(page)
    for m in re.finditer(rf"Course Code ?: ?{_CODE} Credit Hours? ?: ?{_CREDIT}", text):
        before = text[max(0, m.start() - 200) : m.start()]
        heading = list(re.finditer(rf"{m[1]} ?{m[2]} ?{m[3] or ''} ?[:–-]? ?", before))
        if heading:
            add(m, before[heading[-1].end() :], m[4])
    return found


def read_plans():
    """The courses on every curriculum page, and the pages that could not be read."""
    courses, unreadable = {}, []
    for url, program in PLANS:
        try:
            found = parse_plan(fetch(url).decode("utf-8", "replace"))
        except OSError as error:
            print(f"  {url}: {error}")
            found = {}
        if len(found) < 30:
            unreadable.append(url)
            continue
        for code, course in found.items():
            entry = courses.setdefault(code, {**course, "programs": []})
            entry["programs"] = sorted({*entry["programs"], program})
    return courses, unreadable
