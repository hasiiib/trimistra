import { useEffect, useState } from "react";
import {
  clashesWith,
  findClashes,
  formatTime,
  idOf,
  search,
  sits,
  type Course,
  type Exam,
  type ExamRoutine,
  type Status,
} from "./exams";

const EXAM_NAMES: Record<Exam, string> = { mid: "Mid-term", final: "Final" };
const list = (items: string[]) => new Intl.ListFormat("en", { type: "conjunction" }).format(items);
const creditOf = (c: Course) => (c.credit === null ? "Credit not published" : `${c.credit} credit${c.credit === 1 ? "" : "s"}`);
const load = async (name: string) => {
  const response = await fetch(`/data/${name}.json`, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  return response.json();
};

export function App() {
  const [routine, setRoutine] = useState<ExamRoutine | null>(null);
  const [status, setStatus] = useState<Status>({});
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    load("exams").then(setRoutine, () => setFailed(true));
    load("status").then(setStatus, () => {}); // only adds notices
  }, []);

  if (failed)
    return (
      <main>
        <h2>Course Selection</h2>
        <p className="muted">The exam routine could not be loaded. Check your connection and reload the page.</p>
        <a className="secondary back" href="/">
          ← Back
        </a>
      </main>
    );
  return <main>{routine && <Planner routine={routine} status={status} />}</main>;
}

function Planner({ routine, status }: { routine: ExamRoutine; status: Status }) {
  const [query, setQuery] = useState("");
  const [program, setProgram] = useState("All");
  const [picked, setPicked] = useState<string[]>([]);

  const shown = search(routine.courses, query, program);
  const selected = picked.flatMap((id) => routine.courses.find((c) => idOf(c) === id) ?? []);
  const toggle = (c: Course) => setPicked((ids) => (ids.includes(idOf(c)) ? ids.filter((id) => id !== idOf(c)) : [...ids, idOf(c)]));
  const programs = [...new Set(routine.courses.flatMap((c) => c.programs))].sort();
  const credits = selected.reduce((sum, c) => sum + (c.credit ?? 0), 0);
  const unknown = selected.filter((c) => c.credit === null);

  const when = (c: Course) => {
    if (c.day === null || c.slot === null) return "No written exam slot";
    const time = routine.slots[c.finalOnly ? "final" : "mid"][c.slot - 1];
    return `Day ${c.day} · T${c.slot} · ${formatTime(time)}${c.finalOnly ? " · Final exam only" : ""}`;
  };

  return (
    <>
      <div className="section-top">
        <span className="eyebrow">COURSE SELECTION</span>
        <div className="totals">
          <span className="pill">{routine.trimester}</span>
          <span className="pill" role="status">
            Total credit: {credits}
            {unknown.length > 0 && "+"}
          </span>
        </div>
      </div>
      <h2>Check your exam days</h2>
      <p className="muted">
        Add the courses you plan to take. You’ll see the day and time slot of each exam, and whether any two clash.
      </p>

      <Notices routine={routine} status={status} />

      <div className="toolbar">
        <input
          className="search"
          type="search"
          aria-label="Search courses"
          placeholder="Search by course code or title..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="Filter by program" value={program} onChange={(e) => setProgram(e.target.value)}>
          <option value="All">All programs</option>
          {programs.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </div>

      <div className="course-layout">
        <section className="panel" aria-labelledby="available">
          <div className="panel-title" id="available">
            Available courses <span className="muted">({shown.length})</span>
          </div>
          <div className="course-list">
            {shown.map((c) => {
              const added = picked.includes(idOf(c));
              const clashes = added ? [] : clashesWith(c, selected);
              return (
                <div className="course-item" key={idOf(c)}>
                  <div>
                    <Name course={c} />
                    <small>
                      {c.programs.join("/")} · {creditOf(c)} · {when(c)}
                    </small>
                    {clashes.length > 0 && <small className="clash-note">Clashes with {list(clashes.map((s) => s.code))}</small>}
                  </div>
                  <button className="add" disabled={added} aria-label={added ? `${c.code} added` : `Add ${c.code}`} onClick={() => toggle(c)}>
                    {added ? "✓" : "+"}
                  </button>
                </div>
              );
            })}
            {shown.length === 0 && <p className="muted">No course matches. UIU may not be offering it this trimester.</p>}
          </div>
        </section>

        <section className="panel" aria-labelledby="chosen">
          <div className="panel-title" id="chosen">
            Selected courses{" "}
            <span className="muted">({selected.length})</span>
          </div>
          {unknown.length > 0 && (
            <p className="credit-note">
              UIU has not published the credit of {list(unknown.map((c) => c.code))}, so the total doesn’t include{" "}
              {unknown.length === 1 ? "it" : "them"}.
            </p>
          )}
          <div className="selected-list">
            {selected.map((c) => (
              <div className="selected-item" key={idOf(c)}>
                <div>
                  <Name course={c} />
                  <small>
                    {creditOf(c)} · {when(c)}
                  </small>
                  {c.prerequisites.length > 0 && <small>Prerequisite: {list(c.prerequisites)}</small>}
                  {c.check && <small className="clash-note">This entry was hard to read. Check it in UIU’s notice.</small>}
                </div>
                <button className="remove" aria-label={`Remove ${c.code}`} onClick={() => toggle(c)}>
                  ×
                </button>
              </div>
            ))}
            {selected.length === 0 && <p className="muted">Courses you add appear here.</p>}
          </div>
        </section>
      </div>

      <Result routine={routine} selected={selected} />

      <div className="nav">
        <a className="secondary back" href="/">
          ← Back
        </a>
      </div>
    </>
  );
}

function Name({ course }: { course: Course }) {
  return (
    <strong>
      {course.code}
      {course.title && ` · ${course.title}`}
      {course.aliases.length > 0 && <span className="old-code"> (old code {course.aliases.join(", ")})</span>}
    </strong>
  );
}

function Notices({ routine, status }: { routine: ExamRoutine; status: Status }) {
  const problem = status.problems?.exams;
  if (problem)
    return (
      <div className="notice" role="status">
        <strong>UIU has published a newer exam routine</strong>
        <p>
          It could not be read automatically, so this page still shows the earlier one for {routine.trimester}. Use{" "}
          <a href={problem.source.url} target="_blank" rel="noreferrer">
            {problem.source.title}
          </a>{" "}
          instead.
        </p>
      </div>
    );
  if (status.upcoming && status.upcoming !== routine.trimester)
    return (
      <div className="notice" role="status">
        <strong>The {status.upcoming} exam routine is not published yet</strong>
        <p>This is the {routine.trimester} routine. UIU’s website is checked every day, and the new one will replace it.</p>
      </div>
    );
  return null;
}

function Result({ routine, selected }: { routine: ExamRoutine; selected: Course[] }) {
  const [exam, setExam] = useState<Exam>("mid");
  const clashes = findClashes(selected);
  const slots = routine.slots[exam];
  const at = (day: number, slot: number) => selected.filter((c) => sits(c, exam) && c.day === day && c.slot === slot);
  const friday = routine.fridaySlots?.flatMap((t, i) => (t ? [`T${i + 1} is ${formatTime(t)}`] : [])) ?? [];

  return (
    <section className="exam-routine" aria-labelledby="routine">
      <div className="exam-top">
        <h3 id="routine">Your exam routine</h3>
        <div className="day-filter" role="group" aria-label="Exam">
          {(["mid", "final"] as const).map((e) => (
            <label className="filter-pill" key={e}>
              <input type="radio" name="exam" checked={exam === e} onChange={() => setExam(e)} /> {EXAM_NAMES[e]}
            </label>
          ))}
        </div>
      </div>

      <div aria-live="polite">
        {clashes.map(({ courses, exams }) => (
          <p className="clash" key={courses.map(idOf).join() + exams.join()}>
            <strong>Exam clash: {list(courses.map((c) => c.code))}</strong>
            {courses.length === 2 ? "Both" : "All"} are on Day {courses[0].day}, slot T{courses[0].slot}, in the{" "}
            {exams.length === 2 ? "mid-term and final" : EXAM_NAMES[exams[0]].toLowerCase()} exam{exams.length === 2 && "s"}. UIU
            says not to register with conflicting exams.
          </p>
        ))}
        {selected.length > 1 && clashes.length === 0 && <p className="no-clash">No exam clashes between your courses.</p>}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">{EXAM_NAMES[exam]}</th>
              {slots.map((t, i) => (
                <th scope="col" key={i}>
                  T{i + 1} · {formatTime(t)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: routine.days }, (_, d) => d + 1).map((day) => (
              <tr key={day}>
                <th scope="row">Day {day}</th>
                {slots.map((_, i) => {
                  const here = at(day, i + 1);
                  return (
                    <td key={i} className={here.length > 1 ? "has-clash" : undefined}>
                      {here.map((c) => (
                        <div className="exam" key={idOf(c)}>
                          <b>{c.code}</b>
                          {c.title}
                        </div>
                      ))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="exam-notes">
        <li>Day 1, Day 2 and so on are the order of the exam days. UIU announces the actual dates later.</li>
        {friday.length > 0 && <li>If an exam day falls on a Friday, {list(friday)}. Other slots keep their time.</li>}
        <li>
          From UIU’s notice{" "}
          <a href={routine.source.url} target="_blank" rel="noreferrer">
            {routine.source.title}
          </a>
          . Confirm with it before you register, and check with the other department for courses outside CSE and Data Science.
        </li>
      </ul>
    </section>
  );
}
