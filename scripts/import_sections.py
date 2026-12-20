"""Adds a section list by hand, such as one downloaded from UCAM.

    python scripts/import_sections.py routine.pdf "Spring 2027"
"""
import datetime
import sys
from pathlib import Path

from update_data import CATALOG, DATA, READER, check_sections, learn, load, save, sections_file
from uiu.sections import parse_sections
from uiu.site import Term, fingerprint

if len(sys.argv) != 3 or not (term := Term.find(sys.argv[2])):
    sys.exit(__doc__)
data = Path(sys.argv[1]).read_bytes()
sections, warnings = parse_sections(data)
check_sections(sections, warnings)
catalog = load(CATALOG, {})
source = {"title": "UIU class routine", "url": "https://cse.uiu.ac.bd/notice/", "published": datetime.date.today().isoformat()}
result = sections_file(term, sections, warnings, fingerprint(str(READER), data), source, catalog)
save(DATA / "sections.json", result)
save(CATALOG, learn(catalog, result["sections"]))
print(f"{term}: {len(sections)} sections, faculty names: {'yes' if result['hasFaculty'] else 'no'}")
for warning in warnings:
    print("  " + warning)
