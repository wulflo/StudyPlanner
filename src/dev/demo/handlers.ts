/**
 * Despachador del backend demo (`?demo=1`): responde los comandos IPC que las
 * vistas usan contra el estado en memoria del fixture. Solo desarrollo.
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
  RotationConfig,
  SavedFilter,
  SelfAssessment,
  StrengthOverride,
  StudyCycle,
  StudyPlanSubject,
  StudySession,
  Subject,
  SubjectGrade,
  Tag,
  Task,
  TaskInput,
  Term,
  Topic,
  VaultStatus,
} from "../../lib/ipc";
import { nextClass, weekSchedule } from "./schedule";
import {
  addDays,
  findById,
  newId,
  nowIso,
  parseYmd,
  removeById,
  state,
  ymd,
} from "./state";
import { studyPriorities, studyStats, topicStudies } from "./study";

type Args = Record<string, unknown>;

const text = (value: unknown): string => (value == null ? "" : String(value));
const int = (value: unknown): number => Number(value ?? 0);
const flag = (value: unknown): boolean => Boolean(value);
const record = (value: unknown): Args => (value ?? {}) as Args;

const PRIORITY_NAMES = ["low", "medium", "high", "urgent"] as const;

let updaterAutoCheck = false;
let notificationsEnabled = true;
let notificationsSound = false;

function vaultStatus(): VaultStatus {
  const today = new Date();
  return {
    configured: true,
    ready: true,
    name: "demo-vault",
    device: "demo",
    schemaVersion: 4,
    integrity: "ok",
    foreignKeyViolations: 0,
    vaultId: state.vaultId,
    hasData: true,
    backup: {
      fileName: "study-planner.db",
      sha256: "a".repeat(64),
      sizeBytes: 483_328,
      schemaVersion: 4,
      integrity: "ok",
      foreignKeyViolations: 0,
      modifiedAtMillis: Date.now() - 3_600_000,
    },
    snapshots: [0, 1, 2].map((offset) => ({
      date: ymd(addDays(today, -offset)),
      fileName: "study-planner.db",
      sha256: String(offset + 1).repeat(64),
      sizeBytes: 483_000 - offset * 512,
      schemaVersion: 4,
      integrity: "ok",
      foreignKeyViolations: 0,
      createdAt: addDays(today, -offset).toISOString(),
    })),
    message: null,
  };
}

function updaterStatus() {
  return {
    publicKeyConfigured: true,
    currentVersion: "0.2.6",
    updateHost: "github.com",
    autoCheck: updaterAutoCheck,
    runtime: "development" as const,
    runningAsAppImage: false,
    managedBySnap: false,
    canInstall: false,
    canRollback: false,
  };
}

function notificationStatus() {
  return {
    enabled: notificationsEnabled,
    sound: notificationsSound,
    classLeadMinutes: 10,
    taskLeadMinutes: 60,
    examLeadHours: 24,
    recent: [],
  };
}

function createTaskFromInput(input: TaskInput): Task {
  const task: Task = {
    id: newId(),
    subjectId: input.subjectId,
    parentTaskId: input.parentTaskId,
    taskType: input.taskType,
    title: input.title,
    description: input.description,
    startDate: input.startDate,
    dueDate: input.dueDate,
    dueTime: input.dueTime,
    priority: PRIORITY_NAMES[input.priority] ?? "low",
    important: input.important,
    estimateMinutes: input.estimateMinutes,
    status: input.status,
    completedAt: input.status === "done" ? nowIso() : null,
    recurrence: input.recurrence,
    tags: state.tags.filter((tag) => input.tagIds.includes(tag.id)),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  state.tasks.push(task);
  return task;
}

function applyTaskInput(task: Task, input: TaskInput): Task {
  task.subjectId = input.subjectId;
  task.parentTaskId = input.parentTaskId;
  task.taskType = input.taskType;
  task.title = input.title;
  task.description = input.description;
  task.startDate = input.startDate;
  task.dueDate = input.dueDate;
  task.dueTime = input.dueTime;
  task.priority = PRIORITY_NAMES[input.priority] ?? "low";
  task.important = input.important;
  task.estimateMinutes = input.estimateMinutes;
  task.status = input.status;
  task.completedAt =
    input.status === "done" ? (task.completedAt ?? nowIso()) : null;
  task.recurrence = input.recurrence;
  task.tags = state.tags.filter((tag) => input.tagIds.includes(tag.id));
  task.updatedAt = nowIso();
  return task;
}

function matchesTaskFilter(task: Task, filter: Args): boolean {
  const search = text(filter.text).toLowerCase();
  const status = text(filter.status);
  const priority = filter.priority == null ? null : int(filter.priority);
  const tagId = text(filter.tagId);
  const subjectId = text(filter.subjectId);
  const dueFrom = text(filter.dueFrom);
  const dueTo = text(filter.dueTo);
  const parentTaskId = text(filter.parentTaskId);

  if (search) {
    const haystack =
      `${task.title} ${task.description ?? ""} ${task.tags.map((tag) => tag.name).join(" ")}`.toLowerCase();
    if (!haystack.includes(search)) {
      return false;
    }
  }
  if (status === "open") {
    if (task.status === "done") {
      return false;
    }
  } else if (status && task.status !== status) {
    return false;
  }
  if (priority !== null && PRIORITY_NAMES.indexOf(task.priority) !== priority) {
    return false;
  }
  if (tagId && !task.tags.some((tag) => tag.id === tagId)) {
    return false;
  }
  if (subjectId && task.subjectId !== subjectId) {
    return false;
  }
  if (dueFrom && (task.dueDate ?? "") < dueFrom) {
    return false;
  }
  if (dueTo && (task.dueDate ?? "9999-12-31") > dueTo) {
    return false;
  }
  if (parentTaskId && task.parentTaskId !== parentTaskId) {
    return false;
  }
  if (filter.rootsOnly === true && task.parentTaskId !== null) {
    return false;
  }
  return true;
}

function deleteTaskTree(id: string): void {
  for (const child of state.tasks.filter((task) => task.parentTaskId === id)) {
    deleteTaskTree(child.id);
  }
  removeById(state.tasks, id);
}

function subjectGrade(subjectId: string): SubjectGrade {
  const scale =
    state.scales.find((item) => item.subjectId === subjectId) ?? null;
  const categories = state.categories.filter(
    (item) => item.subjectId === subjectId,
  );
  let weighted = 0;
  let totalWeight = 0;
  const categoryGrades = categories.map((category) => {
    const entries = state.entries.filter(
      (entry) => entry.categoryId === category.id,
    );
    const percents = entries
      .map((entry) => entry.scoreCp / entry.maxCp)
      .sort((left, right) => left - right);
    const dropped = Math.min(category.dropLowest, percents.length);
    const kept = percents.slice(dropped);
    const percent =
      kept.length === 0
        ? null
        : kept.reduce((sum, value) => sum + value, 0) / kept.length;
    const percentBp = percent === null ? null : Math.round(percent * 10000);
    if (percentBp !== null) {
      weighted += percentBp * category.weightBp;
      totalWeight += category.weightBp;
    }
    return {
      categoryId: category.id,
      categoryName: category.name,
      weightBp: category.weightBp,
      entries: entries.length,
      dropped,
      percentBp,
      averageCp:
        percent === null || scale === null
          ? null
          : Math.round(percent * scale.maxCp),
    };
  });
  const finalBp = totalWeight === 0 ? null : Math.round(weighted / totalWeight);
  const finalCp =
    finalBp === null || scale === null
      ? null
      : Math.round((finalBp / 10000) * scale.maxCp);
  return {
    subjectId,
    scaleId: scale?.id ?? null,
    finalBp,
    finalCp,
    passed: finalCp === null || scale === null ? null : finalCp >= scale.passCp,
    categories: categoryGrades,
  };
}

export async function handleDemoCommand(
  cmd: string,
  args: Args,
): Promise<unknown> {
  switch (cmd) {
    // --- Sistema ---------------------------------------------------------
    case "get_app_info":
      return {
        name: "Study Planner",
        version: "0.2.6-demo",
        schemaVersion: 4,
        exportFormatVersion: 1,
      };
    case "get_vault_status":
    case "choose_vault":
    case "create_backup":
    case "restore_main_backup":
      return vaultStatus();
    case "schema_self_check":
      return {
        schemaVersion: 4,
        integrity: "ok",
        foreignKeyViolations: 0,
        vaultId: state.vaultId,
      };
    case "export_vault":
      return {
        fileName: "study-planner-export.txt",
        sha256: "9".repeat(64),
        sizeBytes: 182_000,
        rows: 240,
        snapshotAt: nowIso(),
      };
    case "import_vault":
      return {
        status: vaultStatus(),
        fileName: "study-planner-export.txt",
        rows: 240,
        attachments: 0,
        vaultId: state.vaultId,
        snapshotAt: nowIso(),
      };
    case "get_app_locale":
      return null;
    case "set_app_locale":
    case "open_repository":
    case "send_test_notification":
    case "rollback_update":
      return undefined;
    case "get_updater_status":
      return updaterStatus();
    case "set_updater_auto_check":
      updaterAutoCheck = flag(args.enabled);
      return updaterStatus();
    case "check_updates":
      return null;
    case "install_update":
      throw new Error("Demo: la actualización no está disponible.");
    case "list_network_events":
      return [];
    case "get_background_status":
      return { enabled: true, trayAvailable: true };
    case "set_background_mode":
      return { enabled: flag(args.enabled), trayAvailable: true };
    case "get_notification_status":
      return notificationStatus();
    case "set_notifications_enabled":
      notificationsEnabled = flag(args.enabled);
      return notificationStatus();
    case "set_notifications_sound":
      notificationsSound = flag(args.enabled);
      return notificationStatus();
    case "run_notification_scan":
      return { delivered: 0, failed: 0 };

    // --- Tareas ----------------------------------------------------------
    case "list_tasks":
      return [...state.tasks].sort((left, right) =>
        (left.dueDate ?? "9999").localeCompare(right.dueDate ?? "9999"),
      );
    case "create_task": {
      const task: Task = {
        id: newId(),
        subjectId: null,
        parentTaskId: null,
        taskType: "task",
        title: text(args.title),
        description: null,
        startDate: null,
        dueDate: null,
        dueTime: null,
        priority: "medium",
        important: false,
        estimateMinutes: null,
        status: "pending",
        completedAt: null,
        recurrence: null,
        tags: [],
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.tasks.push(task);
      return task;
    }
    case "set_task_done": {
      const task = findById(state.tasks, text(args.id));
      if (!task) {
        throw new Error("Demo: tarea inexistente.");
      }
      task.status = flag(args.done) ? "done" : "pending";
      task.completedAt = flag(args.done) ? nowIso() : null;
      task.updatedAt = nowIso();
      return task;
    }
    case "delete_task":
      deleteTaskTree(text(args.id));
      return undefined;
    case "create_task_full":
      return createTaskFromInput(record(args.input) as unknown as TaskInput);
    case "update_task": {
      const task = findById(state.tasks, text(args.id));
      if (!task) {
        throw new Error("Demo: tarea inexistente.");
      }
      return applyTaskInput(task, record(args.input) as unknown as TaskInput);
    }
    case "set_task_status": {
      const task = findById(state.tasks, text(args.id));
      if (!task) {
        throw new Error("Demo: tarea inexistente.");
      }
      task.status = text(args.status) as Task["status"];
      task.completedAt = task.status === "done" ? nowIso() : null;
      task.updatedAt = nowIso();
      return task;
    }
    case "search_tasks":
      return state.tasks.filter((task) =>
        matchesTaskFilter(task, record(args.filter)),
      );
    case "list_tags":
      return state.tags;
    case "create_tag": {
      const tag: Tag = {
        id: newId(),
        name: text(args.name),
        color: args.color == null ? null : text(args.color),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.tags.push(tag);
      return tag;
    }
    case "update_tag": {
      const tag = findById(state.tags, text(args.id));
      if (!tag) {
        throw new Error("Demo: etiqueta inexistente.");
      }
      tag.name = text(args.name);
      tag.color = args.color == null ? null : text(args.color);
      tag.updatedAt = nowIso();
      return tag;
    }
    case "delete_tag":
      removeById(state.tags, text(args.id));
      return undefined;
    case "set_task_tags": {
      const task = findById(state.tasks, text(args.taskId));
      if (!task) {
        throw new Error("Demo: tarea inexistente.");
      }
      const ids = (args.tagIds as string[] | undefined) ?? [];
      task.tags = state.tags.filter((tag) => ids.includes(tag.id));
      task.updatedAt = nowIso();
      return undefined;
    }
    case "list_saved_filters": {
      const screen = text(args.screen);
      return screen
        ? state.savedFilters.filter((filter) => filter.screen === screen)
        : state.savedFilters;
    }
    case "create_saved_filter": {
      const filter: SavedFilter = {
        id: newId(),
        screen: text(args.screen),
        name: text(args.name),
        queryJson: text(args.queryJson),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.savedFilters.push(filter);
      return filter;
    }
    case "update_saved_filter": {
      const filter = findById(state.savedFilters, text(args.id));
      if (!filter) {
        throw new Error("Demo: filtro inexistente.");
      }
      filter.name = text(args.name);
      filter.queryJson = text(args.queryJson);
      filter.updatedAt = nowIso();
      return filter;
    }
    case "delete_saved_filter":
      removeById(state.savedFilters, text(args.id));
      return undefined;
    case "list_undo_entries":
      return [];
    case "undo_entry":
      return null;
    case "purge_expired_undo":
      return 0;

    // --- Exámenes y temas ------------------------------------------------
    case "list_exams": {
      const termId = args.termId == null ? null : text(args.termId);
      const subjectId = args.subjectId == null ? null : text(args.subjectId);
      return state.exams.filter(
        (exam) =>
          (!termId || exam.termId === termId) &&
          (!subjectId || exam.subjectId === subjectId),
      );
    }
    case "create_exam": {
      const input = record(args.input);
      const exam: Exam = {
        id: newId(),
        subjectId: text(args.subjectId),
        termId: text(args.termId),
        title: text(input.title),
        date: text(input.date),
        startTime: input.startTime == null ? null : text(input.startTime),
        endTime: input.endTime == null ? null : text(input.endTime),
        room: input.room == null ? null : text(input.room),
        weightBp: input.weightBp == null ? null : int(input.weightBp),
        resultScoreCp:
          input.resultScoreCp == null ? null : int(input.resultScoreCp),
        resultMaxCp: input.resultMaxCp == null ? null : int(input.resultMaxCp),
        resultStatus: text(
          input.resultStatus || "pending",
        ) as Exam["resultStatus"],
        notes: input.notes == null ? null : text(input.notes),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.exams.push(exam);
      return exam;
    }
    case "update_exam": {
      const exam = findById(state.exams, text(args.id));
      if (!exam) {
        throw new Error("Demo: examen inexistente.");
      }
      const input = record(args.input);
      Object.assign(exam, {
        title: text(input.title),
        date: text(input.date),
        startTime: input.startTime == null ? null : text(input.startTime),
        endTime: input.endTime == null ? null : text(input.endTime),
        room: input.room == null ? null : text(input.room),
        weightBp: input.weightBp == null ? null : int(input.weightBp),
        resultScoreCp:
          input.resultScoreCp == null ? null : int(input.resultScoreCp),
        resultMaxCp: input.resultMaxCp == null ? null : int(input.resultMaxCp),
        resultStatus: text(
          input.resultStatus || "pending",
        ) as Exam["resultStatus"],
        notes: input.notes == null ? null : text(input.notes),
        updatedAt: nowIso(),
      });
      return exam;
    }
    case "delete_exam": {
      const id = text(args.id);
      for (const link of state.examTopics.filter(
        (item) => item.examId === id,
      )) {
        removeById(state.examTopics, link.id);
      }
      for (const entry of state.entries.filter((item) => item.examId === id)) {
        entry.examId = null;
      }
      removeById(state.exams, id);
      return undefined;
    }
    case "list_topics":
      return state.topics.filter(
        (topic) => topic.subjectId === text(args.subjectId),
      );
    case "create_topic": {
      const input = record(args.input);
      const topic: Topic = {
        id: newId(),
        subjectId: text(args.subjectId),
        parentTopicId:
          input.parentTopicId == null ? null : text(input.parentTopicId),
        name: text(input.name),
        description: input.description == null ? null : text(input.description),
        sortOrder: int(input.sortOrder),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.topics.push(topic);
      return topic;
    }
    case "update_topic": {
      const topic = findById(state.topics, text(args.id));
      if (!topic) {
        throw new Error("Demo: tema inexistente.");
      }
      const input = record(args.input);
      topic.parentTopicId =
        input.parentTopicId == null ? null : text(input.parentTopicId);
      topic.name = text(input.name);
      topic.description =
        input.description == null ? null : text(input.description);
      topic.sortOrder = int(input.sortOrder);
      topic.updatedAt = nowIso();
      return topic;
    }
    case "delete_topic":
      removeById(state.topics, text(args.id));
      return undefined;
    case "list_exam_topics":
      return state.examTopics.filter(
        (link) => link.examId === text(args.examId),
      );
    case "link_exam_topic": {
      const link: ExamTopic = {
        id: newId(),
        examId: text(args.examId),
        topicId: text(args.topicId),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.examTopics.push(link);
      return link;
    }
    case "unlink_exam_topic": {
      const link = state.examTopics.find(
        (item) =>
          item.examId === text(args.examId) &&
          item.topicId === text(args.topicId),
      );
      if (link) {
        removeById(state.examTopics, link.id);
      }
      return undefined;
    }

    // --- Notas (calificaciones) -----------------------------------------
    case "list_grade_scales": {
      const subjectId = args.subjectId == null ? null : text(args.subjectId);
      return subjectId
        ? state.scales.filter(
            (scale) =>
              scale.subjectId === subjectId || scale.subjectId === null,
          )
        : state.scales;
    }
    case "create_grade_scale": {
      const input = record(args.input);
      const scale: GradeScale = {
        id: newId(),
        subjectId: input.subjectId == null ? null : text(input.subjectId),
        name: text(input.name),
        minCp: int(input.minCp),
        maxCp: int(input.maxCp),
        passCp: int(input.passCp),
        precision: int(input.precision),
        isDefault: flag(input.isDefault),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.scales.push(scale);
      return scale;
    }
    case "update_grade_scale": {
      const scale = findById(state.scales, text(args.id));
      if (!scale) {
        throw new Error("Demo: escala inexistente.");
      }
      const input = record(args.input);
      Object.assign(scale, {
        subjectId: input.subjectId == null ? null : text(input.subjectId),
        name: text(input.name),
        minCp: int(input.minCp),
        maxCp: int(input.maxCp),
        passCp: int(input.passCp),
        precision: int(input.precision),
        isDefault: flag(input.isDefault),
        updatedAt: nowIso(),
      });
      return scale;
    }
    case "delete_grade_scale":
      removeById(state.scales, text(args.id));
      return undefined;
    case "list_grade_categories":
      return state.categories.filter(
        (category) => category.subjectId === text(args.subjectId),
      );
    case "create_grade_category": {
      const input = record(args.input);
      const category: GradeCategory = {
        id: newId(),
        subjectId: text(args.subjectId),
        scaleId: text(input.scaleId),
        name: text(input.name),
        weightBp: int(input.weightBp),
        dropLowest: int(input.dropLowest),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.categories.push(category);
      return category;
    }
    case "update_grade_category": {
      const category = findById(state.categories, text(args.id));
      if (!category) {
        throw new Error("Demo: categoría inexistente.");
      }
      const input = record(args.input);
      Object.assign(category, {
        scaleId: text(input.scaleId),
        name: text(input.name),
        weightBp: int(input.weightBp),
        dropLowest: int(input.dropLowest),
        updatedAt: nowIso(),
      });
      return category;
    }
    case "delete_grade_category": {
      const id = text(args.id);
      for (const entry of state.entries.filter(
        (item) => item.categoryId === id,
      )) {
        removeById(state.entries, entry.id);
      }
      removeById(state.categories, id);
      return undefined;
    }
    case "list_grade_entries":
      return state.entries.filter(
        (entry) => entry.subjectId === text(args.subjectId),
      );
    case "create_grade_entry": {
      const input = record(args.input);
      const entry: GradeEntry = {
        id: newId(),
        subjectId: text(args.subjectId),
        categoryId: text(input.categoryId),
        examId: input.examId == null ? null : text(input.examId),
        title: text(input.title),
        scoreCp: int(input.scoreCp),
        maxCp: int(input.maxCp),
        weightBp: input.weightBp == null ? null : int(input.weightBp),
        date: input.date == null ? null : text(input.date),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.entries.push(entry);
      return entry;
    }
    case "update_grade_entry": {
      const entry = findById(state.entries, text(args.id));
      if (!entry) {
        throw new Error("Demo: nota inexistente.");
      }
      const input = record(args.input);
      Object.assign(entry, {
        categoryId: text(input.categoryId),
        examId: input.examId == null ? null : text(input.examId),
        title: text(input.title),
        scoreCp: int(input.scoreCp),
        maxCp: int(input.maxCp),
        weightBp: input.weightBp == null ? null : int(input.weightBp),
        date: input.date == null ? null : text(input.date),
        updatedAt: nowIso(),
      });
      return entry;
    }
    case "delete_grade_entry":
      removeById(state.entries, text(args.id));
      return undefined;
    case "get_subject_grade":
      return subjectGrade(text(args.subjectId));

    // --- Estructura académica -------------------------------------------
    case "list_academic_years":
      return state.years;
    case "create_academic_year": {
      const year: AcademicYear = {
        id: newId(),
        name: text(args.name),
        startDate: text(args.startDate),
        endDate: text(args.endDate),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.years.push(year);
      return year;
    }
    case "update_academic_year": {
      const year = findById(state.years, text(args.id));
      if (!year) {
        throw new Error("Demo: año inexistente.");
      }
      year.name = text(args.name);
      year.startDate = text(args.startDate);
      year.endDate = text(args.endDate);
      year.updatedAt = nowIso();
      return year;
    }
    case "delete_academic_year":
      removeById(state.years, text(args.id));
      return undefined;
    case "list_terms": {
      const yearId = args.yearId == null ? null : text(args.yearId);
      return yearId
        ? state.terms.filter((term) => term.yearId === yearId)
        : state.terms;
    }
    case "create_term": {
      const input = record(args.input);
      const term: Term = {
        id: newId(),
        yearId: text(args.yearId),
        name: text(input.name),
        kind: text(input.kind || "semester") as Term["kind"],
        startDate: text(input.startDate),
        endDate: text(input.endDate),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.terms.push(term);
      return term;
    }
    case "update_term": {
      const term = findById(state.terms, text(args.id));
      if (!term) {
        throw new Error("Demo: término inexistente.");
      }
      const input = record(args.input);
      term.name = text(input.name);
      term.kind = text(input.kind || "semester") as Term["kind"];
      term.startDate = text(input.startDate);
      term.endDate = text(input.endDate);
      term.updatedAt = nowIso();
      return term;
    }
    case "delete_term":
      removeById(state.terms, text(args.id));
      return undefined;
    case "list_subjects":
      return state.subjects.filter(
        (subject) => subject.termId === text(args.termId),
      );
    case "create_subject": {
      const input = record(args.input);
      const subject: Subject = {
        id: newId(),
        termId: text(args.termId),
        name: text(input.name),
        code: input.code == null ? null : text(input.code),
        color: text(input.color || "#6750A4"),
        teacher: input.teacher == null ? null : text(input.teacher),
        room: input.room == null ? null : text(input.room),
        credits: input.credits == null ? null : int(input.credits),
        goalScoreCp: null,
        attendanceMinBp:
          input.attendanceMinBp == null ? null : int(input.attendanceMinBp),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.subjects.push(subject);
      return subject;
    }
    case "update_subject": {
      const subject = findById(state.subjects, text(args.id));
      if (!subject) {
        throw new Error("Demo: materia inexistente.");
      }
      const input = record(args.input);
      subject.name = text(input.name);
      subject.code = input.code == null ? null : text(input.code);
      subject.color = text(input.color || "#6750A4");
      subject.teacher = input.teacher == null ? null : text(input.teacher);
      subject.room = input.room == null ? null : text(input.room);
      subject.credits = input.credits == null ? null : int(input.credits);
      subject.attendanceMinBp =
        input.attendanceMinBp == null ? null : int(input.attendanceMinBp);
      subject.updatedAt = nowIso();
      return subject;
    }
    case "delete_subject":
      removeById(state.subjects, text(args.id));
      return undefined;
    case "list_study_cycles":
      return state.cycles;
    case "create_study_cycle": {
      const input = record(args.input);
      const cycle: StudyCycle = {
        id: newId(),
        name: text(input.name),
        position: int(input.position),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.cycles.push(cycle);
      return cycle;
    }
    case "update_study_cycle": {
      const cycle = findById(state.cycles, text(args.id));
      if (!cycle) {
        throw new Error("Demo: ciclo inexistente.");
      }
      const input = record(args.input);
      cycle.name = text(input.name);
      cycle.position = int(input.position);
      cycle.updatedAt = nowIso();
      return cycle;
    }
    case "delete_study_cycle":
      removeById(state.cycles, text(args.id));
      return undefined;
    case "list_study_plan_subjects": {
      const cycleId = args.cycleId == null ? null : text(args.cycleId);
      return cycleId
        ? state.planSubjects.filter((item) => item.cycleId === cycleId)
        : state.planSubjects;
    }
    case "create_study_plan_subject": {
      const input = record(args.input);
      const item: StudyPlanSubject = {
        id: newId(),
        cycleId: text(args.cycleId),
        name: text(input.name),
        code: input.code == null ? null : text(input.code),
        approved: flag(input.approved),
        position: int(input.position),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.planSubjects.push(item);
      return item;
    }
    case "update_study_plan_subject": {
      const item = findById(state.planSubjects, text(args.id));
      if (!item) {
        throw new Error("Demo: materia del plan inexistente.");
      }
      const input = record(args.input);
      item.name = text(input.name);
      item.code = input.code == null ? null : text(input.code);
      item.approved = flag(input.approved);
      item.position = int(input.position);
      item.updatedAt = nowIso();
      return item;
    }
    case "set_study_plan_subject_approved": {
      const item = findById(state.planSubjects, text(args.id));
      if (!item) {
        throw new Error("Demo: materia del plan inexistente.");
      }
      item.approved = flag(args.approved);
      item.updatedAt = nowIso();
      return item;
    }
    case "delete_study_plan_subject":
      removeById(state.planSubjects, text(args.id));
      return undefined;

    // --- Horario y asistencia -------------------------------------------
    case "list_class_slots": {
      const termId = text(args.termId);
      const subjectIds = new Set(
        state.subjects
          .filter((subject) => subject.termId === termId)
          .map((subject) => subject.id),
      );
      return state.slots.filter((slot) => subjectIds.has(slot.subjectId));
    }
    case "create_class_slot": {
      const input = record(args.input);
      const slot: ClassSlot = {
        id: newId(),
        subjectId: text(args.subjectId),
        weekday: int(input.weekday),
        startTime: text(input.startTime),
        endTime: text(input.endTime),
        recurrence: text(
          input.recurrence || "weekly",
        ) as ClassSlot["recurrence"],
        rotationKey: input.rotationKey == null ? null : text(input.rotationKey),
        validFrom: input.validFrom == null ? null : text(input.validFrom),
        validTo: input.validTo == null ? null : text(input.validTo),
        roomOverride:
          input.roomOverride == null ? null : text(input.roomOverride),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.slots.push(slot);
      return slot;
    }
    case "update_class_slot": {
      const slot = findById(state.slots, text(args.id));
      if (!slot) {
        throw new Error("Demo: franja inexistente.");
      }
      const input = record(args.input);
      slot.weekday = int(input.weekday);
      slot.startTime = text(input.startTime);
      slot.endTime = text(input.endTime);
      slot.recurrence = text(
        input.recurrence || "weekly",
      ) as ClassSlot["recurrence"];
      slot.rotationKey =
        input.rotationKey == null ? null : text(input.rotationKey);
      slot.validFrom = input.validFrom == null ? null : text(input.validFrom);
      slot.validTo = input.validTo == null ? null : text(input.validTo);
      slot.roomOverride =
        input.roomOverride == null ? null : text(input.roomOverride);
      slot.updatedAt = nowIso();
      return slot;
    }
    case "delete_class_slot":
      removeById(state.slots, text(args.id));
      return undefined;
    case "get_rotation":
      return (
        state.rotations.find((item) => item.termId === text(args.termId)) ??
        null
      );
    case "save_rotation": {
      const termId = text(args.termId);
      const input = record(args.input);
      let rotation = state.rotations.find((item) => item.termId === termId);
      if (!rotation) {
        rotation = {
          id: newId(),
          termId,
          mode: "weekly_ab",
          anchorDate: "",
          cycleLength: 2,
          labels: [],
          dayCycle: [],
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        state.rotations.push(rotation);
      }
      rotation.mode = text(input.mode || "weekly_ab") as RotationConfig["mode"];
      rotation.anchorDate = text(input.anchorDate);
      rotation.cycleLength = int(input.cycleLength);
      rotation.labels = (input.labels as string[] | undefined) ?? [];
      rotation.dayCycle = (input.dayCycle as string[] | undefined) ?? [];
      rotation.updatedAt = nowIso();
      return rotation;
    }
    case "delete_rotation": {
      const rotation = state.rotations.find(
        (item) => item.termId === text(args.termId),
      );
      if (rotation) {
        removeById(state.rotations, rotation.id);
      }
      return undefined;
    }
    case "list_holidays":
      return state.holidays.filter(
        (holiday) => holiday.termId === text(args.termId),
      );
    case "create_holiday": {
      const holiday: Holiday = {
        id: newId(),
        termId: args.termId == null ? null : text(args.termId),
        date: text(args.date),
        name: text(args.name),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.holidays.push(holiday);
      return holiday;
    }
    case "delete_holiday":
      removeById(state.holidays, text(args.id));
      return undefined;
    case "list_class_exceptions": {
      const termId = text(args.termId);
      const slotIds = new Set(
        state.slots
          .filter((slot) => {
            const subject = state.subjects.find(
              (item) => item.id === slot.subjectId,
            );
            return subject?.termId === termId;
          })
          .map((slot) => slot.id),
      );
      return state.exceptions.filter((item) => slotIds.has(item.classSlotId));
    }
    case "create_class_exception": {
      const exception: ClassException = {
        id: newId(),
        classSlotId: text(args.slotId),
        date: text(args.date),
        kind: text(args.kind) as ClassException["kind"],
        newStartTime:
          args.newStartTime == null ? null : text(args.newStartTime),
        newEndTime: args.newEndTime == null ? null : text(args.newEndTime),
        newRoom: args.newRoom == null ? null : text(args.newRoom),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.exceptions.push(exception);
      return exception;
    }
    case "delete_class_exception":
      removeById(state.exceptions, text(args.id));
      return undefined;
    case "list_attendance": {
      const termId = text(args.termId);
      const slotIds = new Set(
        state.slots
          .filter((slot) => {
            const subject = state.subjects.find(
              (item) => item.id === slot.subjectId,
            );
            return subject?.termId === termId;
          })
          .map((slot) => slot.id),
      );
      return state.attendance.filter((record) =>
        slotIds.has(record.classSlotId),
      );
    }
    case "set_attendance": {
      const slotId = text(args.slotId);
      const date = text(args.date);
      let record = state.attendance.find(
        (item) => item.classSlotId === slotId && item.date === date,
      );
      if (!record) {
        record = {
          id: newId(),
          classSlotId: slotId,
          date,
          status: "present",
          note: null,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        state.attendance.push(record);
      }
      record.status = text(args.status) as AttendanceRecord["status"];
      record.note = args.note == null ? null : text(args.note);
      record.updatedAt = nowIso();
      return record;
    }
    case "clear_attendance": {
      const record = state.attendance.find(
        (item) =>
          item.classSlotId === text(args.slotId) &&
          item.date === text(args.date),
      );
      if (record) {
        removeById(state.attendance, record.id);
      }
      return undefined;
    }
    case "get_week_schedule":
      return weekSchedule(text(args.termId), text(args.weekStart));
    case "get_next_class":
      return nextClass(
        text(args.termId),
        text(args.fromDate),
        text(args.fromTime),
      );

    // --- Estudio, repaso y estadísticas ----------------------------------
    case "list_self_assessments":
      return state.assessments
        .filter((item) => item.topicId === text(args.topicId))
        .sort((left, right) => right.assessedAt.localeCompare(left.assessedAt));
    case "create_self_assessment": {
      const assessment: SelfAssessment = {
        id: newId(),
        topicId: text(args.topicId),
        score: int(args.score),
        note: args.note == null ? null : text(args.note),
        source: text(args.source || "manual") as SelfAssessment["source"],
        assessedAt: nowIso(),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.assessments.push(assessment);
      return assessment;
    }
    case "delete_self_assessment":
      removeById(state.assessments, text(args.id));
      return undefined;
    case "list_strength_overrides":
      return state.overrides;
    case "set_strength_override": {
      const topicId = text(args.topicId);
      let override = state.overrides.find((item) => item.topicId === topicId);
      if (!override) {
        override = {
          id: newId(),
          topicId,
          classification: "neutral",
          reason: null,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        state.overrides.push(override);
      }
      override.classification = text(
        args.classification,
      ) as StrengthOverride["classification"];
      override.reason = args.reason == null ? null : text(args.reason);
      override.updatedAt = nowIso();
      return override;
    }
    case "clear_strength_override": {
      const override = state.overrides.find(
        (item) => item.topicId === text(args.topicId),
      );
      if (override) {
        removeById(state.overrides, override.id);
      }
      return undefined;
    }
    case "list_review_items": {
      const subjectId = args.subjectId == null ? null : text(args.subjectId);
      return state.reviews.filter((review) => {
        if (!subjectId) {
          return true;
        }
        const topic = state.topics.find((item) => item.id === review.topicId);
        return topic?.subjectId === subjectId;
      });
    }
    case "review_topic": {
      const topicId = text(args.topicId);
      const quality = int(args.quality);
      const today = text(args.today) || ymd(new Date());
      let review = state.reviews.find((item) => item.topicId === topicId);
      if (!review) {
        review = {
          id: newId(),
          topicId,
          algorithm: "sm2",
          algorithmVersion: "1",
          easeFactorCp: 250,
          intervalDays: 0,
          repetitions: 0,
          lapses: 0,
          dueDate: null,
          lastReviewedAt: null,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        state.reviews.push(review);
      }
      if (quality < 3) {
        review.repetitions = 0;
        review.intervalDays = 1;
        review.lapses += 1;
      } else {
        review.repetitions += 1;
        review.intervalDays =
          review.repetitions === 1
            ? 1
            : review.repetitions === 2
              ? 6
              : Math.max(
                  1,
                  Math.round(review.intervalDays * (review.easeFactorCp / 100)),
                );
      }
      review.easeFactorCp = Math.max(
        130,
        review.easeFactorCp + (quality - 3) * 10,
      );
      review.dueDate = ymd(addDays(parseYmd(today), review.intervalDays));
      review.lastReviewedAt = nowIso();
      review.updatedAt = nowIso();
      state.assessments.push({
        id: newId(),
        topicId,
        score: quality >= 4 ? 5 : quality >= 3 ? 4 : 2,
        note: null,
        source: "review",
        assessedAt: nowIso(),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      });
      return review;
    }
    case "set_review_due": {
      const topicId = text(args.topicId);
      let review = state.reviews.find((item) => item.topicId === topicId);
      if (!review) {
        review = {
          id: newId(),
          topicId,
          algorithm: "sm2",
          algorithmVersion: "1",
          easeFactorCp: 250,
          intervalDays: 0,
          repetitions: 0,
          lapses: 0,
          dueDate: null,
          lastReviewedAt: null,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        state.reviews.push(review);
      }
      review.dueDate = text(args.dueDate);
      review.updatedAt = nowIso();
      return review;
    }
    case "delete_review_item": {
      const review = state.reviews.find(
        (item) => item.topicId === text(args.topicId),
      );
      if (review) {
        removeById(state.reviews, review.id);
      }
      return undefined;
    }
    case "list_study_sessions": {
      const from = args.from == null ? null : text(args.from);
      const to = args.to == null ? null : text(args.to);
      const subjectId = args.subjectId == null ? null : text(args.subjectId);
      return state.sessions
        .filter((session) => {
          const day = session.startedAt.slice(0, 10);
          return (
            (!from || day >= from) &&
            (!to || day <= to) &&
            (!subjectId || session.subjectId === subjectId)
          );
        })
        .sort((left, right) => right.startedAt.localeCompare(left.startedAt));
    }
    case "start_study_session": {
      const session: StudySession = {
        id: newId(),
        subjectId: args.subjectId == null ? null : text(args.subjectId),
        topicId: args.topicId == null ? null : text(args.topicId),
        startedAt: nowIso(),
        endedAt: null,
        plannedMinutes:
          args.plannedMinutes == null ? null : int(args.plannedMinutes),
        actualMinutes: null,
        mode: text(args.mode || "pomodoro") as StudySession["mode"],
        interruptions: 0,
        notes: null,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      state.sessions.push(session);
      return session;
    }
    case "finish_study_session": {
      const session = findById(state.sessions, text(args.id));
      if (!session) {
        throw new Error("Demo: sesión inexistente.");
      }
      session.endedAt = nowIso();
      session.actualMinutes =
        args.actualMinutes == null ? null : int(args.actualMinutes);
      session.interruptions = int(args.interruptions);
      session.notes = args.notes == null ? null : text(args.notes);
      session.updatedAt = nowIso();
      return session;
    }
    case "delete_study_session":
      removeById(state.sessions, text(args.id));
      return undefined;
    case "list_topic_studies":
      return topicStudies(
        args.subjectId == null ? null : text(args.subjectId),
        text(args.today),
      );
    case "list_study_priorities":
      return studyPriorities(text(args.today));
    case "get_study_stats":
      return studyStats(
        args.from == null ? null : text(args.from),
        text(args.today),
      );
  }

  if (cmd.startsWith("plugin:")) {
    if (cmd === "plugin:window|is_maximized") {
      return false;
    }
    if (cmd === "plugin:event|listen") {
      return 1;
    }
    return null;
  }

  throw new Error(`Demo: comando no implementado: ${cmd}`);
}
