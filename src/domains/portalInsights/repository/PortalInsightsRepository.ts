import { getSupabaseClient } from "../../../supabaseClient";
import { requireIdentity, requireTeacherIdentity, requireSchoolIdentity } from "../../../services/identityService";
import { buildStudentChapterBreakdown } from "../../studentChapterBreakdown/analytics/StudentChapterBreakdownEngine";
import { isExamPreparationDateInRange } from "../../examPreparationIntelligence/canonical/ExamPreparationDate";
import { getStudentLiveDoubtRows, filterLiveRowsForCurrentState, mergeFeedbackUnderstandingLevels, mergePendingDoubtsWithLiveLedgerForReportingPeriod } from "../../liveDoubtIntelligence/repository/LiveDoubtReconciliationRepository";
import { getCanonicalExamPreparationRows } from "../../examPreparationIntelligence/canonical/ExamPreparationCanonicalService";
import { getLiveDoubtsForSchool } from "../../liveDoubtIntelligence/repository/LiveDoubtReconciliationRepository";
import { loadTeacherDashboardRawSnapshot } from "../../teacherDashboard/repository/TeacherDashboardRepository";
import { buildTeacherDashboardSnapshot } from "../../teacherDashboard/analytics/TeacherDashboardEngine";
import { buildSchoolIntelligenceSnapshot } from "../../schoolIntelligence/analytics/SchoolIntelligenceEngine";
import type { SchoolIntelligenceRawData } from "../../schoolIntelligence/repository/SchoolIntelligenceRepository";
import { readPaged, type ReadBudget } from "../../learningEvidenceEngine/repository/BoundedRead";
import { assertSchoolScope } from "../../learningEvidenceEngine/repository/ScopeGuard";
import { validateCurrentYearAssignments } from "../../learningEvidenceEngine/repository/CurrentYearAssignments";
import { resolveCurrentAcademicYear } from "../../learningEvidenceEngine/repository/CurrentAcademicYearGuard";
import { buildVerifiedEnrollmentRoster } from "../../learningEvidenceEngine/repository/EnrollmentRoster";
import type { SchoolAcademicYear } from "../../academicYear/models/AcademicYearModels";
import { buildFeedbackRecord, latestInsightFeedbackByLesson, buildSchoolInsightsModel, buildStudentInsightsModel, buildTeacherInsightsModel, buildInsightSubjectOptions, firstNonEmptyInsightLabel, insightTupleKey, insightClassroomKey, insightSubjectKey, safeInsightPercent } from "../analytics/PortalInsightsEngine";
import type { InsightAssignmentRecord, InsightClassroomRecord, InsightFeedbackRecord, InsightTrendPoint, PortalInsightsModel } from "../types/PortalInsightsTypes";


export interface InsightDateFilters { startDate: string; endDate: string; }
export interface StudentInsightFilters extends InsightDateFilters { subjectName: string; }
export interface TeacherInsightFilters extends InsightDateFilters { assignmentUuid: string | null; periodMode?: "CURRENT_ACADEMIC_YEAR" | "ALL_TIME"; }
export interface SchoolInsightFilters extends InsightDateFilters { classKeys: string[]; subjectName: string; teacherUuid: string; }

const clean = (value: unknown) => String(value ?? "").trim();
const norm = (value: unknown) => clean(value).toLocaleLowerCase("en").replace(/\s+/g, " ");
const chunks = <T,>(rows: T[], size = 100) => { const out: T[][] = []; for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size)); return out; };
function indiaToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function shiftDate(date: string, days: number): string { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }
function validDate(value: unknown): string { const raw = clean(value); if (!raw) return ""; if (/^\d{4}-\d{2}-\d{2}/.test(raw)) { const part = raw.slice(0, 10); const check = new Date(`${part}T00:00:00Z`); if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0,10) !== part) return ""; if (raw.length === 10) return part; } const d = new Date(raw); if (!Number.isFinite(d.getTime())) return ""; const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d); const get = (t:string) => parts.find((p) => p.type === t)?.value ?? ""; return `${get("year")}-${get("month")}-${get("day")}`; }
function chapter(value: unknown): string { return clean(value).replace(/^__TP_MANUAL_CHAPTER__:/, "").trim() || "Chapter not recorded"; }

function makeFeedbackRows(args: { feedback: any[]; logs: any[]; assignments: Map<string, any>; studentNames?: Map<string, string>; allowedStudentUuids?: Map<string, Set<string>> }): InsightFeedbackRecord[] {
  const logById = new Map<string, any>();
  for (const row of args.logs) {
    const id = clean(row.id); if (!id) continue;
    const prior = logById.get(id);
    if (prior && (clean(prior.teacher_assignment_uuid) !== clean(row.teacher_assignment_uuid) || validDate(prior.log_date) !== validDate(row.log_date) || norm(prior.chapter_name) !== norm(row.chapter_name) || norm(prior.topic_name) !== norm(row.topic_name))) throw new Error("A lesson record contains conflicting class, date or topic details. This report has stopped rather than combine mismatched learning records.");
    logById.set(id, row);
  }
  const output: InsightFeedbackRecord[] = [];
  const seen = new Set<string>();
  for (const row of latestInsightFeedbackByLesson(args.feedback)) {
    const log = logById.get(clean(row.daily_log_uuid));
    if (!log) continue;
    const assignmentId = clean(log.teacher_assignment_uuid);
    const assignment = args.assignments.get(assignmentId);
    if (!assignment) continue;
    const studentUuid = clean(row.student_uuid);
    if (!studentUuid) continue;
    const roster = args.allowedStudentUuids?.get(assignmentId);
    if (roster && !roster.has(studentUuid)) continue;
    if (clean(row.school_uuid) && clean(assignment.school_uuid) && clean(row.school_uuid) !== clean(assignment.school_uuid)) continue;
    const id = clean(row.id);
    const dedupeKey = id || insightTupleKey([clean(row.daily_log_uuid), studentUuid, clean(row.submitted_at)]);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    output.push(buildFeedbackRecord({
      id: dedupeKey, dailyLogUuid: row.daily_log_uuid, studentUuid,
      studentName: args.studentNames?.get(studentUuid) ?? row.student_name ?? "Student",
      assignmentUuid: assignmentId, className: assignment.class_name, sectionName: assignment.section_name,
      subjectName: assignment.subject_name, chapterName: chapter(log.chapter_name), topicName: firstNonEmptyInsightLabel(log.topic_name, row.topic_name),
      date: log.log_date, understandingLevel: row.understanding_level,
      difficultSubtopics: row.concepts_not_understood, note: row.additional_note,
    }));
  }
  return output;
}

export async function loadStudentPortalInsights(filters?: StudentInsightFilters): Promise<PortalInsightsModel> {
  const identity = requireIdentity();
  const studentUuid = clean(identity.studentUuid);
  const schoolUuid = clean(identity.schoolUuid);
  if (!studentUuid || !schoolUuid) throw new Error("Your student account could not be verified. Please sign in again.");
  const supabase = getSupabaseClient() as any;
  if (!supabase) throw new Error("Learning records are temporarily unavailable.");
  const today = indiaToday();
  const start = filters?.startDate || shiftDate(today, -29);
  const selectedEnd = filters?.endDate || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(selectedEnd) || start > selectedEnd) throw new Error("The selected Student Exam Preparation date range is invalid.");
  const endExclusive = shiftDate(selectedEnd, 1);
  const subjectFilter = clean(filters?.subjectName || "ALL_SUBJECTS");
  const budget: ReadBudget = { totalRows: 0 };

  // Match the established Student Portal assignment scope, but page every read
  // here. getStudentDailyLectureLogs is a shared legacy reader with a single
  // unpaged query; using it directly can silently cap a high-activity student.
  const { data: studentProfile, error: studentProfileError } = await supabase.from("students_master")
    .select("student_uuid,school_uuid,school_name,class_name,section_name,student_name")
    .eq("student_uuid", studentUuid).single();
  if (studentProfileError || !studentProfile || clean(studentProfile.student_uuid) !== studentUuid || clean(studentProfile.school_uuid) !== schoolUuid) throw new Error("Your current student/classroom identity could not be verified. Please sign in again.");
  const currentClassName = clean(studentProfile.class_name);
  const currentSectionName = clean(studentProfile.section_name);
  const currentAssignments = currentClassName && currentSectionName ? await readPaged<any>(
    () => supabase.from("teacher_classroom_assignments")
      .select("id,teacher_uuid,school_uuid,academic_year,academic_year_id,is_active,class_name,section_name,subject_name")
      .eq("school_uuid", schoolUuid).eq("class_name", currentClassName).eq("section_name", currentSectionName)
      .eq("is_active", true).order("id", { ascending: true }),
    "student current-class active assignments", budget,
  ) : [];
  assertSchoolScope(currentAssignments, schoolUuid, "student current-class assignments");
  const scopedCurrentAssignments = subjectFilter === "ALL_SUBJECTS" || subjectFilter === "ALL" ? currentAssignments : currentAssignments.filter((row: any) => norm(row.subject_name) === norm(subjectFilter));
  const assignmentById = new Map<string, any>(scopedCurrentAssignments.map((row: any) => [clean(row.id), row]));
  const assignmentIds = Array.from(assignmentById.keys()).filter(Boolean);

  const logs: any[] = [];
  for (const batch of chunks(assignmentIds)) {
    const rows = await readPaged<any>(
      () => supabase.from("teacher_daily_logs")
        .select("id,teacher_assignment_uuid,chapter_name,topic_name,concepts_covered,page_from,page_to,homework_given,activity_conducted,teacher_notes,log_date,created_at,updated_at")
        .in("teacher_assignment_uuid", batch).gte("log_date", shiftDate(start, -1)).lt("log_date", shiftDate(endExclusive, 1))
        .order("log_date", { ascending: true }).order("id", { ascending: true }),
      "student current-class date-bounded lesson logs", budget,
    );
    for (const row of rows) {
      if (!isExamPreparationDateInRange(row.log_date, start, endExclusive)) continue;
      const assignment = assignmentById.get(clean(row.teacher_assignment_uuid));
      if (!assignment) throw new Error("A student lesson log returned outside the verified active assignment set.");
      logs.push({ ...row, school_uuid: schoolUuid, teacher_uuid: assignment.teacher_uuid,
        class_name: assignment.class_name, section_name: assignment.section_name, subject_name: assignment.subject_name });
    }
  }
  const logIds = Array.from(new Set(logs.map((row) => clean(row.id)).filter(Boolean)));
  const logIdSet = new Set(logIds);
  const logById = new Map(logs.map((row) => [clean(row.id), row]));
  const feedback: any[] = [];
  for (const batch of chunks(logIds)) {
    const rows = await readPaged<any>(
      () => supabase.from("student_daily_feedback")
        .select("id,daily_log_uuid,student_uuid,submitted_at,school_uuid,academic_year_id,class_name,section_name,subject_name,topic_name,understanding_level,concepts_not_understood,has_doubt,additional_note")
        .eq("student_uuid", studentUuid).eq("school_uuid", schoolUuid).in("daily_log_uuid", batch)
        .order("submitted_at", { ascending: true }).order("id", { ascending: true }),
      "student-scoped current-class feedback", budget,
    );
    assertSchoolScope(rows, schoolUuid, "student current-class feedback");
    for (const row of rows) {
      const dailyLogUuid = clean(row.daily_log_uuid);
      if (clean(row.student_uuid) !== studentUuid || !logIdSet.has(dailyLogUuid)) throw new Error("Learning feedback returned outside your own verified lesson records. The page has stopped to protect data privacy.");
      const log = logById.get(dailyLogUuid);
      const assignment = assignmentById.get(clean(log?.teacher_assignment_uuid));
      if (!assignment) throw new Error("Student feedback could not be matched to its verified lesson assignment.");
      if ((clean(row.class_name) && norm(row.class_name) !== norm(assignment.class_name)) ||
          (clean(row.section_name) && norm(row.section_name) !== norm(assignment.section_name)) ||
          (clean(row.subject_name) && norm(row.subject_name) !== norm(assignment.subject_name))) {
        throw new Error("Student feedback metadata conflicts with its published assignment. Student Insights stopped rather than combine mismatched records.");
      }
      feedback.push(row);
    }
  }

  const [liveRows, canonicalDoubts] = await Promise.all([
    getStudentLiveDoubtRows(true),
    getCanonicalExamPreparationRows({ scope: "student", studentUuid }),
  ]);
  const effectiveFeedback = mergeFeedbackUnderstandingLevels(feedback, liveRows);

  // Rebuild the protected Student Chapter Breakdown projection with its exact
  // existing engine, but supply complete bounded reads instead of the legacy
  // single-page lesson-log reader. Calculation logic remains untouched.
  const pendingDoubts: any[] = [];
  for (const batch of chunks(logIds)) {
    const rows = await readPaged<any>(
      () => supabase.from("pending_teacher_doubts")
        .select("id,student_uuid,teacher_assignment_uuid,daily_log_uuid,status,student_response,subject_name,previous_topic_name,previous_difficult_concept,log_date,doubt_resolved,revision_checked_at,created_at")
        .eq("student_uuid", studentUuid).in("daily_log_uuid", batch)
        .order("log_date", { ascending: true }).order("id", { ascending: true }),
      "student lesson-scoped pending doubts", budget,
    );
    for (const row of rows) {
      const log = logById.get(clean(row.daily_log_uuid));
      if (clean(row.student_uuid) !== studentUuid || !log || clean(row.teacher_assignment_uuid) !== clean(log.teacher_assignment_uuid)) throw new Error("Student pending-doubt history returned outside the verified student/assignment/lesson scope.");
      pendingDoubts.push(row);
    }
  }
  const activeCanonical = canonicalDoubts.filter((row) => logIdSet.has(clean(row.dailyLogUuid)) && isExamPreparationDateInRange(row.canonicalDate, start, endExclusive));
  for (const row of activeCanonical) {
    const log = logById.get(clean(row.dailyLogUuid));
    if (log && clean(row.teacherAssignmentUuid) && clean(row.teacherAssignmentUuid) !== clean(log.teacher_assignment_uuid)) throw new Error("Canonical chapter doubt assignment does not match its verified lesson log.");
  }
  const scopedDoubts = mergePendingDoubtsWithLiveLedgerForReportingPeriod(
    pendingDoubts, liveRows, { startDate: start, endDateExclusive: endExclusive },
  ).filter((row: any) => logIdSet.has(clean(row.daily_log_uuid)) && clean(row.student_uuid) === studentUuid);
  const enrichedLogs = logs.map((log) => ({
    ...log, _assignment: assignmentById.get(clean(log.teacher_assignment_uuid)),
    _academicYearId: "CURRENT_ACTIVE_ASSIGNMENT", _academicYearLabel: "Current active classroom",
  }));
  const chapterRows = buildStudentChapterBreakdown({
    logs: enrichedLogs,
    feedback: effectiveFeedback.filter((row) => logIdSet.has(clean(row.daily_log_uuid))),
    doubts: scopedDoubts,
    activeCanonicalDoubts: activeCanonical,
  });

  // Student canonical doubts intentionally span historical/inactive assignments.
  // Resolve original subject metadata by immutable assignment ID without forcing
  // those records into today's mutable class roster.
  const canonicalAssignmentIds = Array.from(new Set(canonicalDoubts.map((row) => clean(row.teacherAssignmentUuid)).filter(Boolean)));
  if (canonicalDoubts.some((row) => !clean(row.teacherAssignmentUuid))) throw new Error("An unresolved doubt is missing its assignment identity. Student Insights stopped rather than guess its subject or classroom.");
  const verifiedCanonicalAssignmentIds = new Set<string>();
  for (const batch of chunks(canonicalAssignmentIds)) {
    const rows = await readPaged<any>(
      () => supabase.from("teacher_classroom_assignments")
        .select("id,school_uuid,teacher_uuid,class_name,section_name,subject_name,is_active,academic_year,academic_year_id")
        .eq("school_uuid", schoolUuid).in("id", batch).order("id", { ascending: true }),
      "student historical canonical assignment metadata", budget,
    );
    assertSchoolScope(rows, schoolUuid, "student historical assignment metadata");
    for (const assignment of rows) {
      const id = clean(assignment.id);
      if (!id || !batch.includes(id)) throw new Error("A canonical unresolved doubt returned an assignment outside the authenticated school scope.");
      const prior = assignmentById.get(id);
      if (prior && (norm(prior.class_name) !== norm(assignment.class_name) || norm(prior.section_name) !== norm(assignment.section_name) || norm(prior.subject_name) !== norm(assignment.subject_name))) throw new Error("Assignment subject metadata differs between lesson logs and the verified assignment. Student Insights stopped rather than mix subject identities.");
      assignmentById.set(id, assignment);
      verifiedCanonicalAssignmentIds.add(id);
    }
  }
  const unresolvedAssignmentMetadata = new Set<string>();
  const canonicalDoubtsWithAssignmentSubject = canonicalDoubts.map((row) => {
    const assignmentId = clean(row.teacherAssignmentUuid);
    const assignment = assignmentById.get(assignmentId);
    if (!assignment || !verifiedCanonicalAssignmentIds.has(assignmentId)) {
      unresolvedAssignmentMetadata.add(assignmentId);
      return { ...row, subjectName: "" };
    }
    if (clean(row.className) && norm(row.className) !== norm(assignment.class_name)) throw new Error("A canonical unresolved doubt's class does not match its verified assignment.");
    if (clean(row.sectionName) && norm(row.sectionName) !== norm(assignment.section_name)) throw new Error("A canonical unresolved doubt's section does not match its verified assignment.");
    return { ...row, subjectName: clean(assignment.subject_name) };
  });
  const feedbackRecords = makeFeedbackRows({ feedback: effectiveFeedback, logs, assignments: assignmentById,
    studentNames: new Map([[studentUuid, clean(identity.studentName) || "You"]]),
    allowedStudentUuids: new Map(Array.from(assignmentById.keys()).map((id) => [id, new Set([studentUuid])])) });
  const chapterRowsWithAssignmentSubject = chapterRows.map((row: any) => ({
    ...row,
    // The protected Chapter Breakdown engine's "Subject not recorded" value is
    // display-only. Restore raw assignment provenance for Portal Insights keys.
    subjectName: assignmentById.get(clean(row.assignmentUuid))?.subject_name ?? "",
  }));
  const scopedFeedbackRecords = feedbackRecords.filter((row) => subjectFilter === "ALL_SUBJECTS" || subjectFilter === "ALL" || norm(row.subjectName) === norm(subjectFilter));
  const scopedCanonicalDoubts = canonicalDoubtsWithAssignmentSubject.filter((row: any) => isExamPreparationDateInRange(row.canonicalDate, start, endExclusive) && (subjectFilter === "ALL_SUBJECTS" || subjectFilter === "ALL" || norm(row.subjectName) === norm(subjectFilter)));
  const scopedChapterRows = chapterRowsWithAssignmentSubject.filter((row: any) => subjectFilter === "ALL_SUBJECTS" || subjectFilter === "ALL" || norm(row.subjectName) === norm(subjectFilter));
  const model = buildStudentInsightsModel({ asOfDate: selectedEnd, feedback: scopedFeedbackRecords, doubts: scopedCanonicalDoubts, chapters: scopedChapterRows });
  if (unresolvedAssignmentMetadata.size) model.warnings.push(`${unresolvedAssignmentMetadata.size} unresolved doubt assignment(s) no longer have a verifiable assignment record. Their subject is shown as unavailable rather than inferred.`);
  return model;
}

function assignmentYearId(assignment: any, years: any[]): string | null {
  const found = years.find((year) => (assignment.academicYearId && clean(year.id) === clean(assignment.academicYearId)) || (!assignment.academicYearId && norm(year.academicYearCode) === norm(assignment.academicYear)));
  return found ? clean(found.id) : null;
}
function teacherRosterByAssignment(raw: any): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  const assignmentYears = new Map<string, string>();
  for (const assignment of raw.assignments ?? []) {
    const assignmentId = clean(assignment.id);
    const yearId = assignmentYearId(assignment, raw.academicYears ?? []);
    if (!yearId) throw new Error("The current class-year connection could not be verified. Classroom insights have stopped rather than use an uncertain student list.");
    assignmentYears.set(assignmentId, yearId);
  }
  const yearIds = Array.from(new Set(assignmentYears.values()));
  for (const yearId of yearIds) {
    const yearRows = (raw.enrollments ?? []).filter((row: any) => clean(row.school_academic_year_id) === yearId);
    const assignments = (raw.assignments ?? []).filter((a: any) => assignmentYears.get(clean(a.id)) === yearId);
    let classroomRosters = new Map<string, Set<string>>();
    if (yearRows.length) {
      buildVerifiedEnrollmentRoster(yearRows, clean(raw.schoolUuid), yearId);
      // The canonical validator is used for provenance and duplicate checks;
      // build the Portal Insights lookup with tuple keys so class/section values
      // containing a delimiter cannot collide in this UI projection.
      for (const row of yearRows) {
        if (clean(row.status).toUpperCase() !== "ACTIVE") continue;
        const id = clean(row.student_uuid);
        const key = insightClassroomKey(row.class_name, row.section_name);
        const members = classroomRosters.get(key) ?? new Set<string>();
        members.add(id); classroomRosters.set(key, members);
      }
    } else if (raw.legacyRosterUsed) {
      const seen = new Set<string>();
      for (const row of raw.legacyStudents ?? []) {
        const id = clean(row.student_uuid); const className = clean(row.class_name); const sectionName = clean(row.section_name);
        const status = clean(row.account_status ?? "active").toLowerCase();
        if (clean(row.school_uuid) !== clean(raw.schoolUuid) || !id || !className || !sectionName || !["active", "enabled"].includes(status)) continue;
        if (seen.has(id)) throw new Error("The active student list contains duplicate student records. Classroom insights have stopped rather than miscount students.");
        seen.add(id);
        const key = insightClassroomKey(className, sectionName); const set = classroomRosters.get(key) ?? new Set<string>(); set.add(id); classroomRosters.set(key, set);
      }
      if (!seen.size) throw new Error("No usable active student list could be verified for this academic year.");
    } else {
      throw new Error("No verified student list could be found for the current academic year. Classroom insights have stopped rather than show misleading percentages.");
    }
    for (const assignment of assignments) {
      const key = insightClassroomKey(assignment.className, assignment.sectionName);
      const roster = classroomRosters.get(key);
      if (!roster?.size) throw new Error(`No active student list could be verified for Class ${clean(assignment.className)}/${clean(assignment.sectionName)} in the current academic year.`);
      result.set(clean(assignment.id), new Set(roster));
    }
  }
  return result;
}

export async function loadTeacherPortalInsights(academicYear: SchoolAcademicYear | null, filters?: TeacherInsightFilters): Promise<PortalInsightsModel> {
  const identity = requireTeacherIdentity();
  if (!identity?.teacherUuid || !identity?.schoolUuid) throw new Error("Your teacher account could not be verified. Please sign in again.");
  const allTime = filters?.periodMode === "ALL_TIME";
  if (!allTime && (!academicYear?.id || !academicYear.isCurrent)) throw new Error("Classroom Insights currently uses the active academic year. Please return to the current academic year.");
  const today = indiaToday();
  const start = filters?.startDate || shiftDate(today, -29);
  const endDate = filters?.endDate || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || start > endDate) throw new Error("The selected Teacher Dashboard date range is invalid.");
  const raw = await loadTeacherDashboardRawSnapshot({ periodMode: allTime ? "ALL_TIME" : "CURRENT_ACADEMIC_YEAR", academicYear: allTime ? null : academicYear });
  // The canonical Teacher Exam Preparation reader is scoped to active teacher
  // assignments. Keep charts, denominators and unresolved doubts on that same
  // verified assignment universe before applying the host assignment filter.
  const inactiveAssignmentCount = (raw.assignments ?? []).filter((a: any) => a.isActive !== true).length;
  const activeRawAssignments = (raw.assignments ?? []).filter((a: any) => a.isActive === true);
  const activeAssignmentIds = new Set(activeRawAssignments.map((a: any) => clean(a.id)).filter(Boolean));
  const activeLogs = (raw.logs ?? []).filter((row: any) => activeAssignmentIds.has(clean(row.teacher_assignment_uuid)));
  const activeLogIds = new Set(activeLogs.map((row: any) => clean(row.id)).filter(Boolean));
  const activeRaw = {
    ...raw,
    assignments: activeRawAssignments,
    logs: activeLogs,
    feedback: (raw.feedback ?? []).filter((row: any) => activeLogIds.has(clean(row.daily_log_uuid))),
    doubts: (raw.doubts ?? []).filter((row: any) => activeAssignmentIds.has(clean(row.teacher_assignment_uuid))),
  };
  const assignments = new Map<string, any>((activeRaw.assignments ?? []).filter((a: any) => !filters?.assignmentUuid || clean(a.id) === clean(filters.assignmentUuid)).map((a: any) => [clean(a.id), { id: clean(a.id), school_uuid: activeRaw.schoolUuid, teacher_uuid: activeRaw.teacherUuid, teacher_name: activeRaw.teacherName, class_name: a.className, section_name: a.sectionName, subject_name: clean(a.subjectName) }]));
  const assignmentIds = new Set(assignments.keys());
  const logs = (activeRaw.logs ?? []).filter((row: any) => assignmentIds.has(clean(row.teacher_assignment_uuid)) && validDate(row.log_date) >= start && validDate(row.log_date) <= endDate);
  const logIds = new Set(logs.map((row: any) => clean(row.id)));
  const scopedAssignmentRaw = { ...activeRaw, assignments: (activeRaw.assignments ?? []).filter((a: any) => assignmentIds.has(clean(a.id))) };
  const rosters = teacherRosterByAssignment(scopedAssignmentRaw);
  for (const assignmentId of assignmentIds) if (!rosters.has(assignmentId)) throw new Error("A current classroom student list could not be verified. Please ask your school administrator to check the class-year setup.");
  const rosterStudentIds = new Set(Array.from(assignmentIds).flatMap((assignmentId) => Array.from(rosters.get(assignmentId) ?? [])));
  const logsById = new Map(logs.map((log: any) => [clean(log.id), log]));
  const feedback = (activeRaw.feedback ?? []).filter((row: any) => { const log = logsById.get(clean(row.daily_log_uuid)); return Boolean(log && logIds.has(clean(row.daily_log_uuid)) && assignmentIds.has(clean(log.teacher_assignment_uuid))); });
  const studentNames = new Map<string, string>();
  const supabase = getSupabaseClient() as any;
  for (const batch of chunks(Array.from(rosterStudentIds))) {
    if (!batch.length) continue;
    const { data, error } = await supabase.from("students_master").select("student_uuid,student_name,school_uuid").eq("school_uuid", raw.schoolUuid).in("student_uuid", batch);
    if (error) throw new Error(`Student names for your classroom could not be loaded: ${error.message}`);
    for (const row of data ?? []) {
      if (clean(row.school_uuid) !== clean(raw.schoolUuid) || !rosterStudentIds.has(clean(row.student_uuid))) throw new Error("The student directory returned a record outside your school. Classroom insights have stopped.");
      studentNames.set(clean(row.student_uuid), clean(row.student_name) || "Student");
    }
  }
  const feedbackRecords = makeFeedbackRows({ feedback, logs, assignments, studentNames, allowedStudentUuids: rosters });
  const canonical = await getCanonicalExamPreparationRows({ scope: "teacher" });
  const currentYearDoubts = canonical.filter((row) => assignmentIds.has(clean(row.teacherAssignmentUuid)) && validDate(row.canonicalDate) >= start && validDate(row.canonicalDate) <= endDate).map((row) => {
    const assignment = assignments.get(clean(row.teacherAssignmentUuid));
    if (!assignment) throw new Error("A canonical unresolved doubt could not be matched to the verified teacher assignment. Subject identity is unavailable, so Teacher Insights stopped rather than guess.");
    return { ...row, subjectName: clean(assignment.subject_name) };
  });
  const scopedDoubts = (activeRaw.doubts ?? []).filter((row: any) => assignmentIds.has(clean(row.teacher_assignment_uuid)) && validDate(row.log_date ?? row.created_at) >= start && validDate(row.log_date ?? row.created_at) <= endDate);
  const scopedRaw = { ...activeRaw, assignments: (activeRaw.assignments ?? []).filter((a: any) => assignmentIds.has(clean(a.id))), logs, feedback, doubts: scopedDoubts };
  const snapshot = buildTeacherDashboardSnapshot(scopedRaw, { assignmentUuid: null, startDate: start, endDate: endDate });
  const chapters = Array.from(assignmentIds).map((assignmentUuid) => ({ assignmentUuid, rows: snapshot.chaptersByAssignment[assignmentUuid] ?? [] }));
  const assignmentMetrics = new Map((snapshot.assignments ?? []).map((row: any) => [clean(row.assignmentUuid), row]));
  const model = buildTeacherInsightsModel({ asOfDate: endDate, academicYearLabel: allTime ? "All-Time History" : (academicYear?.academicYearName || academicYear?.academicYearCode || "Current Academic Year"),
    feedback: feedbackRecords, doubts: currentYearDoubts, assignments: Array.from(assignments.values()).map((a): InsightAssignmentRecord => { const metrics = assignmentMetrics.get(a.id); return { id: a.id, teacherUuid: a.teacher_uuid, teacherName: a.teacher_name, className: a.class_name, sectionName: a.section_name, subjectName: clean(a.subject_name), totalStudents: metrics?.totalStudents ?? null, responseRate: metrics && Number(metrics.eligibleStudentObservations ?? 0) > 0 ? safeInsightPercent(metrics.responseRate) : null }; }), chapters });
  if (activeRaw.legacyRosterUsed) model.warnings.push("Student counts use the current active student list because the year-linked list is not yet populated. Recent class transfers may not be reflected in those counts.");
  if (inactiveAssignmentCount > 0) model.warnings.push(`${inactiveAssignmentCount} ended or inactive assignment(s) are excluded from this current classroom view so its class metrics and unresolved-doubt figures use the same active assignment scope.`);
  if (raw.sourceStatus?.liveOverlay === "DEGRADED") model.warnings.push("Some feedback was loaded without the latest doubt-status refresh. The understanding figures are shown from the available feedback records; refresh before relying on doubt closure figures.");
  return model;
}

export async function loadSchoolPortalInsights(academicYear: SchoolAcademicYear | null, filters?: SchoolInsightFilters): Promise<PortalInsightsModel> {
  if (!academicYear?.id || !academicYear.isCurrent) throw new Error("School Insights currently uses the active academic year. Select the current academic year to view this report.");
  const identity = requireSchoolIdentity();
  const schoolUuid = clean(identity?.schoolUuid);
  const schoolName = clean(identity?.schoolName);
  if (!schoolUuid) throw new Error("School Insights requires a verified school identity. Please sign in again.");
  const supabase = getSupabaseClient() as any;
  if (!supabase) throw new Error("School Insights data is temporarily unavailable.");
  const today = indiaToday();
  const start = filters?.startDate || shiftDate(today, -29);
  const periodEnd = filters?.endDate || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd) || start > periodEnd) throw new Error("The selected School Overview date range is invalid.");
  const budget: ReadBudget = { totalRows: 0 };

  // Revalidate the selected year against the live school record. A stale client
  // context must not silently load a different or no-longer-current year.
  const currentYearResult = await supabase.from("school_academic_years")
    .select("id,school_uuid,academic_year_code,is_current,status,start_date")
    .eq("school_uuid", schoolUuid).eq("is_current", true)
    .order("start_date", { ascending: false }).limit(2);
  if (currentYearResult.error) throw new Error(`School Insights could not verify the current academic year: ${currentYearResult.error.message}`);
  const currentYear = resolveCurrentAcademicYear(currentYearResult.data ?? [], schoolUuid);
  if (clean(currentYear.id) !== clean(academicYear.id)) throw new Error("The current academic year changed while School Insights was loading. Refresh the page and try again.");
  const yearCode = clean(currentYear.academic_year_code);
  if (!yearCode) throw new Error("School Insights cannot verify the current academic-year code.");

  // Match the Learning Evidence Engine's exact year assignment contract:
  // assignment IDs and codes are validated together, and deactivated assignments
  // are retained because their published lesson logs remain valid year evidence.
  const assignmentCandidates = await readPaged<any>(
    () => supabase.from("teacher_classroom_assignments")
      .select("id,teacher_uuid,school_uuid,academic_year,academic_year_id,is_active,class_name,section_name,subject_name")
      .eq("school_uuid", schoolUuid).order("id", { ascending: true }),
    "school-scoped current-year classroom assignments", budget,
  );
  assertSchoolScope(assignmentCandidates, schoolUuid, "current-year classroom assignments");
  let assignmentsRaw = validateCurrentYearAssignments(assignmentCandidates, schoolUuid, clean(currentYear.id), yearCode);
  if (!assignmentsRaw.length) throw new Error("No classroom assignments could be verified for the current academic year. School Insights stopped rather than infer that no learning evidence exists.");

  // Use the same year-linked roster as Learning Evidence. Mutable students_master
  // class/section values are permitted only in the exact zero-enrollment legacy
  // compatibility state; partial or malformed year rosters never mix with fallback.
  const enrollmentRows = await readPaged<any>(
    () => supabase.from("student_academic_enrollments")
      .select("student_uuid,school_uuid,school_academic_year_id,class_name,section_name,status")
      .eq("school_uuid", schoolUuid).eq("school_academic_year_id", clean(currentYear.id))
      .order("student_uuid", { ascending: true }),
    "current-year student enrollments", budget,
  );
  let rosterRows: any[] = [];
  let rosterByClassroom = new Map<string, Set<string>>();
  const rosterWarnings: string[] = [];
  if (enrollmentRows.length > 0) {
    buildVerifiedEnrollmentRoster(enrollmentRows, schoolUuid, clean(currentYear.id));
    rosterRows = enrollmentRows.filter((row) => clean(row.status).toUpperCase() === "ACTIVE");
    for (const row of rosterRows) {
      const className = clean(row.class_name); const sectionName = clean(row.section_name); const studentUuid = clean(row.student_uuid);
      const key = insightClassroomKey(className, sectionName);
      const members = rosterByClassroom.get(key) ?? new Set<string>();
      members.add(studentUuid); rosterByClassroom.set(key, members);
    }
  } else {
    if (clean(currentYear.status).toUpperCase() !== "ACTIVE") throw new Error("The current academic year has no year-linked enrollments and is not ACTIVE; legacy student profiles cannot be used as a roster.");
    const masterRows = await readPaged<any>(
      () => supabase.from("students_master")
        .select("student_uuid,school_uuid,student_name,class_name,section_name,account_status")
        .eq("school_uuid", schoolUuid).order("student_uuid", { ascending: true }),
      "school-scoped legacy student profiles", budget,
    );
    assertSchoolScope(masterRows, schoolUuid, "legacy student profiles");
    const seenStudents = new Set<string>();
    for (const row of masterRows) {
      const studentUuid = clean(row.student_uuid);
      const status = clean(row.account_status || "active").toLowerCase();
      const className = clean(row.class_name); const sectionName = clean(row.section_name);
      if (!studentUuid || !className || !sectionName || !["active", "enabled"].includes(status)) continue;
      if (seenStudents.has(studentUuid)) throw new Error("School Insights found duplicate student UUIDs in the legacy roster and stopped rather than double-count students.");
      seenStudents.add(studentUuid);
      rosterRows.push({ ...row, status: "ACTIVE", school_academic_year_id: clean(currentYear.id) });
      const key = insightClassroomKey(className, sectionName);
      const members = rosterByClassroom.get(key) ?? new Set<string>();
      members.add(studentUuid); rosterByClassroom.set(key, members);
    }
    if (!rosterRows.length) throw new Error("No year-linked enrollments or usable active school-scoped student profiles exist. School Insights cannot verify classroom membership.");
    rosterWarnings.push("DATA-COMPATIBILITY LIMITATION: zero student_academic_enrollments rows exist for the current academic year. School Insights is using validated active school-scoped students_master profiles; this mutable roster cannot reconstruct intra-year transfers or withdrawals.");
  }

  const rawHostClassKeys = (filters?.classKeys ?? []).filter(Boolean);
  const parsedHostClassKeys = rawHostClassKeys.map((key) => {
    try {
      const tuple = JSON.parse(key);
      return Array.isArray(tuple) && tuple.length === 2
        ? insightClassroomKey(tuple[0], tuple[1])
        : null;
    } catch {
      return null;
    }
  });
  if (parsedHostClassKeys.some((key) => !key)) throw new Error("The selected School Overview class/section filter could not be verified. Refresh the page and try again.");
  const hostClassKeys = new Set(parsedHostClassKeys as string[]);
  assignmentsRaw = assignmentsRaw.filter((row: any) =>
    (hostClassKeys.size === 0 || hostClassKeys.has(insightClassroomKey(row.class_name, row.section_name))) &&
    (!filters?.subjectName || filters.subjectName === "ALL" || norm(row.subject_name) === norm(filters.subjectName)) &&
    (!filters?.teacherUuid || filters.teacherUuid === "ALL" || clean(row.teacher_uuid) === clean(filters.teacherUuid))
  );
  if (!assignmentsRaw.length) throw new Error("No current-year assignments match the selected School Overview filters.");
  const assignmentsWithoutRoster = assignmentsRaw.filter((row) =>
    !rosterByClassroom.has(insightClassroomKey(row.class_name, row.section_name))
  );
  const skippedClassrooms = Array.from(new Set(assignmentsWithoutRoster.map((row) =>
    `${clean(row.class_name)} / ${clean(row.section_name)}`
  ))).sort();
  assignmentsRaw = assignmentsRaw.filter((row) =>
    rosterByClassroom.has(insightClassroomKey(row.class_name, row.section_name))
  );
  if (!assignmentsRaw.length) throw new Error("No current-year classroom assignments match a verified student roster. School Insights stopped rather than show fabricated zero coverage.");
  if (skippedClassrooms.length) rosterWarnings.push(`SAFETY EXCLUSION: These current-year classrooms had no matching verified roster and were excluded rather than guessed: ${skippedClassrooms.join(", ")}.`);

  const assignmentIds = new Set(assignmentsRaw.map((row) => clean(row.id)).filter(Boolean));
  const assignmentMap = new Map<string, any>(assignmentsRaw.map((row: any) => [clean(row.id), row]));
  const teacherUuids = Array.from(new Set(assignmentsRaw.map((row: any) => clean(row.teacher_uuid)).filter(Boolean)));
  const teachers: any[] = [];
  for (const batch of chunks(teacherUuids)) {
    const rows = await readPaged<any>(
      () => supabase.from("teachers_master").select("teacher_uuid,full_name,school_uuid,is_active")
        .eq("school_uuid", schoolUuid).in("teacher_uuid", batch).order("teacher_uuid", { ascending: true }),
      "school-scoped teacher names", budget,
    );
    assertSchoolScope(rows, schoolUuid, "teacher names");
    teachers.push(...rows);
  }
  const teacherNames = new Map<string, string>(teachers.map((row: any) => [clean(row.teacher_uuid), clean(row.full_name) || "Teacher"]));
  const assignmentRowsForModel = assignmentsRaw.map((row: any) => ({
    ...row, teacher_name: teacherNames.get(clean(row.teacher_uuid)) || "Teacher",
  }));

  const logs: any[] = [];
  for (const batch of chunks(Array.from(assignmentIds))) {
    const rows = await readPaged<any>(
      () => supabase.from("teacher_daily_logs")
        .select("id,teacher_assignment_uuid,academic_year_id,chapter_name,topic_name,concepts_covered,page_from,page_to,homework_given,activity_conducted,teacher_notes,log_date,created_at,updated_at")
        .in("teacher_assignment_uuid", batch).gte("log_date", shiftDate(start, -1)).lt("log_date", shiftDate(shiftDate(periodEnd, 1), 1))
        .order("log_date", { ascending: true }).order("id", { ascending: true }),
      "current-year date-bounded teacher daily logs", budget,
    );
    for (const row of rows) {
      if (!isExamPreparationDateInRange(row.log_date, start, shiftDate(periodEnd, 1))) continue;
      if (row.academic_year_id != null && clean(row.academic_year_id) !== clean(currentYear.id)) continue;
      const assignment = assignmentMap.get(clean(row.teacher_assignment_uuid));
      if (!assignment) throw new Error("School Insights received a lesson log outside the validated assignment set.");
      logs.push({ ...row, teacher_uuid: assignment.teacher_uuid, teacher_name: teacherNames.get(clean(assignment.teacher_uuid)) || "Teacher",
        school_uuid: schoolUuid, class_name: assignment.class_name, section_name: assignment.section_name, subject_name: assignment.subject_name });
    }
  }

  const logIds = Array.from(new Set(logs.map((row) => clean(row.id)).filter(Boolean)));
  const logIdSet = new Set(logIds);
  const feedback: any[] = [];
  for (const batch of chunks(logIds)) {
    const rows = await readPaged<any>(
      () => supabase.from("student_daily_feedback")
        .select("id,daily_log_uuid,student_uuid,submitted_at,teacher_uuid,school_uuid,academic_year_id,class_name,section_name,subject_name,topic_name,understanding_level,concepts_not_understood,has_doubt,additional_note")
        .eq("school_uuid", schoolUuid).in("daily_log_uuid", batch)
        .order("submitted_at", { ascending: true }).order("id", { ascending: true }),
      "school-scoped current-year student feedback", budget,
    );
    assertSchoolScope(rows, schoolUuid, "current-year student feedback");
    for (const row of rows) {
      if (!logIdSet.has(clean(row.daily_log_uuid))) throw new Error("School Insights received feedback outside the validated lesson-log set.");
      if (row.academic_year_id != null && clean(row.academic_year_id) !== clean(currentYear.id)) continue;
      feedback.push(row);
    }
  }

  // Pending doubt history is optional enrichment, matching the existing School
  // Intelligence failure-isolation contract. A failed read is never presented
  // as measured zero in classroom doubt metrics.
  let doubts: any[] = [];
  let doubtsLoadFailed = false;
  try {
    for (const batch of chunks(Array.from(assignmentIds))) {
      const rows = await readPaged<any>(
        () => supabase.from("pending_teacher_doubts")
          .select("id,student_uuid,student_name,teacher_assignment_uuid,daily_log_uuid,status,student_response,school_name,class_name,section_name,subject_name,previous_topic_name,previous_difficult_concept,log_date,doubt_resolved,revision_checked_at,created_at")
          .in("teacher_assignment_uuid", batch).gte("log_date", shiftDate(start, -1)).lt("log_date", shiftDate(shiftDate(periodEnd, 1), 1))
          .order("log_date", { ascending: true }).order("id", { ascending: true }),
        "school-scoped current-year pending doubts", budget,
      );
      for (const row of rows) {
        if (!assignmentIds.has(clean(row.teacher_assignment_uuid))) throw new Error("School Insights received pending-doubt history outside the validated assignment set.");
        if (!isExamPreparationDateInRange(row.log_date, start, shiftDate(periodEnd, 1))) continue;
        doubts.push(row);
      }
    }
  } catch (error) {
    doubtsLoadFailed = true;
    rosterWarnings.push("Classroom doubt-history metrics are unavailable because the pending doubt ledger could not be verified. They are not shown as zero.");
  }

  const activeRosterRows = rosterRows.filter((row) => clean(row.status).toUpperCase() === "ACTIVE");
  const includedClassroomKeys = new Set(assignmentsRaw.map((row) => insightClassroomKey(row.class_name, row.section_name)));
  const includedRosterRows = activeRosterRows.filter((row) => includedClassroomKeys.has(insightClassroomKey(row.class_name, row.section_name)));
  const rosterStudentIds = Array.from(new Set(includedRosterRows.map((row) => clean(row.student_uuid)).filter(Boolean)));
  const studentNames = new Map<string, string>();
  for (const batch of chunks(rosterStudentIds)) {
    const rows = await readPaged<any>(
      () => supabase.from("students_master").select("student_uuid,student_name,school_uuid")
        .eq("school_uuid", schoolUuid).in("student_uuid", batch).order("student_uuid", { ascending: true }),
      "school-scoped student display names", budget,
    );
    assertSchoolScope(rows, schoolUuid, "student display names");
    for (const row of rows) studentNames.set(clean(row.student_uuid), clean(row.student_name) || "Student");
  }
  const snapshotStudents = includedRosterRows.map((row) => ({
    student_uuid: clean(row.student_uuid), student_name: studentNames.get(clean(row.student_uuid)) || "Student",
    school_uuid: schoolUuid, class_name: clean(row.class_name), section_name: clean(row.section_name),
  }));
  const raw: SchoolIntelligenceRawData = {
    schoolUuid, schoolName, teachers, assignments: assignmentRowsForModel, logs, feedback, doubts, doubtsLoadFailed, students: snapshotStudents,
  };
  // Read Live state against the exact validated current-year assignment IDs.
  // The general School overlay discovers active assignments first and can omit
  // ended assignments that still belong to this academic year.
  let effectiveFeedback = feedback;
  let effectiveDoubts = doubts;
  let liveOverlayFailed = false;
  try {
    const schoolLiveRows = await getLiveDoubtsForSchool(schoolUuid, true);
    const liveRows = schoolLiveRows.filter((row: any) => assignmentIds.has(clean(row.teacher_assignment_uuid)));
    for (const row of liveRows) {
      const assignmentId = clean(row.teacher_assignment_uuid);
      if (!assignmentIds.has(assignmentId)) throw new Error("School Insights received a Live row outside the validated current-year assignment set.");
      const liveSchoolUuid = clean((row as any).school_uuid);
      if (liveSchoolUuid && liveSchoolUuid !== schoolUuid) throw new Error("School Insights received a Live row outside the authenticated school.");
    }
    const periodLiveRows = filterLiveRowsForCurrentState(liveRows, {
      startDate: start,
      endDateExclusive: shiftDate(periodEnd, 1),
    });
    effectiveFeedback = mergeFeedbackUnderstandingLevels(feedback, periodLiveRows);
    effectiveDoubts = mergePendingDoubtsWithLiveLedgerForReportingPeriod(doubts, liveRows, {
      startDate: start,
      endDateExclusive: shiftDate(periodEnd, 1),
    });
  } catch (error) {
    liveOverlayFailed = true;
    console.error("PORTAL INSIGHTS SCHOOL LIVE OVERLAY FAILED — SAVED EVIDENCE PRESERVED", error);
  }
  const validatedLogIds = new Set(logIds);
  // Re-apply the exact validated year/assignment/log boundary after reconciliation.
  const effectiveRaw: SchoolIntelligenceRawData = {
    ...raw,
    feedback: effectiveFeedback.filter((row: any) =>
      clean(row.school_uuid) === schoolUuid && validatedLogIds.has(clean(row.daily_log_uuid))
    ),
    doubts: effectiveDoubts.filter((row: any) => assignmentIds.has(clean(row.teacher_assignment_uuid))),
  };
  const snapshot = buildSchoolIntelligenceSnapshot(effectiveRaw);
  const canonicalResult = await Promise.allSettled([getCanonicalExamPreparationRows({ scope: "school", activeAssignmentsOnly: false })]).then((results) => results[0]);
  if (canonicalResult.status === "fulfilled" && canonicalResult.value.some((row) => !clean(row.teacherAssignmentUuid))) throw new Error("A school unresolved doubt is missing its assignment identity. School Insights stopped rather than guess its year or subject.");
  const canonical = canonicalResult.status === "fulfilled" ? canonicalResult.value.filter((row) => assignmentIds.has(clean(row.teacherAssignmentUuid))).map((row) => {
    const assignment = assignmentMap.get(clean(row.teacherAssignmentUuid));
    if (!assignment) throw new Error("A canonical unresolved doubt could not be matched to the verified school assignment. Subject identity is unavailable, so School Insights stopped rather than guess.");
    return { ...row, subjectName: clean(assignment.subject_name) };
  }) : [];
  const rosterByAssignment = new Map<string, Set<string>>();
  for (const assignment of assignmentsRaw) {
    const roster = rosterByClassroom.get(insightClassroomKey(assignment.class_name, assignment.section_name));
    if (!roster?.size) throw new Error(`No verified roster remains for Class ${clean(assignment.class_name)}/${clean(assignment.section_name)}.`);
    rosterByAssignment.set(clean(assignment.id), new Set(roster));
  }
  const feedbackRecords = makeFeedbackRows({ feedback: effectiveRaw.feedback, logs: effectiveRaw.logs, assignments: assignmentMap,
    studentNames, allowedStudentUuids: rosterByAssignment });
  const classrooms: InsightClassroomRecord[] = (snapshot.classrooms ?? []).map((r: any) => {
    const hasEligibleStudents = Number(r.eligibleStudentObservations ?? 0) > 0;
    const subjectMissing = !clean(r.subjectName);
    return { key: insightTupleKey([clean(r.assignmentUuid), clean(r.subjectName)]), subjectKey: insightSubjectKey(r.subjectName, subjectMissing), subjectMissing,
      assignmentUuid: clean(r.assignmentUuid), className: clean(r.className), sectionName: clean(r.sectionName), subjectName: clean(r.subjectName) || "Subject unavailable",
      teacherName: clean(r.teacherName), totalStudents: Number(r.totalStudents ?? 0), responses: Number(r.responseStudentObservations ?? 0), absent: Number(r.absentStudentObservations ?? 0),
      responseRate: hasEligibleStudents ? safeInsightPercent(r.responseRate) : null, complete: Number(r.completelyUnderstood ?? 0), partial: Number(r.partiallyUnderstood ?? 0), notUnderstood: Number(r.didntUnderstand ?? 0),
      understandingRate: hasEligibleStudents ? safeInsightPercent(r.understandingRate) : null, partialUnderstandingRate: hasEligibleStudents ? safeInsightPercent(r.partialUnderstandingRate) : null,
      didntUnderstandRate: hasEligibleStudents ? safeInsightPercent(r.didntUnderstandRate) : null, doubtsAsked: doubtsLoadFailed ? null : Number(r.doubtsAsked ?? 0), activeDoubts: doubtsLoadFailed ? null : Number(r.activeDoubts ?? 0) };
  });
  const trends: InsightTrendPoint[] = (snapshot.trends ?? []).map((r: any) => ({ date: clean(r.date), label: clean(r.date).slice(5), complete: Number(r.completeStudentObservations ?? 0), partial: Number(r.partialStudentObservations ?? 0), notUnderstood: Number(r.didntUnderstandStudentObservations ?? 0), responses: Number(r.responseStudentObservations ?? 0), understandingRate: Number(r.eligibleStudentObservations ?? 0) > 0 ? safeInsightPercent(r.understandingRate) : null }));
  const canonicalSubjectOptions = buildInsightSubjectOptions(canonical.map((row) => {
    const subjectMissing = !clean(row.subjectName);
    return { key: insightSubjectKey(row.subjectName, subjectMissing), label: clean(row.subjectName) || "Subject unavailable", missing: subjectMissing };
  }));
  const canonicalSubjectLabels = new Map<string, string>(canonicalSubjectOptions.map((option) => [option.key, option.label] as [string, string]));
  const groupedStudents = new Map<string, any>();
  for (const row of canonical) {
    const key = clean(row.studentUuid);
    if (!key) continue;
    const item = groupedStudents.get(key) ?? { studentUuid: key, studentName: clean(row.studentName) || "Student", classes: new Set<string>(), sections: new Set<string>(), subjects: new Map<string, string>(), topics: new Set<string>(), unresolvedDoubts: 0 };
    const subjectKey = insightSubjectKey(row.subjectName, !clean(row.subjectName));
    item.unresolvedDoubts += 1; if (clean(row.className)) item.classes.add(clean(row.className)); if (clean(row.sectionName)) item.sections.add(clean(row.sectionName));
    item.subjects.set(subjectKey, canonicalSubjectLabels.get(subjectKey) || clean(row.subjectName) || "Subject unavailable");
    if (clean(row.topicName)) item.topics.add(clean(row.topicName)); groupedStudents.set(key, item);
  }
  const attentionStudents = Array.from(groupedStudents.values()).map((r) => ({ studentUuid: r.studentUuid, studentName: r.studentName, className: Array.from(r.classes).join(", "), sectionName: Array.from(r.sections).join(", "), subjectName: Array.from(r.subjects.values()).join(", "), unresolvedDoubts: r.unresolvedDoubts, topics: Array.from(r.topics) as string[] }));
  const model = buildSchoolInsightsModel({ asOfDate: periodEnd, academicYearLabel: academicYear.academicYearName || academicYear.academicYearCode,
    feedback: feedbackRecords, doubts: canonical, classrooms, trends, students: attentionStudents });
  model.warnings.push(...rosterWarnings);
  if (liveOverlayFailed) model.warnings.push("The latest Live reconciliation could not be verified. Saved feedback remains visible, but its latest Live update is unavailable; refresh before relying on the most recent status.");
  if (canonicalResult.status === "rejected") { model.doubtsAvailable = false; model.warnings.push("Unresolved doubts could not be verified. The doubt-aging and student-attention charts are unavailable, not zero."); }
  if (!assignmentIds.size) model.warnings.push("No current-year classrooms matched the selected academic year and a verified roster.");
  return model;
}
