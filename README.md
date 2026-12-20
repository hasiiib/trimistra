<div align="center">

<img src="public/favicon.svg" alt="" width="72">

# Trimistra

**Plan your UIU trimester in one place: exam days, class sections and tuition fee.**

[![Open the website](https://img.shields.io/badge/Open_the_website-trimistra.pages.dev-f47721?style=for-the-badge)](https://trimistra.pages.dev/)

[![Daily UIU check](https://github.com/hasiiib/trimistra/actions/workflows/update-data.yml/badge.svg)](https://github.com/hasiiib/trimistra/actions/workflows/update-data.yml)

[Course Selection](https://trimistra.pages.dev/course-selection/) · [Section Planner](https://trimistra.pages.dev/section-planner/) · [Tuition Fee Calculator](https://trimistra.pages.dev/tuition-calculator/)

<a href="https://trimistra.pages.dev/"><img src="docs/home.png" alt="The Trimistra welcome page with its three tools" width="820"></a>

</div>

Trimistra is free and needs no sign-in. Course Selection and Section Planner cover **CSE and Data Science** at United International University.

> [!NOTE]
> This is an independent student project, not an official UIU website. Exam days, sections, faculty and fees can change after they are published, so confirm them with UIU before you register or pay.

## The tools

### [Course Selection](https://trimistra.pages.dev/course-selection/)

Use it before pre-advising to choose courses whose exams don't clash.

1. Search for a course by its code, old code or title, and add it.
2. See the day and time slot of its mid-term and final exam.
3. Look for the red notes: they mark courses that clash with the ones you've added.

<a href="https://trimistra.pages.dev/course-selection/"><img src="docs/course-selection.png" alt="Four selected courses and their mid-term exam routine, with no clashes" width="820"></a>

### [Section Planner](https://trimistra.pages.dev/section-planner/)

Finds every class routine without a time conflict.

1. Choose your courses and, if you like, your preferred faculty.
2. Generate the routines, then filter them by class days or sort by morning or noon classes.
3. Compare the ones you like and export one as PDF, PNG, XLSX, CSV, JSON or ICS for your calendar.

It shows "Coming soon" until UIU publishes the section list of the upcoming trimester, then opens on its own.

<a href="https://trimistra.pages.dev/section-planner/"><img src="docs/section-planner.png" alt="A generated class routine with filters for class days and faculty" width="820"></a>

<sub>Shown with Fall 2026 sections.</sub>

### [Tuition Fee Calculator](https://trimistra.pages.dev/tuition-calculator/)

Shows how much to pay by each installment deadline, so you can avoid the late fine.

1. Enter your student ID, credits and fee per credit.
2. Add any waiver, scholarship, retake or amount you've already paid.
3. See each installment with its date, and how the total adds up.

Your student ID stays in your own browser.

<a href="https://trimistra.pages.dev/tuition-calculator/"><img src="docs/tuition-calculator.png" alt="A payment plan with the amount and date of each installment" width="820"></a>

## Always up to date

A GitHub Actions workflow checks UIU's websites every day and publishes what is new. It always follows the upcoming trimester.

| Data | Source | File |
|---|---|---|
| Exam days and slots | The "Exam Routine" notice at [cse.uiu.ac.bd/notice](https://cse.uiu.ac.bd/notice/), checked against the "Course Offering" notice | `public/data/exams.json` |
| Sections and faculty | The "Class Routine" notice at cse.uiu.ac.bd. Without one, the section list uploaded at uiu.ac.bd, which has no faculty names | `public/data/sections.json` |
| Installment dates, percentages, late fine and registration payment | The [academic calendar](https://www.uiu.ac.bd/academics/calendar/) of each trimester | `src/tuition/lib/uiu.json` |
| Fee per credit, trimester fee, retake reduction and spouse waiver | The [tuition fees](https://www.uiu.ac.bd/admission/tuition-fees-payment-policies/tuition-fees-waiver/) and [waiver policy](https://www.uiu.ac.bd/admission/tuition-fees-payment-policies/scholarship-tuition-fee-and-other-fees-waiver-policy/) pages | `src/tuition/lib/uiu.json` |

Two rules are not on those pages and have to be changed by hand in `src/tuition/lib/policy.ts`: the 13-credit limit on scholarships, and the batch from which a spouse waiver needs a minimum GPA to start.

UIU often publishes scanned pictures, which are read with Tesseract OCR. Before anything is replaced, the new data has to pass its checks. If a notice can't be read, the site keeps the earlier data and links to the notice, and the workflow run fails so that GitHub emails the repository owner.

### Adding a section list by hand

If UIU shares the section list only on UCAM, download it as PDF, Excel, Word or CSV and run:

```bash
python scripts/import_sections.py routine.pdf "Spring 2027"
```

Then commit `public/data/sections.json` and `scripts/catalog.json`.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or later.

```bash
npm install
npm run dev
```

Open http://localhost:5173. To run the tests and a production build:

```bash
npm test
npm run build
```

To run the data update too, you need Python 3.11 or later and Tesseract (`sudo apt install tesseract-ocr`):

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest tests
.venv/bin/python scripts/update_data.py
```

Reading a new scanned notice takes several minutes. When nothing is new, it takes seconds.

## Publish on Cloudflare Pages

1. In the [Cloudflare dashboard](https://dash.cloudflare.com/), open **Workers & Pages**, then **Create**, **Pages**, **Connect to Git**, and choose this repository.
2. Set the production branch to `main`, the build command to `npm run build` and the output directory to `dist`.
3. Select **Save and Deploy**.

Every push to `main` publishes the site again, including the daily data updates.

## Found a mistake?

[Open an issue](https://github.com/hasiiib/trimistra/issues/new) and say which course, section or fee is wrong, with a link to UIU's notice if you have one.
