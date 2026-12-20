/** The exam routine as written by scripts/update_data.py. */
export interface Course {
  code: string;
  /** Old codes for the same course, such as CSI 341 for CSE 3811. */
  aliases: string[];
  title: string;
  credit: number | null;
  prerequisites: string[];
  programs: string[];
  /** Position in the exam routine, or null for a course without a written exam. */
  day: number | null;
  slot: number | null;
  finalOnly: boolean;
  /** The scan was hard to read, or UIU's notices disagree. */
  check: boolean;
}

export interface Time {
  start: number;
  end: number;
}

export interface Source {
  title: string;
  url: string;
  published: string;
}

export type Exam = "mid" | "final";

export interface ExamRoutine {
  trimester: string;
  days: number;
  slots: Record<Exam, Time[]>;
  fridaySlots: (Time | null)[] | null;
  source: Source;
  courses: Course[];
}

export interface Status {
  upcoming?: string;
  problems?: { exams?: { trimester: string; source: Source } };
}

export const idOf = (c: Course) => `${c.code}|${c.programs.join("/")}|${c.day}|${c.slot}`;

export function formatTime({ start, end }: Time): string {
  const clock = (t: number) => `${Math.floor(t / 60) % 12 || 12}:${String(t % 60).padStart(2, "0")}`;
  const half = (t: number) => (t < 720 ? "AM" : "PM");
  return half(start) === half(end)
    ? `${clock(start)}–${clock(end)} ${half(end)}`
    : `${clock(start)} ${half(start)}–${clock(end)} ${half(end)}`;
}

export const sits = (c: Course, exam: Exam) => c.day !== null && (exam === "final" || !c.finalOnly);

/** Courses whose exams are at the same time, and in which exams. */
export function findClashes(courses: Course[]): { courses: Course[]; exams: Exam[] }[] {
  const boxes = new Map<string, Course[]>();
  for (const c of courses) {
    if (c.day === null) continue;
    const key = `${c.day}/${c.slot}`;
    boxes.set(key, [...(boxes.get(key) ?? []), c]);
  }
  return [...boxes.values()].flatMap((box) => {
    if (box.length < 2) return [];
    const inMid = box.filter((c) => sits(c, "mid"));
    if (inMid.length === box.length) return [{ courses: box, exams: ["mid", "final"] as Exam[] }];
    const mid = inMid.length > 1 ? [{ courses: inMid, exams: ["mid"] as Exam[] }] : [];
    return [...mid, { courses: box, exams: ["final"] as Exam[] }];
  });
}

/** Selected courses that would share an exam slot with this one. */
export const clashesWith = (course: Course, selected: Course[]) =>
  course.day === null ? [] : selected.filter((s) => s.day === course.day && s.slot === course.slot && idOf(s) !== idOf(course));

export function search(courses: Course[], query: string, program: string): Course[] {
  const plain = (s: string) => s.toLowerCase().replace(/[\s-]+/g, "");
  const q = plain(query);
  return courses.filter(
    (c) => (program === "All" || c.programs.includes(program)) && [c.code, ...c.aliases, c.title].some((s) => plain(s).includes(q)),
  );
}
