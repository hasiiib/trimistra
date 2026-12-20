"""Course codes and programs, as UIU writes them."""
import re

PROGRAMS = ("BSCSE", "BSDS")

# Department prefixes seen in UIU notices. A prefix outside this list is kept,
# but the course is marked for checking.
PREFIXES = {
    "ACT", "BDS", "BIO", "BUS", "CE", "CHE", "CHEM", "CSE", "CSI", "DS", "ECO", "EEE", "ENG", "FIN", "GED",
    "HRM", "IPE", "LAW", "MATH", "MGT", "MIS", "MKT", "PHY", "PMG", "PSY", "SOC", "STAT", "TEC", "URC",
}  # fmt: skip
_DIGITS = str.maketrans("OoQIl|!SsBZz", "000111155822")
_LETTERS = str.maketrans("0158|!", "OISBII")
# Prefix, number, optional suffix letter (CSE 4000A, also printed CSE 4000 A). Digits may be misread.
_CODE = re.compile(r"(?<![A-Za-z0-9])([A-Z][A-Z015|!]{1,3})\s?([0-9OoQIl|!]{3,4})(?:([A-Z])|(?<=4000) ([ABC]))?(?![A-Za-z0-9])")

def tidy_code(prefix, number, suffix=None):
    return f"{prefix.translate(_LETTERS)} {number.translate(_DIGITS)}{suffix or ''}"


def find_codes(text):
    """Returns (start, end, code) for every course code in the text."""
    found = []
    for m in _CODE.finditer(text):
        code = tidy_code(m[1], m[2], m[3] or m[4])
        if code.split()[0] in PREFIXES or not any(ch in "015|!" for ch in m[1]):
            found.append((m.start(), m.end(), code))
    return found


def is_current(code):
    """Four-digit codes are the current syllabus, three-digit ones the old one."""
    return bool(re.search(r" \d{4}[A-Z]?$", code))
