import { getSupabaseClient } from "../supabaseClient";
import { requireIdentity } from "../services/identityService";

/* ============================================================
   TYPES
============================================================ */

export interface StudentDailyLectureLog {
  id: string;
  teacher_assignment_uuid: string;
  teacher_uuid?: string;

  teacher_name?: string;

  school_uuid?: string;
  school_name?: string;
  class_name?: string;
  section_name?: string;

  subject_name?: string;
  topic_name?: string;
  chapter_name?: string | null;
  cross_question_text?: string | null;
  cross_question_image_path?: string | null;
  cross_question_image_url?: string | null;
  cross_question_options?: string[] | null;
  cross_question_correct_index?: number | null;
  concepts_covered?: string[];

  page_from?: number;
  page_to?: number;

  homework_given?: boolean;
  activity_conducted?: string | boolean;
  teacher_notes?: string;

  log_date?: string;
  created_at?: string;
  updated_at?: string;
}

interface StudentAcademicContext {
  studentUuid: string;
  schoolUuid: string;
  schoolName: string;
  className: string;
  sectionName: string;
}

const LOG_SELECT = `
  id,
  teacher_assignment_uuid,
  chapter_name,
  cross_question_text,
  cross_question_image_path,
  cross_question_options,
  cross_question_correct_index,
  topic_name,
  concepts_covered,
  page_from,
  page_to,
  homework_given,
  activity_conducted,
  teacher_notes,
  log_date
`;

const ASSIGNMENT_SELECT = `
  id,
  teacher_uuid,
  school_uuid,
  class_name,
  section_name,
  subject_name
`;

// A page can ask for the same student context/assignment set several
// times (daily feed, subject dropdown, credit summary). Keep the
// resolved values for this browser session so those calls do not
// repeatedly hit students_master and teacher_classroom_assignments.
let cachedContext: StudentAcademicContext | null = null;
let cachedContextStudentUuid = "";
let cachedContextPromise: Promise<StudentAcademicContext | null> | null = null;
let cachedAssignmentsKey = "";
let cachedAssignments: any[] | null = null;
let cachedAssignmentsPromise: Promise<any[]> | null = null;
let cachedLectureLogs: any[] | null = null;
let cachedLectureLogsStudentUuid = "";
let cachedLectureLogsPromise: Promise<any[]> | null = null;

/* ============================================================
   SHARED STUDENT CONTEXT

   The old implementation performed:
   student -> school -> assignments -> logs -> teacher query #1
   -> teacher query #2 -> teacher query #3 ...

   The teacher lookups were the biggest avoidable N+1 cost.
   This helper keeps the same identity resolution while allowing
   the rest of the repository to batch the database work.
============================================================ */

async function getStudentAcademicContext(strict = false): Promise<StudentAcademicContext | null> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    if (strict) throw new Error("Student context could not be loaded: Supabase is not configured.");
    return null;
  }

  const identity = requireIdentity();

  if (
    !strict &&
    cachedContext &&
    cachedContextStudentUuid === identity.studentUuid
  ) {
    return cachedContext;
  }

  if (cachedContextPromise && !strict) {
    return await cachedContextPromise;
  }

  const loadContext = async () => {
    const { data: student, error: studentError } = await (supabase as any)
      .from("students_master")
      .select("student_uuid,school_uuid,school_name,class_name,section_name")
      .eq("student_uuid", identity.studentUuid)
      .single();

    if (studentError || !student) {
      console.error("STUDENT FETCH ERROR", studentError);
      if (strict) throw new Error(`Student context could not be loaded: ${studentError?.message ?? "student profile was not found."}`);
      return null;
    }

    let schoolUuid = student.school_uuid ?? "";

    if (!schoolUuid && student.school_name) {
      const { data: school, error: schoolError } = await (supabase as any)
        .from("schools_master")
        .select("school_uuid")
        .eq("school_name", student.school_name)
        .single();

      if (schoolError || !school) {
        console.error("SCHOOL FETCH ERROR", schoolError);
        if (strict) throw new Error(`Student school context could not be loaded: ${schoolError?.message ?? "school record was not found."}`);
        return null;
      }

      schoolUuid = school.school_uuid;
    }

    if (!schoolUuid) {
      console.error("STUDENT SCHOOL UUID MISSING");
      if (strict) throw new Error("Student context could not be loaded: school UUID is missing.");
      return null;
    }

    const context: StudentAcademicContext = {
      studentUuid: identity.studentUuid,
      schoolUuid: String(schoolUuid),
      schoolName: student.school_name ?? "",
      className: student.class_name ?? "",
      sectionName: student.section_name ?? "",
    };

    // Strict feature reads are isolated from the legacy shared cache. A
    // Chapter Breakdown refresh must never seed or replace another portal
    // consumer's cached student context.
    if (!strict) {
      cachedContext = context;
      cachedContextStudentUuid = identity.studentUuid;
    }

    return context;
  };

  if (strict) return await loadContext();
  cachedContextPromise = loadContext();
  try {
    return await cachedContextPromise;
  } finally {
    cachedContextPromise = null;
  }
}

async function getStudentAssignments(
  context: StudentAcademicContext,
  strict = false
) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    if (strict) throw new Error("Student assignments could not be loaded: Supabase is not configured.");
    return [];
  }

  const cacheKey = `${context.schoolUuid}|${context.className}|${context.sectionName}`;

  if (!strict && cachedAssignments && cachedAssignmentsKey === cacheKey) {
    return cachedAssignments;
  }

  if (cachedAssignmentsPromise && !strict) {
    return await cachedAssignmentsPromise;
  }

  const loadAssignments = async () => {
    const { data, error } = await (supabase as any)
      .from("teacher_classroom_assignments")
      .select(ASSIGNMENT_SELECT)
      .eq("school_uuid", context.schoolUuid)
      .eq("class_name", context.className)
      .eq("section_name", context.sectionName)
      .eq("is_active", true);

    if (error) {
      console.error("ASSIGNMENT FETCH ERROR", error);
      if (strict) throw new Error(`Student assignments could not be loaded: ${error.message}`);
      return [];
    }

    const assignments = data ?? [];

    // Keep opt-in strict reads independent of the legacy shared assignment
    // cache; only the original non-strict path may populate it.
    if (!strict) {
      cachedAssignments = assignments;
      cachedAssignmentsKey = cacheKey;
    }

    return assignments;
  };

  if (strict) return await loadAssignments();
  cachedAssignmentsPromise = loadAssignments();
  try {
    return await cachedAssignmentsPromise;
  } finally {
    cachedAssignmentsPromise = null;
  }
}

async function enrichLogsWithTeacherNames(
  logs: any[],
  assignments: any[],
  fallbackSchoolName = ""
) {
  const supabase = getSupabaseClient();
  if (!supabase || logs.length === 0) return logs;

  const assignmentMap = new Map(
    assignments.map((assignment: any) => [
      String(assignment.id),
      assignment,
    ])
  );

  const teacherUuids = Array.from(
    new Set(
      logs
        .map((log: any) => {
          const assignment = assignmentMap.get(
            String(log.teacher_assignment_uuid)
          );
          return assignment?.teacher_uuid ?? log.teacher_uuid ?? null;
        })
        .filter(Boolean)
        .map(String)
    )
  );

  const teacherMap = new Map<string, string>();

  if (teacherUuids.length > 0) {
    const { data: teachers, error } = await (supabase as any)
      .from("teachers_master")
      .select("teacher_uuid,full_name")
      .in("teacher_uuid", teacherUuids);

    if (error) {
      console.warn("TEACHER BATCH FETCH FAILED", error);
    } else {
      for (const teacher of teachers ?? []) {
        teacherMap.set(
          String(teacher.teacher_uuid),
          teacher.full_name ?? "Teacher"
        );
      }
    }
  }

  const imageLogs = await Promise.all((logs ?? []).map(async (log: any) => {
    if (!log.cross_question_image_path) return log;
    try {
      const { data, error } = await supabase.storage
        .from("daily-log-cross-questions")
        .createSignedUrl(String(log.cross_question_image_path), 60 * 60);
      if (error) throw error;
      return { ...log, cross_question_image_url: data?.signedUrl ?? null };
    } catch (error) {
      console.warn("CROSS QUESTION SIGNED IMAGE URL FAILED", error);
      return { ...log, cross_question_image_url: null };
    }
  }));

  return imageLogs.map((log: any) => {
    const assignment = assignmentMap.get(
      String(log.teacher_assignment_uuid)
    );

    const teacherUuid =
      assignment?.teacher_uuid ??
      log.teacher_uuid ??
      "";

    return {
      ...log,
      teacher_uuid: teacherUuid,
      school_uuid:
        assignment?.school_uuid ??
        log.school_uuid ??
        "",
      school_name:
        log.school_name ??
        fallbackSchoolName ??
        "",
      class_name:
        assignment?.class_name ??
        log.class_name ??
        "",
      section_name:
        assignment?.section_name ??
        log.section_name ??
        "",
      subject_name:
        assignment?.subject_name ??
        log.subject_name ??
        "",
      teacher_name:
        teacherMap.get(String(teacherUuid)) ??
        log.teacher_name ??
        "Teacher",
    };
  });
}

/* ============================================================
   DAILY LECTURE LOGS
============================================================ */

export async function getStudentDailyLectureLogs(
  forceRefresh = false,
  options: { strict?: boolean } = {},
) {
  const strict = options.strict === true;
  const supabase = getSupabaseClient();
  if (!supabase) {
    if (strict) throw new Error("Student lesson records could not be loaded: Supabase is not configured.");
    return [];
  }

  const context = await getStudentAcademicContext(strict);
  if (!context) {
    if (strict) throw new Error("Student lesson records could not be loaded: student context is unavailable.");
    return [];
  }

  if (
    !forceRefresh &&
    cachedLectureLogs &&
    cachedLectureLogsStudentUuid === context.studentUuid
  ) {
    return cachedLectureLogs;
  }

  if (cachedLectureLogsPromise && !strict) {
    return await cachedLectureLogsPromise;
  }

  const loadLectureLogs = async () => {
    const assignments = await getStudentAssignments(context, strict);
    if (assignments.length === 0) {
      if (!strict) {
        cachedLectureLogs = [];
        cachedLectureLogsStudentUuid = context.studentUuid;
      }
      return [];
    }

    const assignmentIds = assignments
      .map((item: any) => item.id)
      .filter(Boolean);

    const { data: logs, error: logsError } = await (supabase as any)
      .from("teacher_daily_logs")
      .select(LOG_SELECT)
      .in("teacher_assignment_uuid", assignmentIds)
      .order("log_date", { ascending: false });

    if (logsError) {
      console.error("LECTURE LOG FETCH ERROR", logsError);
      if (strict) throw new Error(`Student lesson records could not be loaded: ${logsError.message}`);
      return [];
    }

    const enrichedLogs = await enrichLogsWithTeacherNames(
      logs ?? [],
      assignments,
      context.schoolName
    );

    // Strict feature reads never seed or overwrite the legacy lesson cache.
    if (!strict) {
      cachedLectureLogs = enrichedLogs;
      cachedLectureLogsStudentUuid = context.studentUuid;
    }

    return enrichedLogs;
  };

  if (strict) return await loadLectureLogs();
  cachedLectureLogsPromise = loadLectureLogs();
  try {
    return await cachedLectureLogsPromise;
  } finally {
    cachedLectureLogsPromise = null;
  }
}

/* ============================================================
   CLASSROOM DATE NORMALIZATION
============================================================ */

function getIndiaCalendarDateKey(value?: unknown) {
  const source =
    value === undefined
      ? new Date()
      : value;

  const parsed =
    source instanceof Date
      ? source
      : new Date(String(source));

  if (Number.isNaN(parsed.getTime())) return "";

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(parsed);

  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";

  return `${year}-${month}-${day}`;
}

function toIndiaCalendarDateKey(value: unknown) {
  if (value === null || value === undefined) return "";

  const raw = String(value).trim();
  if (!raw) return "";

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return raw;
  }

  return getIndiaCalendarDateKey(raw);
}

/*
   Historical statement queries may contain timestamp-style legacy rows.
   Daily Log publication now writes the classroom business date as YYYY-MM-DD.
*/
function getIndiaDateRangeUtc(startDate: string, endDate: string) {
  const start = new Date(`${startDate}T00:00:00+05:30`);
  const endExclusive = new Date(`${endDate}T00:00:00+05:30`);

  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);

  return {
    startIso: start.toISOString(),
    endExclusiveIso: endExclusive.toISOString(),
  };
}

/* ============================================================
   TODAY'S DAILY LECTURE LOGS
============================================================ */

export async function getTodaysLectureLogs() {
  /*
   * Force-refresh this path because a teacher can publish while the
   * student portal session is already open. The daily feed must not
   * serve a stale module-level lecture-log cache.
   */
  const logs = await getStudentDailyLectureLogs(true);
  const today = getIndiaCalendarDateKey();

  if (!today) return [];

  const todaysLogs = (logs ?? []).filter((log: any) => {
    const logDateKey = toIndiaCalendarDateKey(log.log_date);
    const createdDateKey = toIndiaCalendarDateKey(log.created_at);

    if (logDateKey === today) return true;

    // Compatibility fallback for historical timestamp-style rows.
    return logDateKey !== today && createdDateKey === today;
  });

  console.log(
    "DAILY LECTURE LOGS — TODAY FILTER",
    {
      today,
      totalLogs: logs.length,
      matchedCount: todaysLogs.length,
    }
  );

  return todaysLogs;
}

/* ============================================================
   SUBJECT OPTIONS
============================================================ */

export async function getStudentSubjects() {
  // Subjects must come from subjects for which the student has actually
  // received at least one teacher_daily_logs record — not merely from
  // classroom assignments.
  const logs = await getStudentDailyLectureLogs();

  const subjects: string[] = Array.from(
    new Set(
      (logs ?? [])
        .map((log: any) => String(log.subject_name ?? "").trim())
        .filter((subject: string) => Boolean(subject))
    )
  );

  return subjects.sort((a, b) => a.localeCompare(b));
}

/* ============================================================
   FEEDBACK STATEMENT DATA

   This is intentionally a dedicated fetch path. The statement is
   generated only after the student clicks Fetch Feedback Records,
   so opening Daily Feedback does not pay this historical-query cost.
============================================================ */

export async function getStudentFeedbackStatementData(
  startDate: string,
  endDate: string,
  subjectName: string
) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return { logs: [], feedback: [] };
  }

  const context = await getStudentAcademicContext();
  if (!context) {
    return { logs: [], feedback: [] };
  }

  const assignments = await getStudentAssignments(context);
  if (assignments.length === 0) {
    return { logs: [], feedback: [] };
  }

  const assignmentIds = assignments
    .map((item: any) => item.id)
    .filter(Boolean);

  const { startIso, endExclusiveIso } = getIndiaDateRangeUtc(
    startDate,
    endDate
  );

  // Fetch the records from the same teacher_daily_logs source that powers
  // the daily lecture feed. Do not select/filter on teacher_uuid or
  // subject_name here because those are resolved from the assignment.
  const { data: rawLogs, error: logsError } = await (supabase as any)
    .from("teacher_daily_logs")
    .select(LOG_SELECT)
    .in("teacher_assignment_uuid", assignmentIds)
    .gte("log_date", startIso)
    .lt("log_date", endExclusiveIso)
    .order("log_date", { ascending: true });

  if (logsError) {
    console.error("FEEDBACK STATEMENT LOG FETCH ERROR", logsError);
    throw logsError;
  }

  const enrichedLogs = await enrichLogsWithTeacherNames(
    rawLogs ?? [],
    assignments,
    context.schoolName
  );

  const logRows = enrichedLogs.filter((log: any) =>
    String(log.subject_name ?? "").trim() === String(subjectName).trim()
  );

  const logIds = logRows
    .map((log: any) => log.id)
    .filter(Boolean);

  if (logIds.length === 0) {
    return { logs: [], feedback: [] };
  }

  const { data: feedback, error: feedbackError } = await (supabase as any)
    .from("student_daily_feedback")
    .select(
      "id,daily_log_uuid,understanding_level,concepts_not_understood,submitted_at,additional_note"
    )
    .eq("student_uuid", context.studentUuid)
    .in("daily_log_uuid", logIds);

  if (feedbackError) {
    console.error("FEEDBACK STATEMENT RESPONSE FETCH ERROR", feedbackError);
    throw feedbackError;
  }

  return {
    logs: logRows,
    feedback: feedback ?? [],
  };
}

/* ============================================================
   CONTINUOUS CALENDAR
============================================================ */

export async function getStudentMonthlyLectureLogs() {
  return await getStudentDailyLectureLogs();
}

/* ============================================================
   PROGRESS TRACKER
============================================================ */

export async function getProgressTrackerData() {
  return null;
}

/* ============================================================
   STUDENT FEEDBACK
============================================================ */

export async function submitStudentLectureFeedback() {
  return null;
}

/* ============================================================
   V11 MULTI CROSS QUESTION READS
   Additive only: legacy Daily Log reads remain unchanged.
============================================================ */

export async function getStudentMultiCrossQuestions(dailyLogUuids: string[]) {
  const supabase = getSupabaseClient();
  const ids = Array.from(new Set(dailyLogUuids.filter(Boolean)));
  if (!supabase || ids.length === 0) return [];

  const { data, error } = await (supabase as any).rpc("tp_v11_multi_get_student_cross_questions", {
    p_daily_log_uuids: ids,
  });
  if (error) throw error;

  const rows = Array.isArray(data) ? data : [];
  const withImages = await Promise.all(rows.map(async (row: any) => {
    if (!row.image_path) return row;
    try {
      const { data: signed, error: signedError } = await supabase.storage
        .from("daily-log-cross-questions")
        .createSignedUrl(String(row.image_path), 60 * 60);
      if (signedError) throw signedError;
      return { ...row, image_url: signed?.signedUrl ?? null };
    } catch (imageError) {
      console.warn("MULTI CROSS QUESTION SIGNED IMAGE URL FAILED", imageError);
      return { ...row, image_url: null };
    }
  }));

  return withImages;
}

export async function getStudentMultiCrossQuestionAttempts(dailyLogUuids: string[]) {
  const supabase = getSupabaseClient();
  const ids = Array.from(new Set(dailyLogUuids.filter(Boolean)));
  if (!supabase || ids.length === 0) return [];

  const { data, error } = await (supabase as any).rpc("tp_v11_multi_get_student_cross_question_attempts", {
    p_daily_log_uuids: ids,
  });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}
