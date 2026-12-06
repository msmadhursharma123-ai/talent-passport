import { getSupabaseClient } from "../../../supabaseClient";
import { requireTeacherIdentity } from "../../../services/identityService";
import { resolveCurrentAcademicYear } from "../../learningEvidenceEngine/repository/CurrentAcademicYearGuard";
import { validateCurrentYearAssignments } from "../../learningEvidenceEngine/repository/CurrentYearAssignments";
import { buildVerifiedEnrollmentRoster, classroomRosterKey } from "../../learningEvidenceEngine/repository/EnrollmentRoster";
import { assertSchoolScope } from "../../learningEvidenceEngine/repository/ScopeGuard";
import { readPaged, type ReadBudget } from "../../learningEvidenceEngine/repository/BoundedRead";
import { mapTeacherAssignment } from "../../teacherIntelligence/types/TeacherAssignmentMapper";
import { mapRow as mapPlannerRow } from "../../planners/repository/TeacherDashboardPlannerMapper";
import {
  getLiveDoubtRowsForAssignments,
  getTeacherCurrentStateLiveRows,
  mergeFeedbackUnderstandingLevels,
  mergePendingDoubtsWithLiveLedgerForReportingPeriod,
} from "../../liveDoubtIntelligence/repository/LiveDoubtReconciliationRepository";
import type { LoadTeacherDashboardInput, TeacherDashboardRawSnapshot } from "../types/TeacherDashboardModels";

const ID_BATCH_SIZE = 100;

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

function nextDate(date: string): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

function yearIdForAssignment(row: any, years: any[]): string | null {
  const found = years.find((year) =>
    (row.academic_year_id && String(year.id) === String(row.academic_year_id)) ||
    (!row.academic_year_id && String(year.academic_year_code ?? "").trim().toLowerCase() === String(row.academic_year ?? "").trim().toLowerCase()),
  );
  return found ? String(found.id) : null;
}

function sourceState(rows: any[]): "LOADED" | "EMPTY" {
  return rows.length ? "LOADED" : "EMPTY";
}

/**
 * Read-only Teacher Dashboard snapshot. Assignment UUID is the ownership key
 * for logs, feedback, doubts and all classroom-specific calculations.
 * Current-year roster membership comes only from the year-linked enrollment
 * ledger, using the same fail-closed helpers as Teacher Learning Evidence.
 */
export async function loadTeacherDashboardRawSnapshot(
  input: LoadTeacherDashboardInput,
): Promise<TeacherDashboardRawSnapshot> {
  const identity = requireTeacherIdentity();
  if (!identity?.teacherUuid || !identity?.schoolUuid) {
    throw new Error("Teacher Dashboard requires an authenticated teacher and school identity.");
  }
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const client = supabase as any;
  const budget: ReadBudget = { totalRows: 0 };
  const warnings: string[] = [];
  const schoolUuid = String(identity.schoolUuid);
  const teacherUuid = String(identity.teacherUuid);

  // Read all school-year rows directly. The portal context intentionally hides
  // ARCHIVED years from its selector; the Dashboard's All-Time view must still
  // retain those years for historical assignment/enrollment attribution.
  const yearRows = await readPaged<any>(
    () => client.from("school_academic_years")
      .select("id,school_uuid,academic_year_id,academic_year_code,academic_year_name,start_date,end_date,status,is_current,created_at,updated_at,closed_at")
      .eq("school_uuid", schoolUuid)
      .order("start_date", { ascending: false }),
    "school academic-year history", budget,
  );
  assertSchoolScope(yearRows, schoolUuid, "school academic-year history");
  const academicYears = yearRows.map((row) => ({
    id: String(row.id), schoolUuid, academicYearId: row.academic_year_id == null ? null : String(row.academic_year_id),
    academicYearCode: String(row.academic_year_code ?? ""), academicYearName: String(row.academic_year_name ?? row.academic_year_code ?? ""),
    startDate: String(row.start_date ?? ""), endDate: String(row.end_date ?? ""),
    status: String(row.status ?? "PLANNED").toUpperCase() as any, isCurrent: row.is_current === true,
    createdAt: String(row.created_at ?? ""), updatedAt: String(row.updated_at ?? ""), closedAt: row.closed_at ?? null,
  }));
  let academicYear = input.academicYear;
  if (input.periodMode === "CURRENT_ACADEMIC_YEAR") {
    const current = resolveCurrentAcademicYear(yearRows, schoolUuid);
    if (academicYear && String(academicYear.id) !== String(current.id)) {
      throw new Error("Teacher Dashboard stopped: the selected current academic year changed during the request. Reload the page.");
    }
    academicYear = academicYears.find((year) => year.id === String(current.id)) ?? null;
    if (!academicYear?.academicYearCode || !/^\d{4}-\d{2}-\d{2}$/.test(academicYear.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(academicYear.endDate) || academicYear.startDate > academicYear.endDate) {
      throw new Error("Teacher Dashboard stopped: the current academic year is missing valid YYYY-MM-DD date boundaries or its end date precedes its start date.");
    }
  }

  const assignmentRows = await readPaged<any>(
    () => client.from("teacher_classroom_assignments")
      .select("*")
      .eq("school_uuid", schoolUuid)
      .eq("teacher_uuid", teacherUuid)
      .order("id", { ascending: true }),
    "teacher classroom assignments", budget,
  );
  assertSchoolScope(assignmentRows, schoolUuid, "teacher assignments");

  let selectedAssignments = assignmentRows;
  if (input.periodMode === "CURRENT_ACADEMIC_YEAR") {
    const validated = validateCurrentYearAssignments(
      assignmentRows,
      schoolUuid,
      String(academicYear!.id),
      String(academicYear!.academicYearCode),
    );
    // Preserve every assignment belonging to this academic year, including
    // assignments ended/transferred during the year. Their historical logs
    // remain valid evidence and must not disappear from year-to-date metrics.
    selectedAssignments = validated;
  } else {
    // All-Time includes years that have actually operated or closed. Future
    // PLANNED assignments are not presented as completed teaching history.
    selectedAssignments = assignmentRows.filter((row) => {
      const yearId = yearIdForAssignment(row, academicYears);
      const year = academicYears.find((item) => item.id === yearId);
      return !year || String(year.status).toUpperCase() !== "PLANNED";
    });
  }
  const assignments = selectedAssignments.map(mapTeacherAssignment);
  const assignmentIds = assignments.map((row) => String(row.id)).filter(Boolean);
  const years = academicYears;
  const periodStart = input.periodMode === "CURRENT_ACADEMIC_YEAR" ? String(academicYear!.startDate) : null;
  const periodEnd = input.periodMode === "CURRENT_ACADEMIC_YEAR" ? String(academicYear!.endDate) : null;

  if (input.periodMode === "ALL_TIME" && assignments.some((row) => !yearIdForAssignment({ academic_year_id: row.academicYearId, academic_year: row.academicYear }, years))) {
    warnings.push("Some historical assignments could not be mapped to a retained school academic-year record. Their year-specific roster and planner attribution will remain unavailable rather than inferred.");
  }

  const enrollmentYearIds = input.periodMode === "CURRENT_ACADEMIC_YEAR"
    ? [String(academicYear!.id)]
    : Array.from(new Set(assignments.map((row) => yearIdForAssignment({ academic_year_id: row.academicYearId, academic_year: row.academicYear }, years)).filter(Boolean) as string[]));
  let enrollments: any[] = [];
  if (enrollmentYearIds.length) {
    for (const batch of chunks(enrollmentYearIds, ID_BATCH_SIZE)) {
      const rows = await readPaged<any>(
        () => client.from("student_academic_enrollments")
          .select("student_uuid,school_uuid,school_academic_year_id,class_name,section_name,status")
          .eq("school_uuid", schoolUuid)
          .in("school_academic_year_id", batch)
          .order("student_uuid", { ascending: true }),
        "academic-year student enrollments", budget,
      );
      assertSchoolScope(rows, schoolUuid, "student enrollments");
      enrollments.push(...rows);
    }
  }
  // Run the exact existing enrollment validator once per year. It rejects
  // cross-school rows, cross-year rows, incomplete ACTIVE rows and duplicate
  // active student enrollments rather than allowing incorrect denominators.
  for (const yearId of enrollmentYearIds) {
    const yearRows = enrollments.filter((row) => String(row.school_academic_year_id) === yearId);
    if (!yearRows.length) continue;
    try {
      buildVerifiedEnrollmentRoster(yearRows, schoolUuid, yearId);
    } catch (error: any) {
      if (input.periodMode === "CURRENT_ACADEMIC_YEAR") throw error;
      // A historical year with no ACTIVE or otherwise verifiable year-linked
      // roster must not abort the entire All-Time view. Remove that year's
      // roster rows so its assignment metrics resolve to unavailable (null),
      // and disclose the exact year-level limitation.
      enrollments = enrollments.filter((row) => String(row.school_academic_year_id) !== yearId);
      warnings.push(`Historical student roster unavailable for academic year ${yearId}: ${error?.message ?? String(error)}. Student and learning metrics for assignments in that year will be unavailable.`);
    }
  }
  let legacyStudents: any[] = [];
  let legacyRosterUsed = false;
  if (input.periodMode === "CURRENT_ACADEMIC_YEAR" && assignments.length) {
    if (enrollments.length > 0) {
      // Any non-empty year-linked enrollment result is authoritative. Never
      // mix a partial/malformed enrollment roster with mutable profile rows.
      const roster = buildVerifiedEnrollmentRoster(enrollments, schoolUuid, String(academicYear!.id));
      for (const assignment of assignments) {
        if (!roster.has(classroomRosterKey(assignment.className, assignment.sectionName))) {
          throw new Error(`Teacher Dashboard stopped: no ACTIVE enrollment roster exists for ${assignment.className}/${assignment.sectionName} in the current academic year.`);
        }
      }
    } else {
      // Match the existing Teacher Learning Evidence compatibility contract:
      // only when the current year has exactly zero enrollment rows, permit a
      // strictly school-scoped active students_master roster. A failed query or
      // a partial enrollment roster never reaches this fallback.
      legacyStudents = await readPaged<any>(
        () => client.from("students_master")
          .select("student_uuid,school_uuid,class_name,section_name,account_status")
          .eq("school_uuid", schoolUuid)
          .order("student_uuid", { ascending: true }),
        "current-year legacy student profile roster", budget,
      );
      assertSchoolScope(legacyStudents, schoolUuid, "current-year legacy student roster");
      const seen = new Set<string>();
      const usable = legacyStudents.filter((student) => {
        const id = String(student.student_uuid ?? "").trim();
        const status = String(student.account_status ?? "active").trim().toLowerCase();
        const className = String(student.class_name ?? "").trim();
        const sectionName = String(student.section_name ?? "").trim();
        if (!id || !className || !sectionName || !["active", "enabled"].includes(status)) return false;
        if (seen.has(id)) throw new Error("Teacher Dashboard stopped: duplicate student UUID in the active legacy student roster.");
        seen.add(id);
        return true;
      });
      legacyStudents = usable;
      if (!legacyStudents.length) {
        throw new Error("Teacher Dashboard stopped: the current year has zero year-linked enrollments and no usable active school-scoped legacy student profiles.");
      }
      legacyRosterUsed = true;
      warnings.push("DATA-COMPATIBILITY LIMITATION: the current academic year has zero student_academic_enrollments rows. Student strength and learning denominators use the same validated active school-scoped students_master compatibility roster as Teacher Learning Evidence. This mutable roster cannot reconstruct intra-year transfers or withdrawals.");
      const legacyClassrooms = new Set(legacyStudents.map((student) =>
        classroomRosterKey(student.class_name, student.section_name),
      ));
      for (const assignment of assignments) {
        if (!legacyClassrooms.has(classroomRosterKey(assignment.className, assignment.sectionName))) {
          throw new Error(`Teacher Dashboard stopped: no active legacy student roster exists for ${assignment.className}/${assignment.sectionName} in the current academic year.`);
        }
      }
    }
  }

  const logs: any[] = [];
  for (const batch of chunks(assignmentIds, ID_BATCH_SIZE)) {
    const rows = await readPaged<any>(
      () => {
        let query = client.from("teacher_daily_logs")
          .select("id,teacher_assignment_uuid,academic_year_id,chapter_name,topic_name,concepts_covered,log_date,created_at,updated_at")
          .in("teacher_assignment_uuid", batch)
          .order("log_date", { ascending: true })
          .order("id", { ascending: true });
        if (periodStart && periodEnd) query = query.gte("log_date", periodStart).lte("log_date", periodEnd);
        return query;
      },
      "teacher daily logs", budget,
    );
    for (const row of rows) {
      const assignment = assignments.find((item) => String(item.id) === String(row.teacher_assignment_uuid));
      const expectedYearId = assignment ? yearIdForAssignment({ academic_year_id: assignment.academicYearId, academic_year: assignment.academicYear }, years) ?? (academicYear?.id ?? null) : null;
      if (row.academic_year_id != null && (!expectedYearId || String(row.academic_year_id) !== expectedYearId)) continue;
      logs.push(row);
    }
  }

  const feedback: any[] = [];
  const logIds = Array.from(new Set(logs.map((row) => String(row.id ?? "")).filter(Boolean)));
  for (const batch of chunks(logIds, ID_BATCH_SIZE)) {
    const rows = await readPaged<any>(
      () => client.from("student_daily_feedback")
        .select("id,daily_log_uuid,student_uuid,submitted_at,teacher_uuid,school_uuid,academic_year_id,class_name,section_name,subject_name,topic_name,understanding_level,concepts_not_understood,has_doubt")
        .eq("school_uuid", schoolUuid)
        .in("daily_log_uuid", batch)
        .order("submitted_at", { ascending: true })
        .order("id", { ascending: true }),
      "teacher daily feedback", budget,
    );
    assertSchoolScope(rows, schoolUuid, "teacher feedback");
    for (const row of rows) {
      const log = logs.find((item) => String(item.id) === String(row.daily_log_uuid));
      const assignment = assignments.find((item) => String(item.id) === String(log?.teacher_assignment_uuid));
      const expectedYearId = assignment ? yearIdForAssignment({ academic_year_id: assignment.academicYearId, academic_year: assignment.academicYear }, years) ?? (academicYear?.id ?? null) : null;
      if (row.academic_year_id != null && (!expectedYearId || String(row.academic_year_id) !== expectedYearId)) continue;
      feedback.push(row);
    }
  }

  let doubts: any[] = [];
  if (assignmentIds.length) {
    for (const batch of chunks(assignmentIds, ID_BATCH_SIZE)) {
      const rows = await readPaged<any>(
        () => {
          let query = client.from("pending_teacher_doubts")
            .select("id,student_uuid,student_name,teacher_assignment_uuid,daily_log_uuid,status,student_response,school_name,class_name,section_name,subject_name,previous_topic_name,previous_difficult_concept,log_date,doubt_resolved,revision_checked_at,created_at")
            .in("teacher_assignment_uuid", batch)
            .order("log_date", { ascending: true })
            .order("id", { ascending: true });
          if (periodStart && periodEnd) query = query.gte("log_date", periodStart).lte("log_date", periodEnd);
          return query;
        },
        "teacher pending doubts", budget,
      );
      doubts.push(...rows);
    }
  }

  let planners: any[] = [];
  const plannerRows = await readPaged<any>(
    () => {
      let query = client.from("academic_planner_documents")
        .select("*")
        .eq("teacher_uuid", teacherUuid)
        .eq("school_uuid", schoolUuid)
        .not("submitted_at", "is", null)
        .order("submitted_at", { ascending: true })
        .order("id", { ascending: true });
      if (periodStart && periodEnd) query = query.gte("submitted_at", `${periodStart}T00:00:00+05:30`).lt("submitted_at", `${nextDate(periodEnd)}T00:00:00+05:30`);
      return query;
    },
    "submitted teacher planner documents", budget,
  );
  assertSchoolScope(plannerRows, schoolUuid, "planner documents");
  for (const row of plannerRows) {
    if (String(row.teacher_uuid ?? "") !== teacherUuid) {
      throw new Error("Teacher Dashboard stopped: planner query returned a row outside the authenticated teacher scope.");
    }
  }
  planners = plannerRows.map(mapPlannerRow);

  const sourceStatus = {
    assignments: sourceState(assignments),
    students: sourceState(enrollments.length ? enrollments : legacyStudents),
    dailyLogs: sourceState(logs),
    feedback: sourceState(feedback),
    doubts: sourceState(doubts),
    planners: sourceState(planners),
    liveOverlay: "DEGRADED" as "LOADED" | "EMPTY" | "DEGRADED",
    warnings,
  };

  // The Live overlay is optional and strictly additive. Both the reporting
  // cohort and complete current-state ledger must load before either overlay is
  // applied, preventing a mixed Live/base calculation.
  let effectiveFeedback = feedback;
  let effectiveDoubts = doubts;
  if (assignmentIds.length) {
    try {
      const [periodLiveRows, currentLiveRows] = await Promise.all([
        getLiveDoubtRowsForAssignments(
          assignmentIds,
          periodStart ?? undefined,
          periodEnd ? nextDate(periodEnd) : undefined,
        ),
        getTeacherCurrentStateLiveRows(assignmentIds),
      ]);
      effectiveFeedback = mergeFeedbackUnderstandingLevels(feedback, periodLiveRows);
      effectiveDoubts = mergePendingDoubtsWithLiveLedgerForReportingPeriod(
        doubts,
        currentLiveRows,
        { startDate: periodStart ?? undefined, endDateInclusive: periodEnd ?? undefined },
      );
      sourceStatus.liveOverlay = periodLiveRows.length || currentLiveRows.length ? "LOADED" : "EMPTY";
    } catch (error: any) {
      sourceStatus.liveOverlay = "DEGRADED";
      warnings.push(`Live reconciliation overlay unavailable; base source evidence retained: ${error?.message ?? String(error)}`);
    }
  } else {
    sourceStatus.liveOverlay = "EMPTY";
  }

  return {
    teacherUuid,
    teacherName: String(identity.teacherName ?? "Teacher"),
    schoolUuid,
    periodMode: input.periodMode,
    academicYear: input.periodMode === "CURRENT_ACADEMIC_YEAR" ? academicYear : null,
    academicYears: years,
    assignments,
    logs,
    feedback: effectiveFeedback,
    doubts: effectiveDoubts,
    enrollments,
    legacyStudents,
    legacyRosterUsed,
    planners,
    sourceStatus,
    // Base pending rows alone may omit Live-only or newly reconciled states.
    // Do not publish doubt counts as complete when the paired Live overlay failed.
    doubtsAvailable: sourceStatus.liveOverlay !== "DEGRADED",
    plannersAvailable: true,
  };
}
