/**
 * Estado en memoria del backend demo: carga el fixture exportado de la bóveda
 * de prueba (`.agents/skills/datos-de-prueba`) y lo mapea a los tipos IPC.
 * Solo se usa en desarrollo con `?demo=1`.
 */
import type {
  AcademicYear,
  AttendanceRecord,
  ClassException,
  ClassSlot,
  Exam,
  ExamTopic,
  GradeCategory,
  GradeEntry,
  GradeScale,
  Holiday,
  ReviewItem,
  RotationConfig,
  SavedFilter,
  SelfAssessment,
  StrengthOverride,
  StudyCycle,
  StudyPlanSubject,
  StudySession,
  Subject,
  Tag,
  Task,
  TaskPriority,
  TaskRecurrence,
  TaskType,
  Term,
  Topic,
} from "../../lib/ipc";
import raw from "../demo-vault.json";

type Row = Record<string, unknown>;

const tables = raw as unknown as Record<string, Row[]>;

export const rawTable = (name: string): Row[] => tables[name] ?? [];

const str = (row: Row, key: string): string => String(row[key] ?? "");
const num = (row: Row, key: string): number => Number(row[key] ?? 0);
const maybeStr = (row: Row, key: string): string | null =>
  row[key] == null ? null : String(row[key]);
const maybeNum = (row: Row, key: string): number | null =>
  row[key] == null ? null : Number(row[key]);

function camelRow(row: Row): Row {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()),
      value,
    ]),
  );
}

const PRIORITIES: TaskPriority[] = ["low", "medium", "high", "urgent"];

const tags: Tag[] = rawTable("tag").map((row) => ({
  ...(camelRow(row) as unknown as Tag),
}));

const tagIdsByTask = new Map<string, string[]>();
for (const link of rawTable("task_tag")) {
  const taskId = str(link, "task_id");
  const list = tagIdsByTask.get(taskId) ?? [];
  list.push(str(link, "tag_id"));
  tagIdsByTask.set(taskId, list);
}

function toTask(row: Row): Task {
  const tagIds = tagIdsByTask.get(str(row, "id")) ?? [];
  return {
    id: str(row, "id"),
    subjectId: maybeStr(row, "subject_id"),
    parentTaskId: maybeStr(row, "parent_task_id"),
    taskType: str(row, "type") as TaskType,
    title: str(row, "title"),
    description: maybeStr(row, "description"),
    startDate: maybeStr(row, "start_date"),
    dueDate: maybeStr(row, "due_date"),
    dueTime: maybeStr(row, "due_time"),
    priority: PRIORITIES[num(row, "priority")] ?? "low",
    important: num(row, "important") === 1,
    estimateMinutes: maybeNum(row, "estimate_minutes"),
    status: str(row, "status") as Task["status"],
    completedAt: maybeStr(row, "completed_at"),
    recurrence: row.recurrence_json
      ? (JSON.parse(String(row.recurrence_json)) as TaskRecurrence)
      : null,
    tags: tags.filter((tag) => tagIds.includes(tag.id)),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
  };
}

function toRotation(row: Row): RotationConfig {
  return {
    ...(camelRow(row) as unknown as RotationConfig),
    labels: JSON.parse(str(row, "labels_json")) as string[],
    dayCycle: JSON.parse(str(row, "day_cycle_json")) as string[],
  };
}

function toPlanSubject(row: Row): StudyPlanSubject {
  return {
    ...(camelRow(row) as unknown as StudyPlanSubject),
    approved: num(row, "approved") === 1,
  };
}

function toScale(row: Row): GradeScale {
  return {
    ...(camelRow(row) as unknown as GradeScale),
    isDefault: num(row, "is_default") === 1,
  };
}

export const state = {
  years: rawTable("academic_year").map(
    (row) => camelRow(row) as unknown as AcademicYear,
  ),
  terms: rawTable("term").map((row) => camelRow(row) as unknown as Term),
  subjects: rawTable("subject").map(
    (row) => camelRow(row) as unknown as Subject,
  ),
  rotations: rawTable("rotation_config").map(toRotation),
  holidays: rawTable("holiday").map(
    (row) => camelRow(row) as unknown as Holiday,
  ),
  slots: rawTable("class_slot").map(
    (row) => camelRow(row) as unknown as ClassSlot,
  ),
  exceptions: rawTable("class_exception").map(
    (row) => camelRow(row) as unknown as ClassException,
  ),
  attendance: rawTable("attendance_record").map(
    (row) => camelRow(row) as unknown as AttendanceRecord,
  ),
  exams: rawTable("exam").map((row) => camelRow(row) as unknown as Exam),
  topics: rawTable("topic").map((row) => camelRow(row) as unknown as Topic),
  examTopics: rawTable("exam_topic").map(
    (row) => camelRow(row) as unknown as ExamTopic,
  ),
  scales: rawTable("grade_scale").map(toScale),
  categories: rawTable("grade_category").map(
    (row) => camelRow(row) as unknown as GradeCategory,
  ),
  entries: rawTable("grade_entry").map(
    (row) => camelRow(row) as unknown as GradeEntry,
  ),
  tasks: rawTable("task").map(toTask),
  tags,
  savedFilters: rawTable("saved_filter").map(
    (row) => camelRow(row) as unknown as SavedFilter,
  ),
  assessments: rawTable("self_assessment").map(
    (row) => camelRow(row) as unknown as SelfAssessment,
  ),
  overrides: rawTable("strength_override").map(
    (row) => camelRow(row) as unknown as StrengthOverride,
  ),
  reviews: rawTable("review_item").map(
    (row) => camelRow(row) as unknown as ReviewItem,
  ),
  sessions: rawTable("study_session").map(
    (row) => camelRow(row) as unknown as StudySession,
  ),
  cycles: rawTable("study_cycle").map(
    (row) => camelRow(row) as unknown as StudyCycle,
  ),
  planSubjects: rawTable("study_plan_subject").map(toPlanSubject),
  vaultId: String(
    (tables as unknown as { meta?: { vaultId?: string } }).meta?.vaultId ??
      "demo-vault",
  ),
};

export type DemoState = typeof state;

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function findById<T extends { id: string }>(
  list: T[],
  id: string,
): T | undefined {
  return list.find((item) => item.id === id);
}

export function removeById<T extends { id: string }>(
  list: T[],
  id: string,
): void {
  const index = list.findIndex((item) => item.id === id);
  if (index >= 0) {
    list.splice(index, 1);
  }
}

export function ymd(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseYmd(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}
