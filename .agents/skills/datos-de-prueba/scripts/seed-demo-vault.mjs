#!/usr/bin/env node
/**
 * Siembra una bóveda demo coherente para Study Planner. Solo para testeo.
 *
 * Uso:
 *   node .agents/skills/datos-de-prueba/scripts/seed-demo-vault.mjs [destino] [--reset]
 *
 * Destino por defecto: <tmp>/study-planner-demo-vault.
 * Nunca toca una carpeta sin el marcador `.study-planner-demo`.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const DAY_MS = 86_400_000;

const scriptDir = dirname(fileURLToPath(import.meta.url));

function findRepoRoot(start) {
  let dir = start;
  for (;;) {
    if (
      existsSync(join(dir, "package.json")) &&
      existsSync(join(dir, "crates"))
    ) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error("No se encontró la raíz del repositorio.");
    }
    dir = parent;
  }
}

function uuidv7() {
  const bytes = randomBytes(16);
  const timestamp = BigInt(Date.now());
  for (let index = 0; index < 6; index += 1) {
    bytes[index] = Number((timestamp >> BigInt(8 * (5 - index))) & 0xffn);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

const MIGRATIONS = [
  [1, "0001_initial", "0001_initial.sql"],
  [2, "0002_partial_unique_indexes", "0002_partial_unique_indexes.sql"],
  [3, "0003_default_locale_english", "0003_default_locale_english.sql"],
  [4, "0004_study_cycles", "0004_study_cycles.sql"],
];

function applyMigrations(db, migrationsDir) {
  for (const [version, name, file] of MIGRATIONS) {
    const sql = readFileSync(join(migrationsDir, file), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${version}`);
      db.prepare(
        "INSERT INTO schema_migration(version, name, checksum) VALUES (?, ?, ?)",
      ).run(version, name, checksum);
      db.prepare(
        "INSERT INTO app_meta(key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(String(version));
      db.prepare(
        "INSERT OR IGNORE INTO app_meta(key, value) VALUES ('vault_id', ?)",
      ).run(uuidv7());
      db.prepare(
        "INSERT OR IGNORE INTO app_meta(key, value) VALUES ('created_at', ?)",
      ).run(new Date().toISOString());
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

function makeInserter(db) {
  return (table, row) => {
    const entries = Object.entries(row).filter(
      ([, value]) => value !== undefined,
    );
    const columns = entries.map(([column]) => column).join(", ");
    const placeholders = entries.map(() => "?").join(", ");
    db.prepare(
      `INSERT INTO ${table} (${columns}) VALUES (${placeholders})`,
    ).run(...entries.map(([, value]) => value));
  };
}

function seedDemo(db) {
  const insert = makeInserter(db);

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const addDays = (date, days) => {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
  };
  const pad = (value) => String(value).padStart(2, "0");
  const ymd = (date) =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const at = (date, hhmm) => {
    const [hours, minutes] = hhmm.split(":").map(Number);
    const value = new Date(date);
    value.setHours(hours, minutes, 0, 0);
    return value;
  };
  const stamp = (date, hhmm = "12:00") => at(date, hhmm).toISOString();

  // El término contiene a hoy para que la próxima clase y el calendario vivan.
  const mondayOffset = (today.getDay() + 6) % 7;
  const thisMonday = addDays(today, -mondayOffset);
  const termStart = addDays(thisMonday, -56);
  const termEnd = addDays(thisMonday, 56);

  // --- Estructura académica ---------------------------------------------
  const yearId = uuidv7();
  insert("academic_year", {
    id: yearId,
    name: String(today.getFullYear()),
    start_date: ymd(addDays(termStart, -45)),
    end_date: ymd(addDays(termEnd, 45)),
  });

  const termId = uuidv7();
  insert("term", {
    id: termId,
    year_id: yearId,
    name: "Primer semestre",
    kind: "semester",
    start_date: ymd(termStart),
    end_date: ymd(termEnd),
  });

  const subjectDefs = [
    {
      name: "Cálculo II",
      code: "MATH-201",
      color: "#2f6fed",
      teacher: "Dra. Elena Ríos",
      room: "Aula 204",
      credits: 6,
      attendanceMin: 7500,
      goal: 8000,
    },
    {
      name: "Programación I",
      code: "CS-101",
      color: "#00796b",
      teacher: "Lic. Marco Pérez",
      room: "Lab 3",
      credits: 5,
      attendanceMin: 8000,
      goal: 8500,
    },
    {
      name: "Física I",
      code: "PHY-110",
      color: "#b26a00",
      teacher: "Dr. Ana Molina",
      room: "Aula 12",
      credits: 5,
      attendanceMin: 7000,
      goal: 7500,
    },
    {
      name: "Historia del Arte",
      code: "HUM-150",
      color: "#b0306b",
      teacher: "Prof. Luis Sosa",
      room: "Aula 8",
      credits: 3,
      attendanceMin: null,
      goal: 7000,
    },
  ];
  const subjects = new Map();
  for (const def of subjectDefs) {
    const row = {
      id: uuidv7(),
      term_id: termId,
      name: def.name,
      code: def.code,
      color: def.color,
      teacher: def.teacher,
      room: def.room,
      credits: def.credits,
      contact: null,
      online_url: null,
      goal_score_cp: def.goal,
      attendance_min_bp: def.attendanceMin,
    };
    insert("subject", row);
    subjects.set(def.name, row);
  }

  // --- Horario, rotación, feriados y asistencia --------------------------
  insert("rotation_config", {
    id: uuidv7(),
    term_id: termId,
    mode: "weekly_ab",
    anchor_date: ymd(termStart),
    cycle_length: 2,
    labels_json: JSON.stringify(["A", "B"]),
    day_cycle_json: "[]",
  });

  const rotationLabel = (date) => {
    const days = Math.round((date - termStart) / DAY_MS);
    return Math.floor(days / 7) % 2 === 0 ? "A" : "B";
  };

  const slotDefs = [
    {
      key: "calc-mon",
      subject: "Cálculo II",
      weekday: 1,
      start: "08:00",
      end: "10:00",
    },
    {
      key: "calc-wed",
      subject: "Cálculo II",
      weekday: 3,
      start: "08:00",
      end: "10:00",
    },
    {
      key: "prog-tue",
      subject: "Programación I",
      weekday: 2,
      start: "10:00",
      end: "12:00",
    },
    {
      key: "prog-thu",
      subject: "Programación I",
      weekday: 4,
      start: "10:00",
      end: "12:00",
      recurrence: "biweekly",
      rotationKey: "A",
    },
    {
      key: "phys-mon",
      subject: "Física I",
      weekday: 1,
      start: "14:00",
      end: "16:00",
      room: "Lab de Física",
    },
    {
      key: "hist-fri",
      subject: "Historia del Arte",
      weekday: 5,
      start: "16:00",
      end: "18:00",
    },
  ];
  const slots = new Map();
  for (const def of slotDefs) {
    const row = {
      id: uuidv7(),
      subject_id: subjects.get(def.subject).id,
      weekday: def.weekday,
      start_time: def.start,
      end_time: def.end,
      recurrence: def.recurrence ?? "weekly",
      rotation_key: def.rotationKey ?? null,
      valid_from: ymd(termStart),
      valid_to: ymd(termEnd),
      room_override: def.room ?? null,
    };
    insert("class_slot", row);
    slots.set(def.key, row);
  }

  const holidayDefs = [
    { date: addDays(today, -14), name: "Feriado puente" },
    { date: addDays(today, 21), name: "Feriado nacional" },
  ];
  const holidayDates = new Set();
  for (const def of holidayDefs) {
    insert("holiday", {
      id: uuidv7(),
      term_id: termId,
      date: ymd(def.date),
      name: def.name,
    });
    holidayDates.add(ymd(def.date));
  }

  const lastMonday = ymd(addDays(thisMonday, -7));
  const cancelled = new Set([`${slots.get("calc-mon").id}:${lastMonday}`]);
  insert("class_exception", {
    id: uuidv7(),
    class_slot_id: slots.get("calc-mon").id,
    date: lastMonday,
    kind: "cancelled",
    new_start_time: null,
    new_end_time: null,
    new_room: null,
  });
  insert("class_exception", {
    id: uuidv7(),
    class_slot_id: slots.get("phys-mon").id,
    date: lastMonday,
    kind: "moved",
    new_start_time: "15:00",
    new_end_time: "17:00",
    new_room: "Aula 14",
  });
  insert("class_exception", {
    id: uuidv7(),
    class_slot_id: slots.get("prog-tue").id,
    date: ymd(addDays(thisMonday, 9)),
    kind: "extra",
    new_start_time: "10:00",
    new_end_time: "12:00",
    new_room: "Lab 3",
  });

  // Asistencia determinista (LCG) de las últimas cuatro semanas.
  let rng = 2026;
  const rand = () => {
    rng = (rng * 1_664_525 + 1_013_904_223) >>> 0;
    return rng / 4_294_967_296;
  };
  const datesOnWeekday = (from, to, weekday) => {
    const dates = [];
    let cursor = new Date(from);
    const current = ((cursor.getDay() + 6) % 7) + 1;
    cursor = addDays(cursor, (weekday - current + 7) % 7);
    while (cursor <= to) {
      dates.push(new Date(cursor));
      cursor = addDays(cursor, 7);
    }
    return dates;
  };
  for (const [key, slot] of slots) {
    const def = slotDefs.find((item) => item.key === key);
    for (const date of datesOnWeekday(
      addDays(today, -28),
      addDays(today, -1),
      slot.weekday,
    )) {
      if (date < termStart) continue;
      const day = ymd(date);
      if (holidayDates.has(day)) continue;
      if (cancelled.has(`${slot.id}:${day}`)) continue;
      if (def.rotationKey && rotationLabel(date) !== def.rotationKey) continue;
      const roll = rand();
      const status =
        roll < 0.72
          ? "present"
          : roll < 0.84
            ? "late"
            : roll < 0.93
              ? "absent"
              : "justified";
      insert("attendance_record", {
        id: uuidv7(),
        class_slot_id: slot.id,
        date: day,
        status,
        note: status === "justified" ? "Certificado médico" : null,
      });
    }
  }

  // --- Exámenes y temas ------------------------------------------------
  const examDefs = [
    {
      key: "calc-parcial",
      subject: "Cálculo II",
      title: "Parcial 1",
      date: addDays(today, -30),
      start: "09:00",
      end: "11:00",
      room: "Aula 204",
      weight: 3000,
      score: 7800,
      max: 10000,
      status: "passed",
    },
    {
      key: "prog-tp",
      subject: "Programación I",
      title: "TP Integrador",
      date: addDays(today, -12),
      weight: 2500,
      score: 9000,
      max: 10000,
      status: "passed",
    },
    {
      key: "phys-parcial",
      subject: "Física I",
      title: "Parcial 1",
      date: addDays(today, -5),
      weight: 3000,
      score: 4500,
      max: 10000,
      status: "failed",
      notes: "Repasar dinámica para el recuperatorio.",
    },
    {
      key: "prog-parcial2",
      subject: "Programación I",
      title: "Parcial 2",
      date: addDays(today, 2),
      start: "10:00",
      weight: 3000,
    },
    {
      key: "hist-ensayo",
      subject: "Historia del Arte",
      title: "Ensayo",
      date: addDays(today, 5),
      weight: 2000,
    },
    {
      key: "calc-final",
      subject: "Cálculo II",
      title: "Final",
      date: addDays(today, 20),
      start: "09:00",
      weight: 4000,
    },
  ];
  const exams = new Map();
  for (const def of examDefs) {
    const row = {
      id: uuidv7(),
      subject_id: subjects.get(def.subject).id,
      term_id: termId,
      title: def.title,
      date: ymd(def.date),
      start_time: def.start ?? null,
      end_time: def.end ?? null,
      room: def.room ?? null,
      weight_bp: def.weight ?? null,
      result_score_cp: def.score ?? null,
      result_max_cp: def.max ?? null,
      result_status: def.status ?? "pending",
      notes: def.notes ?? null,
    };
    insert("exam", row);
    exams.set(def.key, row);
  }

  const topicDefs = [
    { subject: "Cálculo II", key: "limites", name: "Límites y continuidad" },
    { subject: "Cálculo II", key: "derivadas", name: "Derivadas" },
    {
      subject: "Cálculo II",
      key: "cadena",
      name: "Regla de la cadena",
      parent: "derivadas",
    },
    { subject: "Cálculo II", key: "integrales", name: "Integrales" },
    { subject: "Programación I", key: "tipos", name: "Tipos y funciones" },
    { subject: "Programación I", key: "poo", name: "POO" },
    {
      subject: "Programación I",
      key: "herencia",
      name: "Herencia",
      parent: "poo",
    },
    { subject: "Física I", key: "cinematica", name: "Cinemática" },
    { subject: "Física I", key: "dinamica", name: "Dinámica" },
    {
      subject: "Física I",
      key: "newton",
      name: "Leyes de Newton",
      parent: "dinamica",
    },
    { subject: "Historia del Arte", key: "renacimiento", name: "Renacimiento" },
    { subject: "Historia del Arte", key: "barroco", name: "Barroco" },
  ];
  const topics = new Map();
  for (const [index, def] of topicDefs.entries()) {
    const row = {
      id: uuidv7(),
      subject_id: subjects.get(def.subject).id,
      parent_topic_id: def.parent
        ? topics.get(`${def.subject}:${def.parent}`).id
        : null,
      name: def.name,
      description: null,
      sort_order: index,
    };
    insert("topic", row);
    topics.set(`${def.subject}:${def.key}`, row);
  }

  const examTopicLinks = [
    ["calc-parcial", "Cálculo II:limites"],
    ["calc-parcial", "Cálculo II:derivadas"],
    ["prog-tp", "Programación I:tipos"],
    ["prog-tp", "Programación I:poo"],
    ["prog-parcial2", "Programación I:poo"],
    ["prog-parcial2", "Programación I:herencia"],
    ["calc-final", "Cálculo II:integrales"],
  ];
  for (const [examKey, topicKey] of examTopicLinks) {
    insert("exam_topic", {
      id: uuidv7(),
      exam_id: exams.get(examKey).id,
      topic_id: topics.get(topicKey).id,
    });
  }

  // --- Notas y promedio ------------------------------------------------
  const scaleDefs = [
    {
      subject: "Cálculo II",
      name: "Escala 0–100",
      min: 0,
      max: 10000,
      pass: 6000,
      precision: 2,
    },
    {
      subject: "Programación I",
      name: "Escala 0–100",
      min: 0,
      max: 10000,
      pass: 6000,
      precision: 2,
    },
    {
      subject: "Física I",
      name: "Escala 0–100",
      min: 0,
      max: 10000,
      pass: 6000,
      precision: 2,
    },
    {
      subject: "Historia del Arte",
      name: "Escala 0–10",
      min: 0,
      max: 1000,
      pass: 600,
      precision: 1,
    },
  ];
  const scales = new Map();
  for (const def of scaleDefs) {
    const row = {
      id: uuidv7(),
      subject_id: subjects.get(def.subject).id,
      name: def.name,
      min_cp: def.min,
      max_cp: def.max,
      pass_cp: def.pass,
      precision: def.precision,
      is_default: 1,
    };
    insert("grade_scale", row);
    scales.set(def.subject, row);
  }

  const categoryDefs = [
    {
      subject: "Cálculo II",
      key: "examenes",
      name: "Exámenes",
      weight: 6000,
      drop: 0,
    },
    {
      subject: "Cálculo II",
      key: "tps",
      name: "Trabajos prácticos",
      weight: 2500,
      drop: 1,
    },
    {
      subject: "Cálculo II",
      key: "participacion",
      name: "Participación",
      weight: 1500,
      drop: 0,
    },
    {
      subject: "Programación I",
      key: "examenes",
      name: "Exámenes",
      weight: 5000,
      drop: 0,
    },
    {
      subject: "Programación I",
      key: "tps",
      name: "Trabajos prácticos",
      weight: 3500,
      drop: 1,
    },
    {
      subject: "Programación I",
      key: "participacion",
      name: "Participación",
      weight: 1500,
      drop: 0,
    },
    {
      subject: "Física I",
      key: "examenes",
      name: "Exámenes",
      weight: 6000,
      drop: 0,
    },
    {
      subject: "Física I",
      key: "tps",
      name: "Trabajos prácticos",
      weight: 2500,
      drop: 0,
    },
    {
      subject: "Física I",
      key: "participacion",
      name: "Participación",
      weight: 1500,
      drop: 0,
    },
    {
      subject: "Historia del Arte",
      key: "ensayos",
      name: "Ensayos",
      weight: 7000,
      drop: 0,
    },
    {
      subject: "Historia del Arte",
      key: "participacion",
      name: "Participación",
      weight: 3000,
      drop: 0,
    },
  ];
  const categories = new Map();
  for (const def of categoryDefs) {
    const row = {
      id: uuidv7(),
      subject_id: subjects.get(def.subject).id,
      scale_id: scales.get(def.subject).id,
      name: def.name,
      weight_bp: def.weight,
      drop_lowest: def.drop,
    };
    insert("grade_category", row);
    categories.set(`${def.subject}:${def.key}`, row);
  }

  const gradeDefs = [
    {
      subject: "Cálculo II",
      category: "examenes",
      title: "Parcial 1",
      score: 7800,
      max: 10000,
      exam: "calc-parcial",
      date: addDays(today, -30),
    },
    {
      subject: "Cálculo II",
      category: "tps",
      title: "TP 1",
      score: 8500,
      max: 10000,
      date: addDays(today, -20),
    },
    {
      subject: "Cálculo II",
      category: "tps",
      title: "TP 2",
      score: 7200,
      max: 10000,
      date: addDays(today, -8),
    },
    {
      subject: "Cálculo II",
      category: "participacion",
      title: "Participación",
      score: 9000,
      max: 10000,
      date: addDays(today, -3),
    },
    {
      subject: "Programación I",
      category: "examenes",
      title: "TP Integrador",
      score: 9000,
      max: 10000,
      exam: "prog-tp",
      date: addDays(today, -12),
    },
    {
      subject: "Programación I",
      category: "tps",
      title: "TP 1",
      score: 8000,
      max: 10000,
      date: addDays(today, -15),
    },
    {
      subject: "Programación I",
      category: "tps",
      title: "TP 2",
      score: 9500,
      max: 10000,
      date: addDays(today, -4),
    },
    {
      subject: "Programación I",
      category: "participacion",
      title: "Participación",
      score: 8500,
      max: 10000,
      date: addDays(today, -2),
    },
    {
      subject: "Física I",
      category: "examenes",
      title: "Parcial 1",
      score: 4500,
      max: 10000,
      exam: "phys-parcial",
      date: addDays(today, -5),
    },
    {
      subject: "Física I",
      category: "tps",
      title: "TP 1",
      score: 7000,
      max: 10000,
      date: addDays(today, -18),
    },
    {
      subject: "Física I",
      category: "participacion",
      title: "Participación",
      score: 8000,
      max: 10000,
      date: addDays(today, -1),
    },
    {
      subject: "Historia del Arte",
      category: "ensayos",
      title: "Ensayo 1",
      score: 800,
      max: 1000,
      date: addDays(today, -10),
    },
    {
      subject: "Historia del Arte",
      category: "participacion",
      title: "Participación",
      score: 900,
      max: 1000,
      date: addDays(today, -6),
    },
    {
      subject: "Historia del Arte",
      category: "ensayos",
      title: "Ensayo 2",
      score: 650,
      max: 1000,
      date: addDays(today, -2),
    },
  ];
  for (const def of gradeDefs) {
    insert("grade_entry", {
      id: uuidv7(),
      subject_id: subjects.get(def.subject).id,
      category_id: categories.get(`${def.subject}:${def.category}`).id,
      exam_id: def.exam ? exams.get(def.exam).id : null,
      title: def.title,
      score_cp: def.score,
      max_cp: def.max,
      weight_bp: null,
      date: ymd(def.date),
    });
  }

  // --- Tareas, etiquetas y filtros guardados -----------------------------
  const tagDefs = [
    { key: "examen", name: "examen", color: "#b3261e" },
    { key: "urgente", name: "urgente", color: "#b26a00" },
    { key: "lectura", name: "lectura", color: "#1565c0" },
    { key: "lab", name: "laboratorio", color: "#00796b" },
  ];
  const tags = new Map();
  for (const def of tagDefs) {
    const row = { id: uuidv7(), name: def.name, color: def.color };
    insert("tag", row);
    tags.set(def.key, row);
  }

  const taskDefs = [
    {
      key: "tp-integrales",
      title: "Entregar TP de integrales",
      subject: "Cálculo II",
      type: "project",
      priority: 3,
      important: 1,
      due: -2,
      time: "23:59",
      estimate: 120,
      status: "pending",
      tags: ["urgente", "examen"],
      description: "Resolver los 12 ejercicios de la guía y subir el PDF.",
    },
    {
      key: "repaso-cadena",
      title: "Repasar regla de la cadena",
      subject: "Cálculo II",
      type: "task",
      priority: 2,
      due: 0,
      time: "18:00",
      estimate: 45,
      status: "in_progress",
      tags: ["examen"],
    },
    {
      key: "final-calc",
      title: "Preparar final de Cálculo",
      subject: "Cálculo II",
      type: "task",
      priority: 3,
      important: 1,
      due: 20,
      estimate: 180,
      status: "pending",
      tags: ["examen"],
    },
    {
      key: "final-limites",
      title: "Repasar límites",
      subject: "Cálculo II",
      parent: "final-calc",
      priority: 1,
      due: -3,
      estimate: 40,
      status: "done",
      completed: -3,
    },
    {
      key: "final-parciales",
      title: "Resolver parciales viejos",
      subject: "Cálculo II",
      parent: "final-calc",
      priority: 2,
      due: 10,
      estimate: 90,
      status: "pending",
    },
    {
      key: "final-resumen",
      title: "Resumir integrales",
      subject: "Cálculo II",
      parent: "final-calc",
      priority: 2,
      due: 14,
      estimate: 60,
      status: "pending",
    },
    {
      key: "lab-punteros",
      title: "Laboratorio de punteros",
      subject: "Programación I",
      type: "practical",
      priority: 2,
      due: 1,
      time: "10:00",
      estimate: 90,
      status: "pending",
      tags: ["lab"],
    },
    {
      key: "programar-tp",
      title: "Entregar TP Integrador",
      subject: "Programación I",
      type: "project",
      priority: 3,
      due: -12,
      estimate: 240,
      status: "done",
      completed: -12,
    },
    {
      key: "material-lab",
      title: "Comprar material de laboratorio",
      subject: null,
      type: "personal",
      priority: 1,
      due: 4,
      estimate: 30,
      status: "pending",
    },
    {
      key: "newton",
      title: "Estudiar leyes de Newton",
      subject: "Física I",
      type: "task",
      priority: 2,
      due: 3,
      estimate: 60,
      status: "pending",
      tags: ["examen"],
    },
    {
      key: "resumen-cine",
      title: "Resumen de cinemática",
      subject: "Física I",
      type: "task",
      priority: 1,
      due: -6,
      estimate: 45,
      status: "done",
      completed: -5,
      tags: ["lectura"],
    },
    {
      key: "tp-historia",
      title: "TP de historia",
      subject: "Historia del Arte",
      type: "project",
      priority: 2,
      due: 7,
      estimate: 150,
      status: "pending",
    },
    {
      key: "leer-historia",
      title: "Leer capítulo 4 de Historia del Arte",
      subject: "Historia del Arte",
      type: "task",
      priority: 1,
      due: 2,
      estimate: 60,
      status: "pending",
      tags: ["lectura"],
    },
    {
      key: "leer-diario",
      title: "Leer 20 páginas de Historia",
      subject: "Historia del Arte",
      type: "task",
      priority: 0,
      due: 1,
      estimate: 30,
      status: "pending",
      recurrence: {
        kind: "weekly",
        interval: 1,
        until: ymd(addDays(today, 60)),
      },
    },
    {
      key: "ordenar-notas",
      title: "Ordenar notas de clase",
      subject: null,
      type: "personal",
      priority: 0,
      due: 9,
      estimate: 20,
      status: "pending",
    },
    {
      key: "recuperatorio",
      title: "Preparar recuperatorio de Física",
      subject: "Física I",
      type: "task",
      priority: 3,
      important: 1,
      due: 5,
      estimate: 90,
      status: "pending",
      tags: ["urgente", "examen"],
    },
  ];
  const tasks = new Map();
  for (const def of taskDefs) {
    const row = {
      id: uuidv7(),
      subject_id: def.subject ? subjects.get(def.subject).id : null,
      parent_task_id: def.parent ? tasks.get(def.parent).id : null,
      type: def.type ?? "task",
      title: def.title,
      description: def.description ?? null,
      start_date: null,
      due_date: def.due !== undefined ? ymd(addDays(today, def.due)) : null,
      due_time: def.time ?? null,
      priority: def.priority ?? 0,
      important: def.important ?? 0,
      estimate_minutes: def.estimate ?? null,
      status: def.status ?? "pending",
      completed_at:
        def.completed !== undefined
          ? stamp(addDays(today, def.completed), "19:30")
          : null,
      recurrence_json: def.recurrence ? JSON.stringify(def.recurrence) : null,
    };
    insert("task", row);
    tasks.set(def.key, row);
    for (const tagKey of def.tags ?? []) {
      insert("task_tag", {
        id: uuidv7(),
        task_id: row.id,
        tag_id: tags.get(tagKey).id,
      });
    }
    insert("task_fts", {
      task_id: row.id,
      title: row.title,
      description: row.description ?? "",
      tags: (def.tags ?? []).map((tagKey) => tags.get(tagKey).name).join(" "),
    });
  }

  insert("saved_filter", {
    id: uuidv7(),
    screen: "tasks",
    name: "Urgentes abiertas",
    query_json: JSON.stringify({
      text: "",
      status: "pending",
      priority: 3,
      tagId: "",
    }),
  });
  insert("saved_filter", {
    id: uuidv7(),
    screen: "tasks",
    name: "Exámenes",
    query_json: JSON.stringify({
      text: "",
      status: "open",
      priority: null,
      tagId: tags.get("examen").id,
    }),
  });

  // --- Notas -----------------------------------------------------------
  const noteDefs = [
    {
      subject: "Cálculo II",
      topic: "derivadas",
      title: "Fórmulas de derivadas",
      pinned: 1,
      body: "# Derivadas\n\n- (x^n)' = n·x^(n-1)\n- (sen x)' = cos x\n- (cos x)' = -sen x\n- Regla de la cadena: (f∘g)' = f'(g)·g'\n",
    },
    {
      subject: "Programación I",
      topic: "poo",
      title: "Patrones de POO",
      pinned: 0,
      body: "## Recordatorio\n\n- Encapsular estado privado.\n- Componer antes que heredar.\n- Una clase, una responsabilidad.\n",
    },
    {
      subject: "Historia del Arte",
      topic: "renacimiento",
      title: "Línea de tiempo del Renacimiento",
      pinned: 0,
      body: "1400 → 1520: Quattrocento y Cinquecento.\n\n- Brunelleschi: cúpula de Florencia.\n- Da Vinci: sfumato.\n- Miguel Ángel: terribilità.\n",
    },
    {
      subject: null,
      topic: null,
      title: "Checklist del semestre",
      pinned: 1,
      body: "- [ ] Inscribirme al final\n- [ ] Renovar la cuota del laboratorio\n- [ ] Pedir certificado de asistencia\n",
    },
  ];
  for (const def of noteDefs) {
    const row = {
      id: uuidv7(),
      subject_id: def.subject ? subjects.get(def.subject).id : null,
      topic_id: def.topic ? topics.get(`${def.subject}:${def.topic}`).id : null,
      title: def.title,
      body: def.body,
      pinned: def.pinned,
    };
    insert("note", row);
    insert("note_fts", {
      note_id: row.id,
      title: row.title,
      body: row.body,
    });
  }

  // --- Fortalezas, repaso SM-2 y sesiones -------------------------------
  const assessmentDefs = [
    ["Cálculo II", "limites", 4, 7, "Bien en ejercicios guiados."],
    ["Cálculo II", "derivadas", 3, 5, "Confundo reglas al combinar."],
    ["Cálculo II", "cadena", 3, 9, "Mejoró con práctica."],
    ["Cálculo II", "cadena", 2, 2, "Necesito practicar más."],
    ["Cálculo II", "integrales", 3, 3, "Falta integración por partes."],
    ["Programación I", "tipos", 5, 6, "Sin problemas."],
    ["Programación I", "poo", 4, 4, "Entiendo la idea general."],
    ["Programación I", "herencia", 2, 2, "Me pierdo con super."],
    ["Física I", "cinematica", 5, 7, "Bien resuelto."],
    ["Física I", "dinamica", 3, 4, "Diagramas de cuerpo libre."],
    ["Física I", "newton", 2, 1, "Confundo masa y peso."],
    ["Historia del Arte", "renacimiento", 4, 8, "Contexto claro."],
    ["Historia del Arte", "barroco", 2, 2, "Fechas mezcladas."],
  ];
  for (const [subject, topicKey, score, daysAgo, note] of assessmentDefs) {
    insert("self_assessment", {
      id: uuidv7(),
      topic_id: topics.get(`${subject}:${topicKey}`).id,
      score,
      note,
      source: "manual",
      assessed_at: stamp(addDays(today, -daysAgo), "18:00"),
    });
  }

  insert("strength_override", {
    id: uuidv7(),
    topic_id: topics.get("Cálculo II:integrales").id,
    classification: "weak",
    reason: "No llegué con los tiempos del parcial.",
  });
  insert("strength_override", {
    id: uuidv7(),
    topic_id: topics.get("Física I:cinematica").id,
    classification: "strength",
    reason: "Resuelvo sin mirar apuntes.",
  });

  const reviewDefs = [
    ["Cálculo II", "derivadas", 250, 6, 3, 0, -1, -7],
    ["Cálculo II", "cadena", 180, 2, 1, 2, 0, -2],
    ["Cálculo II", "integrales", 230, 4, 2, 1, 2, -2],
    ["Programación I", "poo", 260, 10, 4, 0, 5, -5],
    ["Programación I", "herencia", 190, 1, 1, 1, -3, -1],
    ["Física I", "newton", 240, 3, 2, 0, 1, -2],
  ];
  for (const [
    subject,
    topicKey,
    ease,
    interval,
    repetitions,
    lapses,
    dueIn,
    reviewedAgo,
  ] of reviewDefs) {
    insert("review_item", {
      id: uuidv7(),
      topic_id: topics.get(`${subject}:${topicKey}`).id,
      algorithm: "sm2",
      algorithm_version: "1",
      ease_factor_cp: ease,
      interval_days: interval,
      repetitions,
      lapses,
      due_date: ymd(addDays(today, dueIn)),
      last_reviewed_at: stamp(addDays(today, reviewedAgo), "20:00"),
    });
  }

  const sessionSubjects = [
    "Cálculo II",
    "Programación I",
    "Física I",
    "Historia del Arte",
  ];
  const topicKeysBySubject = new Map();
  for (const def of topicDefs) {
    const list = topicKeysBySubject.get(def.subject) ?? [];
    list.push(def.key);
    topicKeysBySubject.set(def.subject, list);
  }
  for (let index = 0; index < 22; index += 1) {
    const day = addDays(today, -(index % 24));
    const subjectName = sessionSubjects[index % sessionSubjects.length];
    const topicKeys = topicKeysBySubject.get(subjectName);
    const topicKey = topicKeys[index % topicKeys.length];
    const minutes = [25, 45, 50, 30][index % 4];
    const start = at(day, `${8 + (index % 4)}:00`);
    const end = new Date(start.getTime() + minutes * 60_000);
    insert("study_session", {
      id: uuidv7(),
      subject_id: subjects.get(subjectName).id,
      topic_id: topics.get(`${subjectName}:${topicKey}`)?.id ?? null,
      started_at: start.toISOString(),
      ended_at: end.toISOString(),
      planned_minutes: minutes,
      actual_minutes: minutes,
      mode: ["pomodoro", "free", "review"][index % 3],
      interruptions: index % 3,
      notes: index % 5 === 0 ? "Sesión de repaso." : null,
    });
  }

  // --- Plan de estudios ------------------------------------------------
  const cycleDefs = [
    {
      name: "Ciclo introductorio",
      subjects: [
        ["Álgebra", 1],
        ["Análisis Matemático I", 1],
        ["Programación I", 0],
      ],
    },
    {
      name: "Ciclo intermedio",
      subjects: [
        ["Análisis Matemático II", 0],
        ["Física I", 1],
        ["Bases de Datos", 0],
        ["Historia del Arte", 1],
      ],
    },
  ];
  for (const [cycleIndex, def] of cycleDefs.entries()) {
    const cycleId = uuidv7();
    insert("study_cycle", {
      id: cycleId,
      name: def.name,
      position: cycleIndex,
    });
    for (const [subjectIndex, [name, approved]] of def.subjects.entries()) {
      insert("study_plan_subject", {
        id: uuidv7(),
        cycle_id: cycleId,
        name,
        code: null,
        approved,
        position: subjectIndex,
      });
    }
  }
}

function verifyDatabase(db) {
  const integrity = db.prepare("PRAGMA integrity_check").get();
  const integrityValue = Object.values(integrity)[0];
  if (integrityValue !== "ok") {
    throw new Error(`integrity_check falló: ${integrityValue}`);
  }
  const violations = db.prepare("PRAGMA foreign_key_check").all();
  if (violations.length > 0) {
    throw new Error(
      `foreign_key_check encontró ${violations.length} violaciones`,
    );
  }
  const tables = [
    "academic_year",
    "term",
    "subject",
    "class_slot",
    "class_exception",
    "attendance_record",
    "exam",
    "topic",
    "exam_topic",
    "grade_scale",
    "grade_category",
    "grade_entry",
    "task",
    "tag",
    "task_tag",
    "saved_filter",
    "self_assessment",
    "strength_override",
    "review_item",
    "study_session",
    "note",
    "study_cycle",
    "study_plan_subject",
  ];
  return tables.map((table) => [
    table,
    db.prepare(`SELECT count(*) AS total FROM ${table}`).get().total,
  ]);
}

// --- Entrada ------------------------------------------------------------
const repoRoot = findRepoRoot(scriptDir);
const args = process.argv.slice(2);
const reset = args.includes("--reset");
const destinationArg = args.find((arg) => !arg.startsWith("--"));
const destination = resolve(
  destinationArg ?? join(tmpdir(), "study-planner-demo-vault"),
);
const markerPath = join(destination, ".study-planner-demo");
const omegaDir = join(destination, "omega");
const databasePath = join(omegaDir, "study-planner.db");
const longlifeDir = join(destination, "longlife");

if (existsSync(databasePath)) {
  if (!existsSync(markerPath)) {
    console.error(
      `Abortado: ${destination} ya contiene una bóveda y no tiene el marcador .study-planner-demo.`,
    );
    console.error("Este script nunca toca una carpeta que no haya creado él.");
    process.exit(1);
  }
  if (!reset) {
    console.error(`Ya existe una bóveda demo en: ${destination}`);
    console.error("Usá --reset para recrearla desde cero.");
    process.exit(1);
  }
}

if (reset && existsSync(markerPath)) {
  rmSync(omegaDir, { recursive: true, force: true });
  rmSync(longlifeDir, { recursive: true, force: true });
}

mkdirSync(omegaDir, { recursive: true });
writeFileSync(
  markerPath,
  `${JSON.stringify(
    {
      purpose: "study-planner demo vault",
      created_at: new Date().toISOString(),
    },
    null,
    2,
  )}\n`,
);

const db = new DatabaseSync(databasePath);
db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA journal_mode = WAL;");
applyMigrations(
  db,
  join(repoRoot, "crates", "study-planner-store", "migrations"),
);
seedDemo(db);
const summary = verifyDatabase(db);
db.close();

console.log(`Bóveda demo creada en: ${destination}`);
console.log("");
console.log(
  "Abrila en la app: Bóveda → Elegir carpeta → seleccionar esa ruta.",
);
console.log("Solo para testeo; podés borrarla cuando quieras.");
console.log("");
console.log("Filas sembradas:");
for (const [table, total] of summary) {
  console.log(`  ${table.padEnd(24)} ${total}`);
}
