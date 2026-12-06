import {
  aggregateLearningLectureMetrics,
  calculateDoubtClosureRate,
  calculateLearningDoubtRate,
  calculateLearningLectureMetrics,
  isDoubtResolved,
} from "../../learningAnalytics/canonical/LearningAnalyticsCanonicalService";
import type {
  TeacherDashboardAssignmentRow,
  TeacherDashboardChapterRow,
  TeacherDashboardRawSnapshot,
  TeacherDashboardSnapshot,
  TeacherDashboardSubtopicHistoryRow,
  TeacherDashboardTopicHistoryRow,
  TeacherDashboardDataFilters,
} from "../types/TeacherDashboardModels";

const COMPLETE = "I completely understood.";
const PARTIAL = "I partially understood.";
const NONE = "I didn't understand.";

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function normalized(value: unknown): string {
  return clean(value).toLowerCase().replace(/\s+/g, " ");
}

function indiaDateKey(value: unknown): string {
  const raw = clean(value);
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (!Number.isFinite(parsed.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(parsed);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function uniqueCount(values: unknown[]): number {
  return new Set(values.map(normalized).filter(Boolean)).size;
}

function effectiveUnderstanding(feedback: any, doubts: any[]): string {
  const original = clean(feedback?.understanding_level);
  if (feedback?._live_reconciled === true) return original;
  if (original !== PARTIAL && original !== NONE) return original;
  const concepts = Array.isArray(feedback?.concepts_not_understood)
    ? feedback.concepts_not_understood.map(clean).filter(Boolean)
    : [];
  if (!concepts.length) return original;

  const linked = doubts.filter((doubt) =>
    clean(doubt.daily_log_uuid) === clean(feedback.daily_log_uuid) &&
    clean(doubt.student_uuid) === clean(feedback.student_uuid) &&
    concepts.some((concept) => normalized(
      doubt.previous_difficult_concept ?? doubt.doubt_concept ?? doubt.previous_topic_name,
    ) === normalized(concept)),
  );
  if (!linked.length) return original;

  const unresolvedConcepts = concepts.filter((concept) =>
    !linked.some((doubt) =>
      normalized(doubt.previous_difficult_concept ?? doubt.doubt_concept ?? doubt.previous_topic_name) === normalized(concept) &&
      !isDoubtResolved(doubt),
    ),
  );
  return unresolvedConcepts.length === 0 ? COMPLETE : original;
}

function chapterName(log: any): string {
  return clean(log?.chapter_name).replace(/^__TP_MANUAL_CHAPTER__:/, "").trim() || "Chapter not recorded";
}

function assignmentYearId(assignment: any, academicYears: any[]): string | null {
  const year = academicYears.find((item) =>
    (assignment.academicYearId && clean(item.id) === clean(assignment.academicYearId)) ||
    (!assignment.academicYearId && normalized(item.academicYearCode) === normalized(assignment.academicYear)),
  );
  return year ? clean(year.id) : null;
}

function rosterForAssignment(raw: TeacherDashboardRawSnapshot, assignment: any): string[] | null {
  const { enrollments, academicYears } = raw;
  const yearId = assignmentYearId(assignment, academicYears);
  if (!yearId) return null;
  const rows = enrollments.filter((row) =>
    clean(row.school_academic_year_id) === yearId &&
    normalized(row.class_name) === normalized(assignment.className) &&
    normalized(row.section_name) === normalized(assignment.sectionName) &&
    clean(row.status).toUpperCase() === "ACTIVE",
  );
  if (!rows.length) {
    if (raw.periodMode === "CURRENT_ACADEMIC_YEAR" && raw.legacyRosterUsed) {
      const legacyRows = raw.legacyStudents.filter((student) =>
        normalized(student.class_name) === normalized(assignment.className) &&
        normalized(student.section_name) === normalized(assignment.sectionName) &&
        ["active", "enabled"].includes(clean(student.account_status ?? "active").toLowerCase()),
      );
      const legacyIds = legacyRows.map((row) => clean(row.student_uuid)).filter(Boolean);
      return legacyIds.length ? Array.from(new Set(legacyIds)) : null;
    }
    return null;
  }
  const ids = rows.map((row) => clean(row.student_uuid)).filter(Boolean);
  if (new Set(ids).size !== ids.length) throw new Error(`Teacher Dashboard stopped: duplicate active student enrollment for ${assignment.className}/${assignment.sectionName}/${yearId}.`);
  return Array.from(new Set(ids));
}


function relativeTier<T>(
  rows: T[],
  valueOf: (row: T) => number,
  lowLabel: string,
  middleLabel: string,
  highLabel: string,
  reverse = false,
): Map<T, string> {
  const distinctValues = Array.from(new Set(rows.map(valueOf))).sort((a, b) => reverse ? b - a : a - b);
  const tierByValue = new Map<number, string>();
  distinctValues.forEach((value, index) => {
    const percentile = distinctValues.length <= 1 ? 0.5 : index / (distinctValues.length - 1);
    const label = percentile < 1 / 3 ? lowLabel : percentile > 2 / 3 ? highLabel : middleLabel;
    tierByValue.set(value, label);
  });
  return new Map(rows.map((row) => [row, tierByValue.get(valueOf(row)) ?? middleLabel]));
}

function plannerCountsByAssignment(raw: TeacherDashboardRawSnapshot): {
  counts: Map<string, { lessonPlans: number; worksheets: number; unitTests: number; examPapers: number }>;
  unattributed: number;
} {
  const counts = new Map<string, { lessonPlans: number; worksheets: number; unitTests: number; examPapers: number }>();
  let unattributed = 0;
  for (const record of raw.planners) {
    if (!record.submittedAt) continue;
    const submittedDate = indiaDateKey(record.submittedAt);
    const candidates = raw.assignments.filter((assignment) => {
      if (
        normalized(record.className) !== normalized(assignment.className) ||
        normalized(record.sectionName) !== normalized(assignment.sectionName) ||
        normalized(record.subjectName) !== normalized(assignment.subjectName)
      ) return false;
      const yearId = assignmentYearId(assignment, raw.academicYears);
      const year = raw.academicYears.find((item) => clean(item.id) === yearId);
      return Boolean(year && submittedDate >= year.startDate && submittedDate <= year.endDate);
    });
    // academic_planner_documents has no teacher_assignment_uuid. Never guess
    // when two historical assignment rows share the same class/section/subject
    // and year; keep the document in the teacher-wide card and disclose it as
    // unattributed instead of counting it twice.
    if (candidates.length !== 1) {
      unattributed += 1;
      continue;
    }
    const assignmentId = clean(candidates[0].id);
    const row = counts.get(assignmentId) ?? { lessonPlans: 0, worksheets: 0, unitTests: 0, examPapers: 0 };
    if (record.plannerType === "lesson") row.lessonPlans += 1;
    else if (record.plannerType === "worksheet") row.worksheets += 1;
    else if (record.plannerType === "unit_test") row.unitTests += 1;
    else if (record.plannerType === "exam_paper") row.examPapers += 1;
    counts.set(assignmentId, row);
  }
  return { counts, unattributed };
}

function assignmentMetrics(raw: TeacherDashboardRawSnapshot, assignment: any, plannerCounts: Map<string, { lessonPlans: number; worksheets: number; unitTests: number; examPapers: number }>): TeacherDashboardAssignmentRow {
  const assignmentUuid = clean(assignment.id);
  const logs = raw.logs.filter((log) => clean(log.teacher_assignment_uuid) === assignmentUuid);
  const roster = rosterForAssignment(raw, assignment);
  const doubts = raw.doubts.filter((doubt) => clean(doubt.teacher_assignment_uuid) === assignmentUuid);
  const lectureMetrics = roster === null ? [] : logs.map((log) => calculateLearningLectureMetrics({
    studentUuids: roster,
    feedback: raw.feedback.filter((row) => clean(row.daily_log_uuid) === clean(log.id)),
    getUnderstandingLevel: (row) => effectiveUnderstanding(row, doubts),
  }));
  const aggregate = aggregateLearningLectureMetrics(lectureMetrics);
  const resolved = doubts.filter(isDoubtResolved).length;
  const planners = plannerCounts.get(assignmentUuid) ?? { lessonPlans: 0, worksheets: 0, unitTests: 0, examPapers: 0 };
  const topicValues = logs.map((log) => log.topic_name);
  const subtopicValues = logs.flatMap((log) => Array.isArray(log.concepts_covered) ? log.concepts_covered : []);

  return {
    assignmentUuid,
    className: clean(assignment.className),
    sectionName: clean(assignment.sectionName),
    subjectName: clean(assignment.subjectName),
    teacherName: raw.teacherName,
    assignmentActive: assignment.isActive !== false,
    totalStudents: roster?.length ?? null,
    dailyLogs: logs.length,
    topicsTaught: uniqueCount(topicValues),
    subtopicsTaught: uniqueCount(subtopicValues),
    responseRate: roster === null ? null : aggregate.responseRate,
    understandingRate: roster === null ? null : aggregate.understandingRate,
    partialUnderstandingRate: roster === null ? null : aggregate.partialRate,
    didntUnderstandRate: roster === null ? null : aggregate.didntUnderstandRate,
    doubtRate: roster === null ? null : calculateLearningDoubtRate(
      aggregate.partialStudentObservations,
      aggregate.didntUnderstandStudentObservations,
      aggregate.eligibleStudentObservations,
    ),
    doubtsRaised: raw.doubtsAvailable ? doubts.length : null,
    doubtsResolved: raw.doubtsAvailable ? resolved : null,
    activeDoubts: raw.doubtsAvailable ? Math.max(0, doubts.length - resolved) : null,
    doubtClosureRate: raw.doubtsAvailable ? calculateDoubtClosureRate(doubts) : null,
    classHealthPercentage: roster === null ? null : aggregate.classHealthPercentage,
    lessonPlans: raw.plannersAvailable ? planners.lessonPlans : null,
    worksheets: raw.plannersAvailable ? planners.worksheets : null,
    unitTests: raw.plannersAvailable ? planners.unitTests : null,
    examPapers: raw.plannersAvailable ? planners.examPapers : null,
    eligibleStudentObservations: roster === null ? null : aggregate.eligibleStudentObservations,
    responseStudentObservations: roster === null ? null : aggregate.responseStudentObservations,
    completeStudentObservations: roster === null ? null : aggregate.completeStudentObservations,
    partialStudentObservations: roster === null ? null : aggregate.partialStudentObservations,
    didntUnderstandStudentObservations: roster === null ? null : aggregate.didntUnderstandStudentObservations,
  };
}

function chapterRows(raw: TeacherDashboardRawSnapshot, assignment: any): TeacherDashboardChapterRow[] {
  const assignmentUuid = clean(assignment.id);
  const logs = raw.logs.filter((log) => clean(log.teacher_assignment_uuid) === assignmentUuid);
  const roster = rosterForAssignment(raw, assignment);
  const doubts = raw.doubts.filter((doubt) => clean(doubt.teacher_assignment_uuid) === assignmentUuid);
  const groups = new Map<string, any[]>();
  logs.forEach((log) => {
    const name = chapterName(log);
    const key = normalized(name);
    const group = groups.get(key) ?? [];
    group.push(log);
    groups.set(key, group);
  });

  const rows = Array.from(groups.entries()).map(([, chapterLogs]) => {
    const chapterLogIds = new Set(chapterLogs.map((log) => clean(log.id)));
    const chapterDoubts = doubts.filter((doubt) => chapterLogIds.has(clean(doubt.daily_log_uuid)));
    const metrics = roster === null ? [] : chapterLogs.map((log) => calculateLearningLectureMetrics({
      studentUuids: roster,
      feedback: raw.feedback.filter((row) => clean(row.daily_log_uuid) === clean(log.id)),
      getUnderstandingLevel: (row) => effectiveUnderstanding(row, chapterDoubts),
    }));
    const aggregate = aggregateLearningLectureMetrics(metrics);
    const resolved = chapterDoubts.filter(isDoubtResolved).length;
    return {
      chapterName: chapterName(chapterLogs[0]),
      topicsTaught: uniqueCount(chapterLogs.map((log) => log.topic_name)),
      subtopicsTaught: uniqueCount(chapterLogs.flatMap((log) => Array.isArray(log.concepts_covered) ? log.concepts_covered : [])),
      understandingRate: roster === null ? null : aggregate.understandingRate,
      difficulty: "Medium" as "Low" | "Medium" | "High",
      doubts: raw.doubtsAvailable ? chapterDoubts.length : null,
      doubtsResolved: raw.doubtsAvailable ? resolved : null,
      activeDoubts: raw.doubtsAvailable ? Math.max(0, chapterDoubts.length - resolved) : null,
      doubtClosureRate: raw.doubtsAvailable ? calculateDoubtClosureRate(chapterDoubts) : null,
    };
  });
  const difficulty = roster !== null
    ? relativeTier(rows, (row) => row.understandingRate ?? 0, "High", "Medium", "Low")
    : new Map<any, string>();
  return rows.map((row) => ({
    chapterName: row.chapterName,
    topicsTaught: row.topicsTaught,
    subtopicsTaught: row.subtopicsTaught,
    understandingRate: row.understandingRate,
    difficulty: roster === null ? "Unavailable" as const : (difficulty.get(row) ?? "Medium") as "Low" | "Medium" | "High",
    doubtsRaised: row.doubts,
    doubtsResolved: row.doubtsResolved,
    activeDoubts: row.activeDoubts,
    doubtClosureRate: row.doubtClosureRate,
  })).sort((a, b) => normalized(a.chapterName).localeCompare(normalized(b.chapterName)));
}

function buildTopicHistory(raw: TeacherDashboardRawSnapshot): {
  topics: TeacherDashboardTopicHistoryRow[];
  subtopics: TeacherDashboardSubtopicHistoryRow[];
} {
  const topics: TeacherDashboardTopicHistoryRow[] = [];
  const subtopics: TeacherDashboardSubtopicHistoryRow[] = [];
  for (const log of raw.logs) {
    const base = {
      assignmentUuid: clean(log.teacher_assignment_uuid),
      chapterName: chapterName(log),
      date: clean(log.log_date),
      dailyLogUuid: clean(log.id),
    };
    const topicName = clean(log.topic_name);
    if (topicName) topics.push({ ...base, topicName });
    const concepts = Array.isArray(log.concepts_covered) ? log.concepts_covered : [];
    for (const value of concepts) {
      const subtopicName = clean(value);
      if (subtopicName) subtopics.push({ ...base, topicName, subtopicName });
    }
  }
  topics.sort((a, b) => b.date.localeCompare(a.date) || a.chapterName.localeCompare(b.chapterName));
  subtopics.sort((a, b) => b.date.localeCompare(a.date) || a.chapterName.localeCompare(b.chapterName));
  return { topics, subtopics };
}

export function buildTeacherDashboardSnapshot(rawInput: TeacherDashboardRawSnapshot, filters?: TeacherDashboardDataFilters): TeacherDashboardSnapshot {
  const assignmentIds = filters?.assignmentUuid ? new Set([filters.assignmentUuid]) : null;
  const inRange = (value: unknown) => {
    const date = indiaDateKey(value);
    return Boolean(date && (!filters?.startDate || date >= filters.startDate) && (!filters?.endDate || date <= filters.endDate));
  };
  const logs = rawInput.logs.filter((row) => inRange(row.log_date) && (!assignmentIds || assignmentIds.has(clean(row.teacher_assignment_uuid))));
  const logIds = new Set(logs.map((row) => clean(row.id)));
  const filteredPlanners = rawInput.planners.filter((row) => inRange(row.submittedAt) &&
    (!assignmentIds || rawInput.assignments.some((assignment) =>
      assignmentIds.has(clean(assignment.id)) &&
      normalized(assignment.className) === normalized(row.className) &&
      normalized(assignment.sectionName) === normalized(row.sectionName) &&
      normalized(assignment.subjectName) === normalized(row.subjectName)
    )));
  // Preserve the complete assignment universe for planner ambiguity checks.
  const plannerAttribution = plannerCountsByAssignment({ ...rawInput, planners: filteredPlanners });
  const raw: TeacherDashboardRawSnapshot = {
    ...rawInput,
    assignments: rawInput.assignments.filter((row) => !assignmentIds || assignmentIds.has(clean(row.id))),
    logs,
    feedback: rawInput.feedback.filter((row) => logIds.has(clean(row.daily_log_uuid))),
    doubts: rawInput.doubts.filter((row) => inRange(row.log_date || row.created_at) && (!assignmentIds || assignmentIds.has(clean(row.teacher_assignment_uuid)))),
    planners: filteredPlanners,
  };
  const assignments = raw.assignments.map((assignment) => assignmentMetrics(raw, assignment, plannerAttribution.counts));
  const assignmentRowIds = new Set(assignments.map((row) => row.assignmentUuid));
  const scopedLogs = raw.logs.filter((log) => assignmentRowIds.has(clean(log.teacher_assignment_uuid)));
  const scopedDoubts = raw.doubts.filter((doubt) => assignmentRowIds.has(clean(doubt.teacher_assignment_uuid)));
  const scopedPlanners = raw.planners.filter((row) => Boolean(row.submittedAt));
  const history = buildTopicHistory({ ...raw, logs: scopedLogs });
  const assignmentRosters = raw.assignments.map((assignment) =>
    rosterForAssignment(raw, assignment),
  );
  const allRostersKnown = assignmentRosters.every((roster) => roster !== null);
  const uniqueStudents = new Set(assignmentRosters.flatMap((roster) => roster ?? []));
  const chaptersByAssignment: Record<string, TeacherDashboardChapterRow[]> = {};
  const unassignedChapterDoubtsByAssignment: Record<string, number> = {};
  raw.assignments.forEach((assignment) => {
    const assignmentId = clean(assignment.id);
    chaptersByAssignment[assignmentId] = chapterRows(raw, assignment);
    const assignmentLogs = raw.logs.filter((log) => clean(log.teacher_assignment_uuid) === assignmentId);
    const linkedLogIds = new Set(assignmentLogs.map((log) => clean(log.id)).filter(Boolean));
    const assignmentDoubts = raw.doubts.filter((doubt) => clean(doubt.teacher_assignment_uuid) === assignmentId);
    unassignedChapterDoubtsByAssignment[assignmentId] = raw.doubtsAvailable ? assignmentDoubts.filter((doubt) => {
      const logId = clean(doubt.daily_log_uuid);
      return !logId || !linkedLogIds.has(logId);
    }).length : null;
  });
  const resolved = scopedDoubts.filter(isDoubtResolved).length;
  const countPlanner = (type: string) => scopedPlanners.filter((row) => row.plannerType === type).length;
  const academicYear = raw.academicYear;
  const warnings = [...raw.sourceStatus.warnings];
  const unknownRosterCount = assignmentRosters.filter((roster) => roster === null).length;
  if (unknownRosterCount > 0) warnings.push(`${unknownRosterCount} historical assignment(s) have no verified year-linked roster; their student and learning metrics are unavailable.`);
  if (plannerAttribution.unattributed > 0) warnings.push(`${plannerAttribution.unattributed} submitted planner document(s) could not be assigned to exactly one historical assignment and are counted only in teacher-wide cards.`);

  return {
    teacherUuid: raw.teacherUuid,
    teacherName: raw.teacherName,
    schoolUuid: raw.schoolUuid,
    periodMode: raw.periodMode,
    academicYearId: raw.periodMode === "CURRENT_ACADEMIC_YEAR" ? academicYear?.id ?? null : null,
    academicYearCode: raw.periodMode === "CURRENT_ACADEMIC_YEAR" ? academicYear?.academicYearCode ?? null : null,
    periodStartDate: raw.periodMode === "CURRENT_ACADEMIC_YEAR" ? academicYear?.startDate ?? null : null,
    periodEndDate: raw.periodMode === "CURRENT_ACADEMIC_YEAR" ? academicYear?.endDate ?? null : null,
    cards: {
      uniqueStudents: allRostersKnown ? uniqueStudents.size : null,
      dailyLogs: scopedLogs.length,
      activeDoubts: raw.doubtsAvailable ? Math.max(0, scopedDoubts.length - resolved) : null,
      doubtClosureRate: raw.doubtsAvailable ? calculateDoubtClosureRate(scopedDoubts) : null,
      topicsTaught: uniqueCount(scopedLogs.map((log) => log.topic_name)),
      subtopicsTaught: uniqueCount(scopedLogs.flatMap((log) => Array.isArray(log.concepts_covered) ? log.concepts_covered : [])),
      lessonPlans: raw.plannersAvailable ? countPlanner("lesson") : null,
      worksheets: raw.plannersAvailable ? countPlanner("worksheet") : null,
      unitTests: raw.plannersAvailable ? countPlanner("unit_test") : null,
      examPapers: raw.plannersAvailable ? countPlanner("exam_paper") : null,
    },
    assignments,
    availableAssignments: rawInput.assignments.map((assignment) => ({
      assignmentUuid: clean(assignment.id),
      className: clean(assignment.className),
      sectionName: clean(assignment.sectionName),
      subjectName: clean(assignment.subjectName),
    })),
    topicHistory: history.topics,
    subtopicHistory: history.subtopics,
    chaptersByAssignment,
    unassignedChapterDoubtsByAssignment,
    unattributedPlannerDocuments: plannerAttribution.unattributed,
    sourceStatus: { ...raw.sourceStatus, warnings },
    generatedAt: new Date().toISOString(),
  };
}
