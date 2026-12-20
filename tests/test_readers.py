import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

from uiu.codes import find_codes  # noqa: E402
from uiu import exams as exam_reader  # noqa: E402
from uiu.courses import parse_plan  # noqa: E402
from uiu.exams import BadNotice, _friday_slots, parse_cell, read_cell, read_time  # noqa: E402
from uiu.scan import Cell, Page  # noqa: E402
from uiu.sections import complete, html_rows, sections_from_rows  # noqa: E402
from uiu.site import Notice, Term, fetch  # noqa: E402
import update_data  # noqa: E402
from update_data import check_sections, combine  # noqa: E402


def codes(text):
    return [(e["code"], e["aliases"], e["programs"], e["finalOnly"]) for e in parse_cell(text)]


def test_boxes_of_the_exam_routine():
    assert codes("ENG 1011/ENG 101 (BSCSE/BSDS)") == [("ENG 1011", ["ENG 101"], ["BSCSE", "BSDS"], False)]
    assert codes("CSI 309/CSE 4509 (BSCSE)/ CSE 4511 (BSDS)") == [
        ("CSE 4509", ["CSI 309"], ["BSCSE"], False),
        ("CSE 4511", [], ["BSDS"], False),
    ]
    assert codes("CSE 4451 /CSE 451 (BSCSE)/DS 4123 (BSDS) (Only Final Exam)") == [
        ("CSE 4451", ["CSE 451"], ["BSCSE"], True),
        ("DS 4123", [], ["BSDS"], True),
    ]
    # Two current codes are two courses; an unnumbered department is left out.
    assert codes("BDS 1201/BDS 1202 (BSCSE) BDS 1201 (BSDS)") == [
        ("BDS 1201", [], ["BSCSE"], False),
        ("BDS 1202", [], ["BSCSE"], False),
        ("BDS 1201", [], ["BSDS"], False),
    ]
    assert codes("489 (Op II)/ CSE 4889 (BSCSE) (Elec) DS 4889 (BSDS)")[0][0] == "CSE 4889"
    assert codes("CSE 481/CSE 4181 (Only Final Exam)") == [("CSE 4181", ["CSE 481"], [], True)]


def test_ocr_mistakes():
    assert [c for _, _, c in find_codes("CS! 341/ CSE 38l1, CSE 4000 A")] == ["CSI 341", "CSE 3811", "CSE 4000A"]
    cell = Cell(0, 0, 1, 1, readings=["CS! 221/ CSE 3521(BSCSE)", "CSI 221/ CSE 3521(BSCSE)", "CS| 221/ CSE 3521(BSCSE)"])
    entries, sure, _ = read_cell(cell)
    assert sure and entries[0]["aliases"] == ["CSI 221"]
    broken = "MATH 201/MATH 2201 (8SCSE) MATH 1153 (BSDS)"
    assert codes(broken)[0] == ("MATH 2201", ["MATH 201"], ["BSCSE"], False)
    assert codes("CSI 227/ CSE 2217 (BSCSE/BSCS)")[0][2] == ["BSCSE", "BSDS"]
    assert codes("CSE 4777 (Elective) (BSCSE)")[0][2] == ["BSCSE"]
    _, sure, doubts = read_cell(Cell(0, 0, 1, 1, readings=["DS 4217", "DS 4211", "DS 4217"]))
    assert not sure and doubts == ["DS 4211"]


def test_times():
    assert read_time("11:45 -1:45 PM") == (705, 825)
    assert read_time("9:00 -11:00 AM") == (540, 660)
    assert read_time("2:30 - 4:30PM") == (870, 990)
    assert read_time("9:09 -11:00 AM") is None
    notes = "If the examination is held on Friday, the schedule will be: Slot 1: 8:30 AM – 10:30 AM, Slot 2: 11:00 AM – 1:00 PM, Slot 3: Will remain unchanged."
    assert _friday_slots(notes) == [{"start": 510, "end": 630}, {"start": 660, "end": 780}, None]
    assert _friday_slots("DO NOT complete your registration with conflicting exam routine.") is None


def test_trimester_names():
    assert str(Term.find("BSCSE Course Offering Spring 27")) == "Spring 2027"
    assert str(Term.find("roomsync-sections-fall-2026-4.xlsx")) == "Fall 2026"
    assert str(Term.find("Course Offerings (Summer 26) &#8211; Revised")) == "Summer 2026"
    assert Term.find("Withdrawal notice") is None
    assert Term.find("Fall 2026") < Term.find("Spring 2027") < Term.find("Summer 2027")


ROUTINE = [
    ["SL", "Program", "Course Code", "Title", "Section", "Room1", "Room2", "Day1", "Day2", "Time1", "Time2", "Faculty Name", "Faculty Initial", "Credit"],
    ["1", "BSCSE", "ACT 2111", "Accounting", "A", "401", "402", "Sat", "Tue", "08:30:AM - 09:50:AM", "12:31:PM – 01:50:PM", "Ishrat Jahan", "IJ", "3"],
    ["2", "BSCSE", "CSE 1110", "Intro", "B (If Required)", "327 (Computer Lab", "", "Wed", "", "08:30:AM - 11:00:AM", "", "To Be Announced later", "TBA", "1"],
    ["3", "BBA", "ACT 1101", "Other department", "A", "1", "", "Sat", "", "08:30:AM - 09:50:AM", "", "", "", "3"],
]  # fmt: skip


def test_class_routine_table():
    sections, warnings = sections_from_rows(ROUTINE)
    assert not warnings and len(sections) == 2
    first, second = sections
    assert first["meetings"] == [
        {"day": "Sat", "start": 510, "end": 590, "room": "401"},
        {"day": "Tue", "start": 751, "end": 830, "room": "402"},
    ]
    assert (second["section"], second["notes"], second["faculty"]) == ("B", "(If Required)", "TBA")
    assert second["meetings"] == [{"day": "Wed", "start": 510, "end": 660, "room": "327 (Computer Lab)"}]
    page = "<table>" + "".join("<tr>" + "".join(f"<td><p>{c}</p></td>" for c in row) + "</tr>" for row in ROUTINE) + "</table>"
    assert sections_from_rows(html_rows(page))[0] == sections


def test_room_list_table():
    sections, _ = sections_from_rows(
        [
            ("Program", "Course Code", "Course Title", "Section", "Day_1", "Day_2", "Start time", "End time", "Type", "Room"),
            ("BSDS", "DS 1101", "Fundamentals", "BA", "Sun", "Wed", "01:51 PM", "03:10 PM", "Class", "804"),
            ("BSDS", "DS 1102", "Lab", "BA", "Sun", None, "02:00 PM", "04:30 PM", "Lab", 509),
        ]
    )
    assert [m["day"] for m in sections[0]["meetings"]] == ["Sun", "Wed"]
    assert sections[0]["meetings"][0]["start"] == 831 and sections[0]["faculty"] == "TBA"
    assert len(sections[1]["meetings"]) == 1 and sections[1]["meetings"][0]["room"] == "509"
    complete(sections, [{"program": "BSDS", "code": "DS 1101", "title": "Fundamentals of Data Science", "credit": "3"}])
    assert (sections[0]["title"], sections[0]["credit"]) == ("Fundamentals of Data Science", "3")


def test_bad_rows_and_files_are_refused():
    with pytest.raises(BadNotice):
        sections_from_rows([["SL", "Course Code", "Title", "Cr", "Prerequisite", "Exam Day", "Exam Slot"]])
    broken = [ROUTINE[0], [*ROUTINE[1][:9], "08:30:AM - 07:50:AM", *ROUTINE[1][10:]]]
    sections, warnings = sections_from_rows(broken)
    assert not sections and "impossible class time" in warnings[0]
    with pytest.raises(BadNotice):
        check_sections(sections, warnings)
    with pytest.raises(ValueError):
        fetch("https://example.com/uiu.ac.bd.pdf")


def entry(code, day, slot, check=False, programs=("BSCSE",)):
    return {"code": code, "aliases": [], "programs": list(programs), "finalOnly": False, "day": day, "slot": slot, "check": check}


def offer(code, day, slot, **more):
    return {"program": "BSCSE", "code": code, "title": "T", "credit": 3, "prerequisites": [], "day": day, "slot": slot, **more}


def test_the_offering_confirms_or_questions_the_exam_day():
    exams = [entry("CSE 4509", 1, 1, check=True), entry("CSE 3313", 1, 3), entry("CSE 4777", 3, 3), entry("CSE 9999", 2, 1, check=True)]
    offered = [offer("CSE 4509", 1, 1), offer("CSE 3313", 2, 3), offer("CSE 4777", 3, None), offer("CSE 1112", None, None, credit=1)]
    result = {c["code"]: c for c in combine(exams, offered, {})}
    assert [result[c]["check"] for c in ("CSE 4509", "CSE 3313", "CSE 4777", "CSE 9999")] == [False, True, False, True]
    assert result["CSE 1112"]["day"] is None and result["CSE 1112"]["credit"] == 1


def test_one_course_in_two_slots_is_marked():
    result = combine([entry("CSE 4509", 1, 1), entry("CSE 4509", 2, 1)], [], {"CSE 4509": {"title": "OS", "credit": 3}})
    assert all(c["check"] for c in result)


def test_misread_codes_are_corrected_or_marked():
    catalog = {"CSE 3421": {"title": "Software Engineering", "credit": 3, "programs": ["BSCSE", "BSDS"], "aliases": ["CSI 321"]}}
    wrong = {**entry("CSE 3431", 5, 3, programs=()), "aliases": ["CSI 321"]}
    (fixed,) = combine([wrong], [], catalog, scanned=True)
    assert (fixed["code"], fixed["programs"], fixed["check"]) == ("CSE 3421", ["BSCSE", "BSDS"], False)
    (alias,) = combine([{**entry("CSE 3421", 5, 3, check=True), "aliases": ["CSI 327"]}], [], catalog, scanned=True)
    assert alias["aliases"] == ["CSI 321"]
    (unknown,) = combine([entry("CSE 3481", 5, 3)], [], catalog, scanned=True)
    assert unknown["check"]
    (exact,) = combine([entry("CSE 3481", 5, 3)], [], catalog, scanned=False)
    assert not exact["check"]
    both = {code: {"title": "", "credit": 3, "programs": ["BSDS"], "aliases": []} for code in ("DS 4217", "DS 4211")}
    unsure = entry("DS 4217", 1, 2, check=True, programs=("BSDS",))
    assert combine([{**unsure, "doubts": ["DS 4211"]}], [], both, scanned=True)[0]["check"]
    assert not combine([{**unsure, "doubts": ["DS 4Z17"]}], [], both, scanned=True)[0]["check"]


@pytest.mark.parametrize("times", [
    ["9:00 -11:00 AM", "11:45 -1:45 PM", "2:30 - 4:30PM"],
    ["8:30 -10:00 AM", "10:30 -12:00 PM", "12:30 -2:00 PM", "2:30 - 4:00PM"],
])  # fmt: skip
def test_the_number_of_exam_slots_a_day_can_change(times, monkeypatch):
    cells = []
    for i in range(len(times) * 6):
        y = i * 10
        for x, text in ((0, times[i % len(times)]), (200, f"CSE {1000 + i} (BSCSE)"), (900, times[i % len(times)])):
            cells.append(Cell(x, y, x + 100, y + 9, readings=[text]))
    page = Page(width=1000, height=1000, cells=cells, above="Spring 2028", below="", scanned=False)
    monkeypatch.setattr(exam_reader, "read_document", lambda data: [page])
    result = exam_reader.parse_exam_routine(b"")
    assert result["days"] == 6 and len(result["slots"]["mid"]) == len(times)
    last = result["courses"][-1]
    assert (last["day"], last["slot"]) == (6, len(times))


def test_section_lists_follow_the_upcoming_trimester(monkeypatch):
    header, row = ROUTINE[0], ROUTINE[1]
    rows = [header] + [[*row[:2], f"CSE {1000 + i}", *row[3:]] for i in range(120)]
    body = "<table>" + "".join("<tr>" + "".join(f"<td>{c}</td>" for c in r) + "</tr>" for r in rows) + "</table>"

    def routine(term):
        return Notice(f"Class Routine {term}", "https://cse.uiu.ac.bd/notice/x/", "2027-04-01T00:00:00", Term.find(term), [], body + term)

    monkeypatch.setattr(update_data, "uploads", lambda site, word: [])
    run = lambda found, old, upcoming: update_data.update_sections(found, old, {"problems": {}, "tried": {}}, {}, Term.find(upcoming))  # noqa: E731
    old = {"trimester": "Fall 2026", "hasFaculty": True, "fingerprint": ""}
    assert run([], old, "Spring 2027") is old
    spring = run([routine("Spring 2027")], old, "Spring 2027")
    assert spring["trimester"] == "Spring 2027" and spring["hasFaculty"] and len(spring["sections"]) == 120
    # Summer is announced: Spring's list is not taken for it, and Summer's is.
    assert run([routine("Spring 2027")], spring, "Summer 2027") is spring
    assert run([routine("Summer 2027"), routine("Spring 2027")], spring, "Summer 2027")["trimester"] == "Summer 2027"


def test_course_plan_pages():
    table = """<table><tr><td>1</td><td>CSE 4523</td><td>Simulation and Modeling</td><td>3.0</td></tr>
    <tr><td>15</td><td><b>15 CSE 4519</b></td><td>Distributed&nbsp;Systems</td><td>3.0</td></tr>
    <tr><td>CSE 4853</td><td>Internet of Things</td><td>3.0</td><td>EEE 4523</td><td>Internet of Things &#8211; I</td><td>3.0</td></tr>
    <tr><td>6</td><td>Core Courses</td><td>54.0</td><td>14.0</td></tr></table>"""
    found = parse_plan(table)
    assert found["CSE 4523"] == {"title": "Simulation and Modeling", "credit": 3}
    assert found["CSE 4519"]["title"] == "Distributed Systems" and found["EEE 4523"]["title"] == "Internet of Things - I"
    assert len(found) == 4
    detail = """<p>ENG 1011</p><h3>CSE 4000A: Final Year Design Project &#8211; I</h3><p>Course Code:</p><p>CSE 4000 A</p>
    <p>Credit Hour:</p><p>2.00</p><p>Prerequisite:</p><p>N/A</p><h3>DS 1502 Programming Laboratory</h3>
    <p>Course Code:</p><p>DS 1502</p><p>Credit Hour:</p><p>1.0</p>"""
    assert parse_plan(detail) == {
        "CSE 4000A": {"title": "Final Year Design Project - I", "credit": 2},
        "DS 1502": {"title": "Programming Laboratory", "credit": 1},
    }


def test_the_course_list_decides_titles_and_credits():
    plans = {
        "CSE 4523": {"title": "Simulation and Modeling", "credit": 3, "programs": ["BSCSE"]},
        "CSE 4399": {"title": "Special Topics", "credit": 3, "programs": ["BSCSE"]},
    }
    old = {"CSE 4399": {"title": "Special Topics - Robots", "credit": 1, "programs": [], "aliases": []}}
    catalog = update_data.learn_plans(old, plans)
    assert catalog["CSE 4399"] == {"title": "Special Topics - Robots", "credit": 3, "programs": ["BSCSE"], "aliases": []}
    # A routine that came out before UIU listed the course is completed later.
    exams = {"courses": [{"code": "CSE 4523", "title": "", "credit": None}, {"code": "BDS 1202", "title": "", "credit": None}]}
    first, unknown = update_data.with_credits(exams, catalog)["courses"]
    assert (first["title"], first["credit"]) == ("Simulation and Modeling", 3) and unknown["credit"] is None


def test_misread_offering_codes():
    catalog = {"DS 3522": {"title": "Data Visualization Laboratory", "credit": 1, "programs": ["BSDS"], "aliases": []}}
    offered = [
        offer("DS 3322", None, None, title="Data Visualization Laboratory"),
        offer("DS 449", None, None),
        offer("DS 4999", None, None, title="A new course"),
    ]
    result = {c["code"]: c for c in combine([entry("CSE 4509", 1, 1)], offered, catalog, scanned=True)}
    assert set(result) == {"CSE 4509", "DS 3522", "DS 4999"}
    assert result["DS 3522"]["credit"] == 1 and not result["DS 3522"]["check"] and result["DS 4999"]["check"]
