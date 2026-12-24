/**
 * Cálculos de horario del backend demo: ocurrencias de la semana, rotación,
 * solapes, asistencia y próxima clase. Reproducen lo esencial del crate Rust.
 */
import type {
  AttendanceSummary,
  ScheduleOccurrence,
  SlotOverlap,
  WeekSchedule,
} from "../../lib/ipc";
import { addDays, parseYmd, state, ymd } from "./state";

function termOfSubject(subjectId: string): string | undefined {
  return state.subjects.find((subject) => subject.id === subjectId)?.termId;
}

export function rotationLabel(date: Date, termId: string): string | null {
  const rotation = state.rotations.find((item) => item.termId === termId);
  if (!rotation) {
    return null;
  }
  const anchor = parseYmd(rotation.anchorDate);
  const days = Math.floor((date.getTime() - anchor.getTime()) / 86_400_000);
  const cycle = Math.max(rotation.cycleLength, 1);
  if (rotation.mode === "day_cycle") {
    const index = ((days % cycle) + cycle) % cycle;
    return rotation.dayCycle[index] ?? null;
  }
  const week = Math.floor(days / 7);
  if (rotation.mode === "parity") {
    const parity = Math.abs(week) % 2;
    return rotation.labels[parity % rotation.labels.length] ?? null;
  }
  const index = ((week % cycle) + cycle) % cycle;
  return rotation.labels[index] ?? null;
}

function makeOccurrence(
  slotId: string,
  date: Date,
  kind: ScheduleOccurrence["kind"],
  exception: {
    newStartTime: string | null;
    newEndTime: string | null;
    newRoom: string | null;
  } | null,
): ScheduleOccurrence {
  const slot = state.slots.find((item) => item.id === slotId);
  const subject = state.subjects.find((item) => item.id === slot?.subjectId);
  const day = ymd(date);
  const attendance = state.attendance.find(
    (record) => record.classSlotId === slotId && record.date === day,
  );
  return {
    date: day,
    weekday: slot?.weekday ?? ((date.getDay() + 6) % 7) + 1,
    slotId,
    subjectId: slot?.subjectId ?? "",
    subjectName: subject?.name ?? "?",
    subjectColor: subject?.color ?? "#6750A4",
    startTime: exception?.newStartTime ?? slot?.startTime ?? "00:00",
    endTime: exception?.newEndTime ?? slot?.endTime ?? "00:00",
    room: exception?.newRoom ?? slot?.roomOverride ?? subject?.room ?? null,
    kind,
    attendanceStatus: attendance?.status ?? null,
  };
}

export function weekOccurrences(
  termId: string,
  weekStart: string,
): ScheduleOccurrence[] {
  const start = parseYmd(weekStart);
  const slots = state.slots.filter(
    (slot) => termOfSubject(slot.subjectId) === termId,
  );
  const occurrences: ScheduleOccurrence[] = [];

  for (let offset = 0; offset < 7; offset += 1) {
    const date = addDays(start, offset);
    const day = ymd(date);
    const weekday = offset + 1;
    const holiday = state.holidays.find(
      (item) =>
        item.date === day && (item.termId === null || item.termId === termId),
    );
    if (holiday) {
      continue;
    }

    for (const slot of slots.filter((item) => item.weekday === weekday)) {
      if (slot.validFrom && day < slot.validFrom) {
        continue;
      }
      if (slot.validTo && day > slot.validTo) {
        continue;
      }
      if (
        slot.rotationKey &&
        rotationLabel(date, termId) !== slot.rotationKey
      ) {
        continue;
      }
      const exception =
        state.exceptions.find(
          (item) => item.classSlotId === slot.id && item.date === day,
        ) ?? null;
      if (exception?.kind === "cancelled") {
        occurrences.push(makeOccurrence(slot.id, date, "cancelled", exception));
        continue;
      }
      occurrences.push(
        makeOccurrence(
          slot.id,
          date,
          exception?.kind === "moved" ? "moved" : "scheduled",
          exception,
        ),
      );
    }

    for (const exception of state.exceptions.filter(
      (item) => item.kind === "extra" && item.date === day,
    )) {
      const slot = slots.find((item) => item.id === exception.classSlotId);
      if (slot) {
        occurrences.push(makeOccurrence(slot.id, date, "extra", exception));
      }
    }
  }

  return occurrences.sort((left, right) =>
    `${left.date} ${left.startTime}`.localeCompare(
      `${right.date} ${right.startTime}`,
    ),
  );
}

export function weekOverlaps(occurrences: ScheduleOccurrence[]): SlotOverlap[] {
  const overlaps = new Map<string, SlotOverlap>();
  for (let first = 0; first < occurrences.length; first += 1) {
    for (let second = first + 1; second < occurrences.length; second += 1) {
      const left = occurrences[first];
      const right = occurrences[second];
      if (left.date !== right.date || left.slotId === right.slotId) {
        continue;
      }
      const start =
        left.startTime > right.startTime ? left.startTime : right.startTime;
      const end = left.endTime < right.endTime ? left.endTime : right.endTime;
      if (start >= end) {
        continue;
      }
      const key = `${left.date}:${left.slotId}:${right.slotId}`;
      overlaps.set(key, {
        weekday: left.weekday,
        firstSlotId: left.slotId,
        secondSlotId: right.slotId,
        firstSubjectName: left.subjectName,
        secondSubjectName: right.subjectName,
        startTime: start,
        endTime: end,
      });
    }
  }
  return [...overlaps.values()];
}

export function attendanceSummary(termId: string): AttendanceSummary[] {
  return state.subjects
    .filter((subject) => subject.termId === termId)
    .map((subject) => {
      const slotIds = new Set(
        state.slots
          .filter((slot) => slot.subjectId === subject.id)
          .map((slot) => slot.id),
      );
      const records = state.attendance.filter((record) =>
        slotIds.has(record.classSlotId),
      );
      const count = (status: string) =>
        records.filter((record) => record.status === status).length;
      const present = count("present");
      const absent = count("absent");
      const late = count("late");
      const justified = count("justified");
      // Las justificadas no descuentan; presentes y tardes cuentan como asistidas.
      const counted = present + absent + late;
      const attended = present + late;
      const percentBp =
        counted === 0 ? null : Math.round((attended / counted) * 10000);
      const minBp = subject.attendanceMinBp;
      return {
        subjectId: subject.id,
        subjectName: subject.name,
        subjectColor: subject.color,
        present,
        absent,
        late,
        justified,
        counted,
        attended,
        percentBp,
        minBp,
        belowMin: minBp !== null && percentBp !== null && percentBp < minBp,
      };
    });
}

export function weekSchedule(termId: string, weekStart: string): WeekSchedule {
  const start = parseYmd(weekStart);
  const occurrences = weekOccurrences(termId, weekStart);
  return {
    termId,
    weekStart: ymd(start),
    weekEnd: ymd(addDays(start, 6)),
    rotationLabel: rotationLabel(start, termId),
    holidays: state.holidays
      .filter(
        (holiday) =>
          holiday.date >= ymd(start) &&
          holiday.date <= ymd(addDays(start, 6)) &&
          (holiday.termId === null || holiday.termId === termId),
      )
      .map((holiday) => ({ date: holiday.date, name: holiday.name })),
    occurrences,
    overlaps: weekOverlaps(occurrences),
    attendance: attendanceSummary(termId),
  };
}

export function nextClass(
  termId: string,
  fromDate: string,
  fromTime: string,
): ScheduleOccurrence | null {
  const from = parseYmd(fromDate);
  for (let index = 0; index < 3; index += 1) {
    const weekStart = addDays(from, -((from.getDay() + 6) % 7) + index * 7);
    const occurrences = weekOccurrences(termId, ymd(weekStart)).filter(
      (occurrence) => occurrence.kind !== "cancelled",
    );
    for (const occurrence of occurrences) {
      if (
        occurrence.date > fromDate ||
        (occurrence.date === fromDate && occurrence.startTime >= fromTime)
      ) {
        return occurrence;
      }
    }
  }
  return null;
}
