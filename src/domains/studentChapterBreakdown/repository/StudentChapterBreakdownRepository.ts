import { getSupabaseClient } from "../../../supabaseClient";
import { requireIdentity } from "../../../services/identityService";
import { getStudentDailyLectureLogs } from "../../../data/studentGrowthPlanRepository";
import {
  getStudentLiveDoubtRows,
  mergeFeedbackUnderstandingLevels,
  mergePendingDoubtsWithLiveLedgerForReportingPeriod,
} from "../../liveDoubtIntelligence/repository/LiveDoubtReconciliationRepository";
import { getCanonicalExamPreparationRows } from "../../examPreparationIntelligence/canonical/ExamPreparationCanonicalService";
import { isExamPreparationDateInRange } from "../../examPreparationIntelligence/canonical/ExamPreparationDate";
import type { StudentChapterBreakdownFilters } from "../types/StudentChapterBreakdownModels";
import { buildStudentChapterBreakdown } from "../analytics/StudentChapterBreakdownEngine";

const clean = (value: unknown) => String(value ?? "").trim();
const normalize = (value: unknown) => clean(value).toLowerCase().replace(/\s+/g, " ");
const chunks = <T,>(items: T[], size = 100): T[][] => {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
};
const subjectMatches = (actual: unknown, requested: string) =>
  !requested || ["all subjects", "all_subjects"].includes(normalize(requested)) || normalize(actual) === normalize(requested);

/**
 * Student-only chapter report.
 * Classroom scope deliberately reuses the existing Student Growth Plan read path:
 * authenticated student identity -> own student profile -> active
 * assignments for that current class/section -> teacher_daily_logs.
 * No school-wide enrollment query, academic-year resolver, or profile-history
 * inference is introduced. This is current-classroom reporting, not a historical
 * enrollment ledger. Teaching rows exist independently of feedback rows.
 */
export async function getStudentChapterBreakdown(filters: StudentChapterBreakdownFilters) {
  const identity = requireIdentity();
  const studentUuid = clean(identity.studentUuid);
  const schoolUuid = clean(identity.schoolUuid);
  if (!studentUuid || !schoolUuid) throw new Error("Student identity is required for chapter breakdown.");
  const supabase = getSupabaseClient() as any;
  if (!supabase) throw new Error("Supabase is not configured.");

  // This is the same established student assignment/log path used by the
  // Student Portal; it returns only active current-class assignments.
  const sourceLogs = await getStudentDailyLectureLogs(true, { strict: true });
  const logs = (sourceLogs ?? []).filter((log: any) =>
    clean(log.teacher_assignment_uuid) &&
    clean(log.school_uuid) === schoolUuid &&
    subjectMatches(log.subject_name, filters.subjectName) &&
    isExamPreparationDateInRange(log.log_date, filters.startDate, filters.endDateExclusive),
  );
  if (!logs.length) return { rows: [], generatedAt: new Date().toISOString() };

  const assignmentById = new Map<string, any>();
  for (const log of logs) {
    const id = clean(log.teacher_assignment_uuid);
    const prior = assignmentById.get(id);
    const current = {
      id,
      school_uuid: clean(log.school_uuid),
      teacher_uuid: clean(log.teacher_uuid),
      class_name: clean(log.class_name),
      section_name: clean(log.section_name),
      subject_name: clean(log.subject_name),
    };
    if (prior && (normalize(prior.class_name) !== normalize(current.class_name) ||
      normalize(prior.section_name) !== normalize(current.section_name) ||
      normalize(prior.subject_name) !== normalize(current.subject_name) || prior.school_uuid !== current.school_uuid)) {
      throw new Error("Chapter breakdown stopped: one assignment returned conflicting classroom metadata.");
    }
    assignmentById.set(id, current);
  }

  const logIds = Array.from(new Set(logs.map((row: any) => clean(row.id)).filter(Boolean)));
  const assignmentIds = Array.from(assignmentById.keys());
  const feedback: any[] = [];
  for (const batch of chunks(logIds)) {
    const { data, error } = await supabase.from("student_daily_feedback")
      .select("id,daily_log_uuid,student_uuid,submitted_at,school_uuid,academic_year_id,class_name,section_name,subject_name,topic_name,understanding_level,concepts_not_understood,has_doubt")
      .eq("student_uuid", studentUuid).eq("school_uuid", schoolUuid)
      .in("daily_log_uuid", batch).order("submitted_at", { ascending: true }).order("id", { ascending: true });
    if (error) throw new Error(`Student chapter feedback could not be loaded: ${error.message}`);
    for (const row of data ?? []) {
      if (clean(row.student_uuid) !== studentUuid || clean(row.school_uuid) !== schoolUuid || !logIds.includes(clean(row.daily_log_uuid))) {
        throw new Error("Chapter breakdown stopped: feedback returned outside the authenticated student's lesson scope.");
      }
      const log = logs.find((item: any) => clean(item.id) === clean(row.daily_log_uuid));
      const assignment = assignmentById.get(clean(log?.teacher_assignment_uuid));
      const feedbackConflicts = Boolean(assignment && (
        (clean(row.class_name) && normalize(row.class_name) !== normalize(assignment.class_name)) ||
        (clean(row.section_name) && normalize(row.section_name) !== normalize(assignment.section_name)) ||
        (clean(row.subject_name) && normalize(row.subject_name) !== normalize(assignment.subject_name))
      ));
      if (feedbackConflicts) {
        throw new Error("Chapter breakdown stopped: feedback metadata conflicts with its published lesson assignment.");
      }
      feedback.push(row);
    }
  }

  let liveRows: any[];
  try { liveRows = await getStudentLiveDoubtRows(true); }
  catch (error) {
    console.error("STUDENT CHAPTER BREAKDOWN LIVE READ FAILED", error);
    throw new Error("Live learning status could not be verified. Refresh before relying on chapter doubt counts.");
  }
  const effectiveFeedback = mergeFeedbackUnderstandingLevels(feedback, liveRows);

  const pendingDoubts: any[] = [];
  for (const batch of chunks(assignmentIds)) {
    const { data, error } = await supabase.from("pending_teacher_doubts")
      .select("id,student_uuid,teacher_assignment_uuid,daily_log_uuid,status,student_response,subject_name,previous_topic_name,previous_difficult_concept,log_date,doubt_resolved,revision_checked_at,created_at")
      .eq("student_uuid", studentUuid).in("teacher_assignment_uuid", batch)
      .order("log_date", { ascending: true }).order("id", { ascending: true });
    if (error) throw new Error(`Student chapter doubts could not be loaded: ${error.message}`);
    pendingDoubts.push(...(data ?? []));
  }

  const canonicalRows = await getCanonicalExamPreparationRows({
    scope: "student", studentUuid, subjectName: filters.subjectName,
    startDate: filters.startDate, endDateExclusive: filters.endDateExclusive,
  });
  const allowedLogIds = new Set(logIds);
  const activeCanonical = canonicalRows.filter((row) => allowedLogIds.has(clean(row.dailyLogUuid)) && subjectMatches(row.subjectName, filters.subjectName));
  const scopedDoubts = mergePendingDoubtsWithLiveLedgerForReportingPeriod(
    pendingDoubts, liveRows, { startDate: filters.startDate, endDateExclusive: filters.endDateExclusive },
  ).filter((row: any) => allowedLogIds.has(clean(row.daily_log_uuid)) && clean(row.student_uuid) === studentUuid);

  const enrichedLogs = logs.map((log: any) => ({
    ...log,
    _assignment: assignmentById.get(clean(log.teacher_assignment_uuid)),
    _academicYearId: "CURRENT_ACTIVE_ASSIGNMENT",
    _academicYearLabel: "Current active classroom",
  }));
  return {
    rows: buildStudentChapterBreakdown({
      logs: enrichedLogs,
      feedback: effectiveFeedback.filter((row) => allowedLogIds.has(clean(row.daily_log_uuid))),
      doubts: scopedDoubts,
      activeCanonicalDoubts: activeCanonical,
    }),
    generatedAt: new Date().toISOString(),
  };
}
