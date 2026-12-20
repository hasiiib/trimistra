# Trimistra

**Plan your UIU trimester in one place: exam days, class sections and tuition fee.**

For CSE and Data Science students at United International University. It runs in the browser, with no sign-in. This is an independent student project, not an official UIU website.

## The tools

| Tool | What it does |
|---|---|
| **Course Selection** | Shows the exam day and time slot of each course before pre-advising, and warns when two exams clash |
| **Section Planner** | Builds class routines without conflicts from the published sections, with faculty preferences, day filters, comparison and PDF, PNG, XLSX, CSV, JSON and ICS export |
| **Tuition Fee Calculator** | Works out the trimester fee and how much to pay by each installment deadline |

## Where the data comes from

A GitHub Actions workflow checks UIU's websites every day and publishes what is new. It always follows the upcoming trimester.

| Data | Source | File |
|---|---|---|
| Exam days and slots | The "Exam Routine" notice at [cse.uiu.ac.bd/notice](https://cse.uiu.ac.bd/notice/), checked against the "Course Offering" notice | `public/data/exams.json` |
| Sections and faculty | The "Class Routine" notice at cse.uiu.ac.bd. Without one, the section list uploaded at uiu.ac.bd, which has no faculty names | `public/data/sections.json` |
| Installment dates, percentages, late fine and registration payment | The [academic calendar](https://www.uiu.ac.bd/academics/calendar/) of each trimester | `src/tuition/lib/uiu.json` |
| Fee per credit, trimester fee, retake reduction and spouse waiver | The [tuition fees](https://www.uiu.ac.bd/admission/tuition-fees-payment-policies/tuition-fees-waiver/) and [waiver policy](https://www.uiu.ac.bd/admission/tuition-fees-payment-policies/scholarship-tuition-fee-and-other-fees-waiver-policy/) pages | `src/tuition/lib/uiu.json` |

Until the upcoming trimester's section list is published, Section Planner shows "Coming soon". It opens on its own when the list arrives, and closes again when UIU announces the trimester after that.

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

## Before you register

Confirm exam days, sections, faculty and fees with UIU. They can change after they are published.
