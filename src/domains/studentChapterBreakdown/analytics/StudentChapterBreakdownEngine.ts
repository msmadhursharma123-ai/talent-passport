import {
  calculateStudentLearningHealthPercentage,
  isDoubtResolved,
  calculateDoubtClosureRateFromCounts,
  latestFeedbackByStudent,
  isLearningUnderstandingLevel,
} from "../../learningAnalytics/canonical/LearningAnalyticsCanonicalService";
import type { StudentChapterBreakdownRow } from "../types/StudentChapterBreakdownModels";

const clean = (value: unknown) => String(value ?? "").trim();
const normalized = (value: unknown) => clean(value).toLowerCase().replace(/\s+/g, " ");

function chapterName(log: any): string {
  return clean(log?.chapter_name).replace(/^__TP_MANUAL_CHAPTER__:/, "").trim() || "Chapter not recorded";
}

function uniqueLabels(values: unknown[]): number {
  return new Set(values.map(normalized).filter(Boolean)).size;
}

export function buildStudentChapterBreakdown(input: {
  logs: any[];
  feedback: any[];
  doubts: any[];
  activeCanonicalDoubts: any[];
}): StudentChapterBreakdownRow[] {
  const logs = input.logs ?? [];
  const feedback = input.feedback ?? [];
  const doubts = input.doubts ?? [];
  const active = input.activeCanonicalDoubts ?? [];
  const feedbackByLog = new Map<string, any[]>();
  for (const row of feedback) {
    const logId = clean(row.daily_log_uuid);
    if (!logId) continue;
    const list = feedbackByLog.get(logId) ?? [];
    list.push(row);
    feedbackByLog.set(logId, list);
  }

  // The published log's assignment is the authoritative scope. This means
  // logs without student feedback still contribute to taught-topic totals,
  // while personal understanding remains null until the student responds.
  const groups = new Map<string, any[]>();
  for (const log of logs) {
    const assignment = log._assignment;
    const assignmentUuid = clean(log.teacher_assignment_uuid);
    const yearId = "CURRENT_ACTIVE_ASSIGNMENT";
    if (!assignment || !assignmentUuid || !yearId) continue;
    const chapter = normalized(chapterName(log));
    const key = [
      assignmentUuid,
      yearId,
      normalized(assignment.subject_name),
      normalized(assignment.class_name),
      normalized(assignment.section_name),
      chapter,
    ].join("|");
    const list = groups.get(key) ?? [];
    list.push(log);
    groups.set(key, list);
  }

  return Array.from(groups.entries()).map(([rowKey, chapterLogs]) => {
    const first = chapterLogs[0];
    const assignment = first._assignment;
    const logIds = new Set(chapterLogs.map((row) => clean(row.id)).filter(Boolean));
    const latestPerLecture = Array.from(feedbackByLog.entries())
      .filter(([logId]) => logIds.has(logId))
      .flatMap(([, rows]) => latestFeedbackByStudent(rows));

    const uniqueDoubts = new Map<string, any>();
    for (const doubt of doubts) {
      if (!logIds.has(clean(doubt.daily_log_uuid))) continue;
      const id = clean(doubt.id);
      const key = id || [
        clean(doubt.student_uuid),
        clean(doubt.daily_log_uuid),
        normalized(doubt.previous_difficult_concept ?? doubt.doubt_concept ?? doubt.previous_topic_name),
      ].join("|");
      if (key) uniqueDoubts.set(key, doubt);
    }

    const resolved = Array.from(uniqueDoubts.values()).filter(isDoubtResolved).length;
    const representedIds = new Set(Array.from(uniqueDoubts.values()).map((row) => clean(row.id)).filter(Boolean));
    const additionalActive = new Map<string, any>();
    for (const row of active.filter((item) => logIds.has(clean(item.dailyLogUuid)))) {
      const sourceIds = [clean(row.pendingDoubtId), clean(row.liveRowId)].filter(Boolean);
      if (sourceIds.some((id) => representedIds.has(id))) continue;
      const logId = clean(row.dailyLogUuid);
      const concept = normalized(row.conceptName);
      const represented = Array.from(uniqueDoubts.values()).some((doubt) =>
        clean(doubt.daily_log_uuid) === logId &&
        normalized(doubt.previous_difficult_concept ?? doubt.doubt_concept ?? doubt.previous_topic_name) === concept,
      );
      if (represented) continue;
      const key = sourceIds[0] || clean(row.id) || `${logId}|${concept}`;
      if (key) additionalActive.set(key, row);
    }

    const raised = uniqueDoubts.size + additionalActive.size;
    const resolvedCount = Math.min(raised, resolved);
    const levels = latestPerLecture
      .map((row) => row.understanding_level)
      .filter(isLearningUnderstandingLevel);
    const hasPersonalFeedback = levels.length > 0;
    const topicCount = uniqueLabels(chapterLogs.map((row) => row.topic_name));
    const subtopicCount = uniqueLabels(chapterLogs.flatMap((row) =>
      Array.isArray(row.concepts_covered) ? row.concepts_covered : [],
    ));
    const yearId = clean(first._academicYearId);

    return {
      chapterName: chapterName(first),
      subjectName: clean(assignment.subject_name) || "Subject not recorded",
      className: clean(assignment.class_name) || "Class not recorded",
      sectionName: clean(assignment.section_name) || "Section not recorded",
      academicYearId: yearId,
      academicYearLabel: "Current active classroom",
      assignmentUuid: clean(assignment.id),
      rowKey,
      topicsTaught: topicCount,
      subtopicsTaught: subtopicCount,
      understandingRate: hasPersonalFeedback ? calculateStudentLearningHealthPercentage(levels) : null,
      doubtsRaised: raised,
      doubtsResolved: resolvedCount,
      activeDoubts: Math.max(0, raised - resolvedCount),
      doubtClosureRate: calculateDoubtClosureRateFromCounts(raised, resolvedCount),
    };
  }).sort((a, b) =>
    a.className.localeCompare(b.className) ||
    a.sectionName.localeCompare(b.sectionName) ||
    a.subjectName.localeCompare(b.subjectName) ||
    a.academicYearLabel.localeCompare(b.academicYearLabel) ||
    a.chapterName.localeCompare(b.chapterName),
  );
}
