/**
 * Cálculos de estudio del backend demo: clasificación de fortalezas, cola de
 * prioridades, estadísticas y agenda de repasos a partir del fixture.
 */
import type {
  PriorityReason,
  StrengthClassification,
  StudyPriorityView,
  StudyStats,
  TopicStudy,
} from "../../lib/ipc";
import { addDays, parseYmd, state, ymd } from "./state";

function daysBetween(from: string, to: string): number {
  return Math.round(
    (parseYmd(to).getTime() - parseYmd(from).getTime()) / 86_400_000,
  );
}

export function classificationForScore(
  score: number,
): StrengthClassification {
  const ratio = score / 5;
  if (ratio <= 0.4) {
    return "weak";
  }
  if (ratio >= 0.7) {
    return "strength";
  }
  return "neutral";
}

function latestAssessment(topicId: string) {
  const list = state.assessments
    .filter((assessment) => assessment.topicId === topicId)
    .sort((left, right) => left.assessedAt.localeCompare(right.assessedAt));
  return list.length > 0 ? list[list.length - 1] : null;
}

export function topicStudies(
  subjectId: string | null,
  today: string,
): TopicStudy[] {
  const nextExamByTopic = new Map<string, string>();
  for (const exam of state.exams) {
    if (exam.date < today) {
      continue;
    }
    for (const link of state.examTopics.filter(
      (item) => item.examId === exam.id,
    )) {
      const current = nextExamByTopic.get(link.topicId);
      if (!current || exam.date < current) {
        nextExamByTopic.set(link.topicId, exam.date);
      }
    }
  }

  return state.topics
    .filter((topic) => !subjectId || topic.subjectId === subjectId)
    .sort((left, right) => left.sortOrder - right.sortOrder)
    .map((topic) => {
      const latest = latestAssessment(topic.id);
      const derived = latest
        ? classificationForScore(latest.score)
        : "neutral";
      const override =
        state.overrides.find((item) => item.topicId === topic.id) ?? null;
      return {
        topicId: topic.id,
        subjectId: topic.subjectId,
        parentTopicId: topic.parentTopicId,
        name: topic.name,
        description: topic.description,
        sortOrder: topic.sortOrder,
        latestAssessment: latest,
        derivedClassification: derived,
        overrideClassification: override?.classification ?? null,
        classification: override?.classification ?? derived,
        overrideReason: override?.reason ?? null,
        reviewItem:
          state.reviews.find((item) => item.topicId === topic.id) ?? null,
        nextExamDate: nextExamByTopic.get(topic.id) ?? null,
      };
    });
}

export function studyPriorities(today: string): StudyPriorityView[] {
  return topicStudies(null, today)
    .map((topic) => {
      const subject = state.subjects.find(
        (item) => item.id === topic.subjectId,
      );
      const reasons: PriorityReason[] = [];
      let score = 0;
      const lastScore = topic.latestAssessment?.score ?? null;
      if (lastScore !== null) {
        const points = Math.round((5 - lastScore) * 8);
        score += points;
        reasons.push({
          code: "strength",
          label: `Autoevaluación ${lastScore}/5`,
          points,
        });
      }
      const dueDate = topic.reviewItem?.dueDate ?? null;
      if (dueDate && dueDate <= today) {
        score += 15;
        reasons.push({
          code: "review",
          label: "Repaso vencido",
          points: 15,
        });
      }
      if (topic.nextExamDate) {
        const days = daysBetween(today, topic.nextExamDate);
        if (days <= 14) {
          score += 20;
          reasons.push({
            code: "exam",
            label: `Examen en ${Math.max(days, 0)} día(s)`,
            points: 20,
          });
        }
      }
      if (topic.classification === "weak") {
        score += 10;
        reasons.push({
          code: "weak",
          label: "Clasificación débil",
          points: 10,
        });
      }
      return {
        topicId: topic.topicId,
        topicName: topic.name,
        subjectId: topic.subjectId,
        subjectName: subject?.name ?? "?",
        score,
        classification: topic.classification,
        reasons,
        reviewDue: dueDate,
        nextExamDate: topic.nextExamDate,
      };
    })
    .filter((view) => view.reasons.length > 0)
    .sort((left, right) => right.score - left.score);
}

export function studyStats(from: string | null, today: string): StudyStats {
  const sessions = state.sessions.filter((session) => {
    const day = session.startedAt.slice(0, 10);
    return (
      session.actualMinutes !== null &&
      (!from || day >= from) &&
      day <= today
    );
  });
  const totalMinutes = sessions.reduce(
    (sum, session) => sum + (session.actualMinutes ?? 0),
    0,
  );

  const days = new Set(sessions.map((session) => session.startedAt.slice(0, 10)));
  let currentStreak = 0;
  let cursor = days.has(today) ? parseYmd(today) : addDays(parseYmd(today), -1);
  while (days.has(ymd(cursor))) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }
  let longestStreak = 0;
  let run = 0;
  let previous: Date | null = null;
  for (const day of [...days].sort()) {
    const date = parseYmd(day);
    run =
      previous && Math.round((date.getTime() - previous.getTime()) / 86_400_000) === 1
        ? run + 1
        : 1;
    longestStreak = Math.max(longestStreak, run);
    previous = date;
  }

  const minutesBySubject = state.subjects
    .map((subject) => {
      const list = sessions.filter(
        (session) => session.subjectId === subject.id,
      );
      return {
        subjectId: subject.id,
        subjectName: subject.name,
        minutes: list.reduce(
          (sum, session) => sum + (session.actualMinutes ?? 0),
          0,
        ),
        sessions: list.length,
      };
    })
    .filter((item) => item.sessions > 0)
    .sort((left, right) => right.minutes - left.minutes);

  const studies = topicStudies(null, today);
  const weakSubjects = state.subjects
    .map((subject) => {
      const topics = studies.filter(
        (topic) => topic.subjectId === subject.id,
      );
      const scored = topics.filter((topic) => topic.latestAssessment);
      return {
        subjectId: subject.id,
        subjectName: subject.name,
        topicCount: topics.length,
        weakTopics: topics.filter((topic) => topic.classification === "weak")
          .length,
        averageScoreBp:
          scored.length === 0
            ? null
            : Math.round(
                scored.reduce(
                  (sum, topic) =>
                    sum + ((topic.latestAssessment?.score ?? 0) / 5) * 10000,
                  0,
                ) / scored.length,
              ),
      };
    })
    .filter((item) => item.weakTopics > 0);

  const upcomingReviews = state.reviews
    .filter((review) => review.dueDate && review.dueDate >= today)
    .sort((left, right) =>
      (left.dueDate ?? "").localeCompare(right.dueDate ?? ""),
    )
    .map((review) => {
      const topic = state.topics.find((item) => item.id === review.topicId);
      const subject = state.subjects.find(
        (item) => item.id === topic?.subjectId,
      );
      const dueDate = review.dueDate ?? today;
      return {
        topicId: review.topicId,
        topicName: topic?.name ?? "?",
        subjectId: subject?.id ?? "",
        subjectName: subject?.name ?? "?",
        dueDate,
        daysUntil: daysBetween(today, dueDate),
      };
    });

  return {
    totals: {
      totalMinutes,
      sessionCount: sessions.length,
      currentStreakDays: currentStreak,
      longestStreakDays: longestStreak,
    },
    minutesBySubject,
    weakSubjects,
    upcomingReviews,
    dueReviews: state.reviews.filter(
      (review) => review.dueDate && review.dueDate <= today,
    ).length,
  };
}
