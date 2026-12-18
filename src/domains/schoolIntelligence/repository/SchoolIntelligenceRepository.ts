import {
  isDoubtResolved,
  aggregateLearningLectureMetrics,
  calculateLearningLectureMetrics,
} from "../../learningAnalytics/canonical/LearningAnalyticsCanonicalService";
import { getSupabaseClient } from "../../../supabaseClient";
import { requireSchoolIdentity } from "../../../services/identityService";
import {
  getSchoolIntelligenceCurrentStateLiveRows,
  getSchoolIntelligenceLiveRows,
  mergeFeedbackUnderstandingLevels,
  mergePendingDoubtsWithLiveLedgerForReportingPeriod,
} from "../../liveDoubtIntelligence/repository/LiveDoubtReconciliationRepository";

export interface SchoolIntelligenceRawData {
  schoolUuid: string;
  schoolName: string;
  teachers: any[];
  assignments: any[];
  logs: any[];
  feedback: any[];
  doubts: any[];
  doubtsLoadFailed: boolean;
  students: any[];
}

function getClient() {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  return supabase as any;
}

export async function getSchoolIntelligenceRawData(
  startDate?: string,
  endDate?: string
): Promise<SchoolIntelligenceRawData> {
  const identity = requireSchoolIdentity();
  const schoolUuid = identity.schoolUuid;
  const schoolName = identity.schoolName;
  const supabase = getClient();

  if (!schoolUuid) throw new Error("Authenticated school UUID is missing.");

  const [teacherResult, assignmentResult, studentBySchoolResult] = await Promise.all([
    supabase
      .from("teachers_master")
      .select("teacher_uuid,full_name,school_uuid,subject,is_active")
      .eq("school_uuid", schoolUuid),

    supabase
      .from("teacher_classroom_assignments")
      .select("id,teacher_uuid,school_uuid,academic_year,is_active,class_name,section_name,subject_name")
      .eq("school_uuid", schoolUuid)
      .eq("is_active", true),

    // school_uuid is the canonical school boundary. school_name is used only
    // as a compatibility fallback for older student rows that pre-date the
    // canonical UUID backfill.
    supabase
      .from("students_master")
      .select("student_uuid,student_name,school_uuid,school_name,class_name,section_name")
      .eq("school_uuid", schoolUuid),
  ]);

  if (teacherResult.error) throw teacherResult.error;
  if (assignmentResult.error) throw assignmentResult.error;

  const teachers = teacherResult.data ?? [];
  const assignments = assignmentResult.data ?? [];

  let students = studentBySchoolResult.data ?? [];

  if (studentBySchoolResult.error) {
    throw studentBySchoolResult.error;
  }

  if (students.length === 0 && schoolName) {
    const studentFallbackResult = await supabase
      .from("students_master")
      .select("student_uuid,student_name,school_uuid,school_name,class_name,section_name")
      .eq("school_name", schoolName);

    if (studentFallbackResult.error) {
      throw studentFallbackResult.error;
    }

    students = studentFallbackResult.data ?? [];
  }

  const assignmentIds = assignments.map((x: any) => x.id).filter(Boolean);

  if (assignmentIds.length === 0) {
    return {
      schoolUuid, schoolName, teachers, assignments, students,
      logs: [], feedback: [], doubts: [], doubtsLoadFailed: false,
    };
  }

  /*
   * IMPORTANT: teacher_daily_logs is the authoritative publication table,
   * but it stores the assignment UUID rather than duplicating classroom and
   * subject metadata. Do NOT select class_name / section_name / subject_name
   * from teacher_daily_logs. Resolve those fields from the exact assignment
   * row instead. This keeps School Intelligence aligned with the same
   * teacher_assignment_uuid used by the working Daily Log page.
   */
  let logsQuery = supabase
    .from("teacher_daily_logs")
    .select(`
      id,
      teacher_assignment_uuid,
      chapter_name,
      topic_name,
      concepts_covered,
      page_from,
      page_to,
      homework_given,
      activity_conducted,
      teacher_notes,
      log_date,
      created_at,
      updated_at
    `)
    .in("teacher_assignment_uuid", assignmentIds);

  if (startDate) logsQuery = logsQuery.gte("log_date", startDate);
  if (endDate) logsQuery = logsQuery.lte("log_date", endDate);

  // Pending doubts are optional Loop-2 enrichment. Construct the query before
  // starting it alongside the independent Daily Log read; preserve the exact
  // assignment-UUID boundary and date predicates from the prior implementation.
  let doubtsQuery = supabase
    .from("pending_teacher_doubts")
    .select("id,student_uuid,student_name,teacher_assignment_uuid,daily_log_uuid,status,student_response,school_name,class_name,section_name,subject_name,previous_topic_name,previous_difficult_concept,log_date,doubt_resolved,revision_checked_at,created_at")
    .in("teacher_assignment_uuid", assignmentIds.map(String));

  if (startDate) doubtsQuery = doubtsQuery.gte("log_date", startDate);
  if (endDate) doubtsQuery = doubtsQuery.lte("log_date", endDate);

  // Daily logs and Loop-2 doubts are independent reads once the school's
  // active assignment IDs are known. Run them concurrently to remove one full
  // database round-trip from the School Overview / Teacher / Classroom load.
  const [logResult, doubtLoad] = await Promise.all([
    logsQuery,
    (async () => {
      try {
        const result = await doubtsQuery;
        if (result.error) return { rows: [] as any[], failed: true, error: result.error };
        return { rows: result.data ?? [], failed: false, error: null };
      } catch (error) {
        return { rows: [] as any[], failed: true, error };
      }
    })(),
  ]);
  if (logResult.error) throw logResult.error;

  const rawLogs = logResult.data ?? [];
  const assignmentById = new Map<string, any>(
    assignments.map(
      (assignment: any): [string, any] => [
        String(assignment.id),
        assignment,
      ]
    )
  );

  // Enrich in memory only. No existing teacher_daily_logs row is changed.
  // This gives every school-intelligence consumer the same classroom context
  // without making the daily-log publication schema responsible for it.
  const logs = rawLogs.map((log: any) => {
    const assignment = assignmentById.get(
      String(log.teacher_assignment_uuid ?? "")
    );

    return {
      ...log,
      teacher_uuid: assignment?.teacher_uuid ?? null,
      school_uuid: assignment?.school_uuid ?? schoolUuid,
      class_name: assignment?.class_name ?? "",
      section_name: assignment?.section_name ?? "",
      subject_name: assignment?.subject_name ?? "",
    };
  });

  const logIds = logs.map((x: any) => x.id).filter(Boolean);

  let feedback: any[] = [];
  if (logIds.length > 0) {
    const feedbackResult = await supabase
      .from("student_daily_feedback")
      .select("id,daily_log_uuid,student_uuid,submitted_at,teacher_uuid,school_uuid,class_name,section_name,subject_name,topic_name,understanding_level,concepts_not_understood,has_doubt")
      .eq("school_uuid", schoolUuid)
      .in("daily_log_uuid", logIds);

    if (feedbackResult.error) throw feedbackResult.error;
    feedback = feedbackResult.data ?? [];
  }

  // Assignment UUIDs are the canonical school boundary here. Do not add a
  // school_name predicate: legacy Loop-2 rows can have stale/null school_name
  // while retaining the correct teacher_assignment_uuid. Teacher Intelligence
  // already uses the assignment UUID boundary, so School Intelligence must
  // use the same boundary for parity.
  // Pending doubts are optional enrichment: preserve the existing fail-soft
  // behavior while allowing the query to run beside the independent log read.
  let doubts: any[] = doubtLoad.rows;
  const doubtsLoadFailed = doubtLoad.failed;
  if (doubtLoad.failed) {
    const doubtError: any = doubtLoad.error;
    console.error(
      "SCHOOL INTELLIGENCE: pending_teacher_doubts could not be loaded; " +
        "rendering core teacher/log intelligence without doubt enrichment.",
      {
        code: doubtError?.code,
        message: doubtError?.message ?? String(doubtError),
        details: doubtError?.details,
        hint: doubtError?.hint,
        schoolUuid,
      }
    );
  }

  return {
    schoolUuid,
    schoolName,
    teachers,
    assignments,
    logs,
    feedback,
    doubts,
    doubtsLoadFailed,
    students,
  };
}



/**
 * Dedicated read model for the Classroom Intelligence page.
 * It preserves the exact teacher/active-assignment/student scope and latest-log
 * ordering used by buildDailyClassroomIntelligence, but only reads feedback
 * for the latest published log of each displayed assignment. Historical Loop-2
 * doubt rows and the full school Live overlay are not inputs to this projection.
 */
export async function getSchoolDailyClassroomIntelligenceRawData(): Promise<SchoolIntelligenceRawData> {
  const identity = requireSchoolIdentity();
  const schoolUuid = identity.schoolUuid;
  const schoolName = identity.schoolName;
  const supabase = getClient();
  if (!schoolUuid) throw new Error("Authenticated school UUID is missing.");

  const [teacherResult, assignmentResult, studentResult] = await Promise.all([
    supabase.from("teachers_master")
      .select("teacher_uuid,full_name,school_uuid,subject,is_active")
      .eq("school_uuid", schoolUuid),
    supabase.from("teacher_classroom_assignments")
      .select("id,teacher_uuid,school_uuid,academic_year,is_active,class_name,section_name,subject_name")
      .eq("school_uuid", schoolUuid)
      .eq("is_active", true),
    supabase.from("students_master")
      .select("student_uuid,student_name,school_uuid,school_name,class_name,section_name")
      .eq("school_uuid", schoolUuid),
  ]);
  if (teacherResult.error) throw teacherResult.error;
  if (assignmentResult.error) throw assignmentResult.error;
  if (studentResult.error) throw studentResult.error;

  const teachers = teacherResult.data ?? [];
  const assignments = assignmentResult.data ?? [];
  let students = studentResult.data ?? [];
  if (students.length === 0 && schoolName) {
    const fallback = await supabase.from("students_master")
      .select("student_uuid,student_name,school_uuid,school_name,class_name,section_name")
      .eq("school_name", schoolName);
    if (fallback.error) throw fallback.error;
    students = fallback.data ?? [];
  }

  const assignmentIds = assignments.map((row: any) => row.id).filter(Boolean);
  if (!assignmentIds.length) {
    return { schoolUuid, schoolName, teachers, assignments, students, logs: [], feedback: [], doubts: [], doubtsLoadFailed: false };
  }

  const logResult = await supabase.from("teacher_daily_logs").select(
    "id,teacher_assignment_uuid,chapter_name,topic_name,concepts_covered,page_from,page_to,homework_given,activity_conducted,teacher_notes,log_date,created_at,updated_at"
  ).in("teacher_assignment_uuid", assignmentIds);
  if (logResult.error) throw logResult.error;

  const assignmentById = new Map(assignments.map((row: any) => [String(row.id), row]));
  const logs = (logResult.data ?? []).map((log: any) => {
    const assignment: any = assignmentById.get(String(log.teacher_assignment_uuid ?? ""));
    return { ...log, teacher_uuid: assignment?.teacher_uuid ?? null,
      school_uuid: assignment?.school_uuid ?? schoolUuid,
      class_name: assignment?.class_name ?? "", section_name: assignment?.section_name ?? "",
      subject_name: assignment?.subject_name ?? "" };
  });

  const latestLogByAssignment = new Map<string, any>();
  const latestLogTime = (log: any) => {
    const time = new Date(log.created_at ?? log.log_date ?? "").getTime();
    return Number.isFinite(time) ? time : 0;
  };
  for (const log of logs) {
    const key = String(log.teacher_assignment_uuid ?? "");
    const current = latestLogByAssignment.get(key);
    if (!current || latestLogTime(log) > latestLogTime(current)) latestLogByAssignment.set(key, log);
  }
  const latestLogIds = Array.from(new Set(Array.from(latestLogByAssignment.values())
    .map((row: any) => row.id).filter(Boolean)));
  let feedback: any[] = [];
  if (latestLogIds.length) {
    const feedbackResult = await supabase.from("student_daily_feedback").select(
      "id,daily_log_uuid,student_uuid,submitted_at,teacher_uuid,school_uuid,class_name,section_name,subject_name,topic_name,understanding_level,concepts_not_understood,has_doubt"
    ).eq("school_uuid", schoolUuid).in("daily_log_uuid", latestLogIds);
    if (feedbackResult.error) throw feedbackResult.error;
    feedback = feedbackResult.data ?? [];
  }

  return { schoolUuid, schoolName, teachers, assignments, students, logs, feedback, doubts: [], doubtsLoadFailed: false };
}


export type SchoolIntelligenceRefreshDomain = "structure" | "logs" | "feedback" | "doubts";

/**
 * Refresh only the evidence domain(s) invalidated by a School Overview event.
 * The returned raw object is immutable and complete: untouched evidence is
 * retained from the last committed raw snapshot, while dependent feedback is
 * refreshed together with logs. Callers must commit this raw object and the
 * snapshot built from it as one pair.
 */
export async function refreshSchoolIntelligenceRawDomains(
  previous: SchoolIntelligenceRawData,
  domains: SchoolIntelligenceRefreshDomain[],
  startDate?: string,
  endDate?: string,
): Promise<SchoolIntelligenceRawData> {
  const identity = requireSchoolIdentity();
  if (!identity.schoolUuid || identity.schoolUuid !== previous.schoolUuid) {
    throw new Error("School identity changed; reload School Overview before refreshing evidence.");
  }
  const requested = new Set(domains);
  if (!requested.size) return previous;
  const supabase = getClient();
  let nextTeachers = previous.teachers ?? [];
  let nextAssignments = previous.assignments ?? [];
  let nextStudents = previous.students ?? [];

  if (requested.has("structure")) {
    const [teacherResult, assignmentResult, studentResult] = await Promise.all([
      supabase.from("teachers_master")
        .select("teacher_uuid,full_name,school_uuid,subject,is_active")
        .eq("school_uuid", previous.schoolUuid),
      supabase.from("teacher_classroom_assignments")
        .select("id,teacher_uuid,school_uuid,academic_year,is_active,class_name,section_name,subject_name")
        .eq("school_uuid", previous.schoolUuid)
        .eq("is_active", true),
      supabase.from("students_master")
        .select("student_uuid,student_name,school_uuid,school_name,class_name,section_name")
        .eq("school_uuid", previous.schoolUuid),
    ]);
    if (teacherResult.error) throw teacherResult.error;
    if (assignmentResult.error) throw assignmentResult.error;
    if (studentResult.error) throw studentResult.error;
    nextTeachers = teacherResult.data ?? [];
    nextAssignments = assignmentResult.data ?? [];
    nextStudents = studentResult.data ?? [];
    if (nextStudents.length === 0 && previous.schoolName) {
      const fallback = await supabase.from("students_master")
        .select("student_uuid,student_name,school_uuid,school_name,class_name,section_name")
        .eq("school_name", previous.schoolName);
      if (fallback.error) throw fallback.error;
      nextStudents = fallback.data ?? [];
    }
    const signature = (rows: any[]) => rows.map((row: any) => [
      row.id, row.teacher_uuid, row.school_uuid, row.academic_year,
      row.is_active, row.class_name, row.section_name, row.subject_name,
    ].map(value => String(value ?? "")).join("|")).sort().join("\n");
    if (signature(nextAssignments) !== signature(previous.assignments ?? [])) {
      // Assignment additions, deactivations, transfers or metadata edits change
      // the authoritative evidence boundary and its classroom attribution.
      requested.add("logs");
      requested.add("feedback");
      requested.add("doubts");
    }
  }

  const assignmentIds = Array.from(new Set((nextAssignments ?? [])
    .filter((row: any) => row?.is_active === true)
    .map((row: any) => String(row?.id ?? "").trim()).filter(Boolean)));
  if (!assignmentIds.length) {
    // Preserve V9's empty-assignment rule: do not trigger any school-wide Live
    // query here. Empty evidence is authoritative for the current assignments.
    return { ...previous, teachers: nextTeachers, assignments: nextAssignments, students: nextStudents, logs: [], feedback: [], doubts: [], doubtsLoadFailed: false };
  }
  const withDates = (query: any, field: string) => {
    let next = query;
    if (startDate) next = next.gte(field, startDate);
    if (endDate) next = next.lte(field, endDate);
    return next;
  };
  let nextLogs = previous.logs ?? [];
  let nextFeedback = previous.feedback ?? [];
  let nextDoubts = previous.doubts ?? [];
  let doubtsLoadFailed = previous.doubtsLoadFailed;

  if (requested.has("logs")) {
    const logResult = await withDates(supabase.from("teacher_daily_logs").select(
      "id,teacher_assignment_uuid,chapter_name,topic_name,concepts_covered,page_from,page_to,homework_given,activity_conducted,teacher_notes,log_date,created_at,updated_at"
    ).in("teacher_assignment_uuid", assignmentIds), "log_date");
    if (logResult.error) throw logResult.error;
    const assignmentById = new Map((nextAssignments ?? []).map((a: any) => [String(a.id), a]));
    nextLogs = (logResult.data ?? []).map((log: any) => {
      const assignment: any = assignmentById.get(String(log.teacher_assignment_uuid ?? ""));
      return { ...log, teacher_uuid: assignment?.teacher_uuid ?? null,
        school_uuid: assignment?.school_uuid ?? previous.schoolUuid,
        class_name: assignment?.class_name ?? "", section_name: assignment?.section_name ?? "",
        subject_name: assignment?.subject_name ?? "" };
    });
    // Feedback is dependent on the refreshed log set; never combine new logs
    // with feedback belonging to a previous log snapshot.
    requested.add("feedback");
    requested.add("doubts");
  }

  if (requested.has("feedback")) {
    const logIds = Array.from(new Set(nextLogs.map((row: any) => String(row?.id ?? "").trim()).filter(Boolean)));
    if (!logIds.length) nextFeedback = [];
    else {
      let query = supabase.from("student_daily_feedback").select(
        "id,daily_log_uuid,student_uuid,submitted_at,teacher_uuid,school_uuid,class_name,section_name,subject_name,topic_name,understanding_level,concepts_not_understood,has_doubt"
      ).eq("school_uuid", previous.schoolUuid).in("daily_log_uuid", logIds);
      const feedbackResult = await query;
      if (feedbackResult.error) throw feedbackResult.error;
      nextFeedback = feedbackResult.data ?? [];
    }
  }

  if (requested.has("doubts")) {
    try {
      const doubtResult = await withDates(supabase.from("pending_teacher_doubts").select(
        "id,student_uuid,student_name,teacher_assignment_uuid,daily_log_uuid,status,student_response,school_name,class_name,section_name,subject_name,previous_topic_name,previous_difficult_concept,log_date,doubt_resolved,revision_checked_at,created_at"
      ).in("teacher_assignment_uuid", assignmentIds), "log_date");
      if (doubtResult.error) throw doubtResult.error;
      nextDoubts = doubtResult.data ?? [];
      doubtsLoadFailed = false;
    } catch (error: any) {
      // Match the original repository's optional Loop-2 fail-soft contract.
      nextDoubts = previous.doubts ?? [];
      doubtsLoadFailed = true;
      console.error("SCHOOL OVERVIEW TARGETED DOUBT REFRESH FAILED; retaining last valid doubt evidence.", error);
    }
  }

  return { ...previous, teachers: nextTeachers, assignments: nextAssignments, students: nextStudents, logs: nextLogs, feedback: nextFeedback,
    doubts: nextDoubts, doubtsLoadFailed };
}

/* =========================================================
   CLASSROOM VERIFICATION METRICS
   ---------------------------------------------------------
   Used by School Overview to verify teacher reward / voucher
   performance for the selected timeline without changing the
   existing school-intelligence snapshot contract.
   ========================================================= */

export interface SchoolClassroomSupplementalMetric {
  assignmentUuid: string;
  className: string;
  sectionName: string;
  subjectName: string;
  totalStudents: number;
  classHealthPercentage: number;
  healthLectureCount: number;
  healthPercentageSum: number;
  eligibleStudentObservations: number;
  responseStudentObservations: number;
  completeStudentObservations: number;
  partialStudentObservations: number;
  didntUnderstandStudentObservations: number;
  responseRate: number;
  understandingRate: number;
  partialUnderstandingRate: number;
  didntUnderstandRate: number;
}

function sameClassValue(a: unknown, b: unknown) {
  return String(a ?? "").trim().toLowerCase() ===
    String(b ?? "").trim().toLowerCase();
}

function normalizeConcept(value: unknown) {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function getEffectiveUnderstandingLevel(
  feedback: any,
  doubts: any[]
) {
  const COMPLETE = "I completely understood.";
  const PARTIAL = "I partially understood.";
  const NONE = "I didn't understand.";

  const original = feedback?.understanding_level;

  if (original !== PARTIAL && original !== NONE) {
    return original;
  }

  const concepts = Array.isArray(feedback?.concepts_not_understood)
    ? feedback.concepts_not_understood.filter(Boolean)
    : [];

  if (concepts.length === 0) return original;

  const matches = doubts.filter((doubt) => {
    const sameLog =
      String(doubt.daily_log_uuid ?? "") ===
      String(feedback?.daily_log_uuid ?? "");
    const sameStudent =
      String(doubt.student_uuid ?? "") ===
      String(feedback?.student_uuid ?? "");
    const doubtConcept = normalizeConcept(
      doubt.previous_difficult_concept ??
        doubt.doubt_concept ??
        doubt.previous_topic_name
    );

    return (
      sameLog &&
      sameStudent &&
      concepts.some(
        (concept: string) => normalizeConcept(concept) === doubtConcept
      )
    );
  });

  if (matches.length === 0) return original;

  const unresolvedConcepts = concepts.filter((concept: string) => {
    const normalizedConcept = normalizeConcept(concept);

    return !matches.some((doubt) => {
      const doubtConcept = normalizeConcept(
        doubt.previous_difficult_concept ??
          doubt.doubt_concept ??
          doubt.previous_topic_name
      );

      if (doubtConcept !== normalizedConcept) return false;

      return !isDoubtResolved(doubt);
    });
  });

  return unresolvedConcepts.length === 0 ? COMPLETE : original;
}

export async function getSchoolClassroomSupplementalMetrics(
  startDate?: string,
  endDate?: string
): Promise<SchoolClassroomSupplementalMetric[]> {
  const raw = await getSchoolIntelligenceRawData(
    startDate,
    endDate
  );

  // This is a presentation-specific metric for each assignment (class +
  // section + subject). It intentionally uses the same current-state Live
  // evidence contract as the main School Overview snapshot, while retaining
  // the existing fail-open behavior if the optional Live infrastructure is
  // unavailable.
  let effectiveFeedback = raw.feedback;
  let effectiveDoubts = raw.doubts;
  try {
    const liveRows = await getSchoolIntelligenceCurrentStateLiveRows(
      raw.schoolUuid,
    );
    const feedbackLiveRows = await getSchoolIntelligenceLiveRows(
      raw.schoolUuid,
      startDate,
      endDate,
    );
    effectiveFeedback = mergeFeedbackUnderstandingLevels(
      raw.feedback,
      feedbackLiveRows
    );
    effectiveDoubts = mergePendingDoubtsWithLiveLedgerForReportingPeriod(
      raw.doubts,
      liveRows,
      { startDate, endDateInclusive: endDate },
    );
  } catch (liveError) {
    console.error(
      "SCHOOL SUPPLEMENTAL LIVE OVERLAY FAILED — ORIGINAL METRICS PRESERVED",
      liveError
    );
  }

  const getEffectiveLevel = (feedback: any) =>
    getEffectiveUnderstandingLevel(feedback, effectiveDoubts);
  return raw.assignments
    .filter((assignment: any) => assignment.is_active !== false)
    .map((assignment: any) => {
      const assignmentUuid = String(assignment.id ?? "");
      const assignmentLogs = raw.logs.filter(
        (log: any) =>
          String(log.teacher_assignment_uuid ?? "") === assignmentUuid
      );


      const classroomStudents = raw.students.filter(
        (student: any) =>
          sameClassValue(student.class_name, assignment.class_name) &&
          sameClassValue(student.section_name, assignment.section_name)
      );

      const totalStudents = new Set(
        classroomStudents
          .map((student: any) => student.student_uuid)
          .filter(Boolean)
      ).size;

      const lectureMetrics = assignmentLogs.map((log: any) =>
        calculateLearningLectureMetrics({
          studentUuids: classroomStudents.map((student: any) => student.student_uuid),
          feedback: effectiveFeedback.filter(
            (feedback: any) =>
              String(feedback.daily_log_uuid ?? "") === String(log.id ?? ""),
          ),
          getUnderstandingLevel: getEffectiveLevel,
        }),
      );
      const aggregate = aggregateLearningLectureMetrics(lectureMetrics);

      const classHealthPercentage = aggregate.classHealthPercentage;
      const healthLectureCount = aggregate.lectureCount;

      return {
        assignmentUuid,
        className: String(assignment.class_name ?? ""),
        sectionName: String(assignment.section_name ?? ""),
        subjectName: String(assignment.subject_name ?? ""),
        totalStudents,
        classHealthPercentage,
        healthLectureCount,
        healthPercentageSum: aggregate.healthPercentageSum,
        eligibleStudentObservations: aggregate.eligibleStudentObservations,
        responseStudentObservations: aggregate.responseStudentObservations,
        completeStudentObservations: aggregate.completeStudentObservations,
        partialStudentObservations: aggregate.partialStudentObservations,
        didntUnderstandStudentObservations: aggregate.didntUnderstandStudentObservations,
        responseRate: aggregate.responseRate,
        understandingRate: aggregate.understandingRate,
        partialUnderstandingRate: aggregate.partialRate,
        didntUnderstandRate: aggregate.didntUnderstandRate,
      };
    });
}
