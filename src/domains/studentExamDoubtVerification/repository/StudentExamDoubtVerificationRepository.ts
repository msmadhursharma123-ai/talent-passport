import { getSupabaseClient } from "../../../supabaseClient";
import { requireIdentity } from "../../../services/identityService";
import {
  resolveStudentRaisedDoubts,
} from "../../studentExamRaisedDoubtResolution/repository/StudentResolveRaisedDoubtRepository";
import type {
  StudentExamDoubtVerificationAttempt,
  StudentExamDoubtVerificationQuestion,
  StudentExamDoubtVerificationResolution,
  StudentExamDoubtVerificationSession,
  StudentExamDoubtVerificationSessionStatus,
} from "../types/StudentExamDoubtVerificationTypes";

function client() {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  return supabase as any;
}

function clean(value: unknown) {
  return String(value ?? "").trim();
}

function mapQuestion(row: any): StudentExamDoubtVerificationQuestion {
  return {
    id: clean(row.question_uuid ?? row.id),
    daily_log_uuid: clean(row.daily_log_uuid),
    question_order: Number(row.question_order),
    question_type: String(row.question_type) as StudentExamDoubtVerificationQuestion["question_type"],
    question_text:
      row.question_text == null ? null : String(row.question_text),
    image_path: row.image_path == null ? null : String(row.image_path),
    options: Array.isArray(row.options)
      ? row.options.map((value: unknown) => String(value))
      : row.options == null
        ? null
        : [],
  };
}

async function signImages(
  rows: any[],
): Promise<StudentExamDoubtVerificationQuestion[]> {
  const supabase = client();

  return Promise.all(
    rows.map(async (row) => {
      const question = mapQuestion(row);
      if (!question.image_path) return question;

      try {
        const { data, error } = await supabase.storage
          .from("daily-log-cross-questions")
          .createSignedUrl(question.image_path, 60 * 60);
        if (error) throw error;
        return { ...question, image_url: data?.signedUrl ?? null };
      } catch (error) {
        console.warn("STUDENT EXAM DOUBT VERIFICATION IMAGE URL FAILED", error);
        return { ...question, image_url: null };
      }
    }),
  );
}

function mapAttempt(row: any): StudentExamDoubtVerificationAttempt {
  return {
    verification_session_uuid: clean(row.verification_session_uuid),
    pending_doubt_uuid: clean(row.pending_doubt_uuid) || null,
    live_row_id: clean(row.live_row_id) || null,
    daily_log_uuid: clean(row.daily_log_uuid),
    question_uuid: clean(row.question_uuid),
    student_uuid: clean(row.student_uuid),
    question_order: Number(row.question_order),
    selected_value: clean(row.selected_value),
    is_correct: row.is_correct === true,
    attempted_at: row.attempted_at,
    resolution_status: row.resolution_status ?? null,
    cooldown_until: row.cooldown_until ?? null,
  };
}

function toAttempts(rows: any[]) {
  const attempts: Record<string, StudentExamDoubtVerificationAttempt> = {};
  for (const row of rows) {
    if (row.question_uuid == null || row.selected_value == null) continue;
    const attempt = mapAttempt(row);
    if (attempt.question_uuid) attempts[attempt.question_uuid] = attempt;
  }
  return attempts;
}

function rpcError(error: any) {
  const code = clean(error?.code);
  const message = clean(error?.message);
  const details = clean(error?.details);
  const hint = clean(error?.hint);
  const value = Object.assign(new Error(message || "The Cross Question verification request failed."), {
    code,
    details,
    hint,
    cooldownUntil: clean(error?.cooldownUntil) || details || null,
  });
  return value;
}

export async function getStudentExamDoubtVerificationSession(
  resolution: StudentExamDoubtVerificationResolution,
): Promise<StudentExamDoubtVerificationSession> {
  const identity = requireIdentity();
  const studentUuid = clean(identity.studentUuid);
  if (!studentUuid) throw new Error("Student identity is missing.");

  const canonicalRowId = clean(resolution.canonicalRowId);
  if (!canonicalRowId) throw new Error("The selected Exam Preparation doubt is invalid.");

  const { data, error } = await client().rpc("tp_exam_doubt_verification_v5_get", {
    p_resolution: {
      canonical_row_id: canonicalRowId,
      pending_doubt_id: clean(resolution.pendingDoubtId) || null,
      live_row_id: clean(resolution.liveRowId) || null,
    },
  });

  if (error) {
    throw rpcError(error);
  }

  const rows = Array.isArray(data) ? data : [];
  if (!rows.length) {
    throw new Error("Verification questions could not be loaded.");
  }

  const first = rows[0];
  const sessionStatus = String(first.session_status) as StudentExamDoubtVerificationSessionStatus;
  const questionRows = rows.filter((row: any) => row.question_uuid != null);
  const questions = await signImages(questionRows);

  return {
    verification_session_uuid: clean(first.verification_session_uuid),
    pending_doubt_uuid: clean(first.pending_doubt_uuid) || null,
    live_row_id: clean(first.live_row_id) || null,
    daily_log_uuid: clean(first.daily_log_uuid),
    question_set_fingerprint: clean(first.question_set_fingerprint),
    session_status: sessionStatus,
    cooldown_until: first.cooldown_until ?? null,
    questions,
    attempts: toAttempts(questionRows),
  };
}

export type StudentExamDoubtVerificationLegacyCapability =
  | "LEGACY_FALLBACK"
  | "NOT_LEGACY";

export async function tryResolveHistoricalExamDoubt(
  resolution: StudentExamDoubtVerificationResolution,
): Promise<StudentExamDoubtVerificationLegacyCapability> {
  const identity = requireIdentity();
  const studentUuid = clean(identity.studentUuid);
  if (!studentUuid) throw new Error("Student identity is missing.");

  if (clean(resolution.studentUuid) !== studentUuid) {
    throw new Error("The selected doubt does not belong to the signed-in student.");
  }

  const { data, error } = await client().rpc(
    "tp_exam_doubt_verification_v5_get_legacy_capability",
    {
      p_resolution: {
        canonical_row_id: clean(resolution.canonicalRowId),
        pending_doubt_id: clean(resolution.pendingDoubtId) || null,
        live_row_id: clean(resolution.liveRowId) || null,
        student_uuid: studentUuid,
        teacher_assignment_uuid: clean(resolution.teacherAssignmentUuid),
        subject_name: clean(resolution.subjectName),
        topic_name: clean(resolution.topicName),
        subtopic_name: clean(resolution.subtopicName),
        canonical_date: clean(resolution.canonicalDate),
      },
    },
  );

  if (error) throw rpcError(error);

  const row = Array.isArray(data) ? data[0] : data;
  const capability = clean(row?.capability).toUpperCase();
  if (capability !== "LEGACY_FALLBACK" && capability !== "NOT_LEGACY") {
    throw new Error("Historical Exam Doubt compatibility could not be verified safely.");
  }

  if (capability !== "LEGACY_FALLBACK") return "NOT_LEGACY";

  const result = await resolveStudentRaisedDoubts([resolution]);

  // The canonical resolver returns a JSON object, not the raw resolutions
  // array. Fail closed unless the response proves that this exact canonical
  // identity was resolved. Never treat a truthy/unknown response as success.
  const response =
    result && typeof result === "object" && !Array.isArray(result)
      ? result as { resolved_count?: unknown; resolutions?: unknown }
      : null;
  const resolutionResults = Array.isArray(response?.resolutions)
    ? response.resolutions
    : [];
  const resolvedCount = response?.resolved_count;
  const confirmed = resolutionResults.length === 1
    && typeof resolvedCount === "number"
    && Number.isInteger(resolvedCount)
    && resolvedCount === 1
    && resolutionResults[0]?.resolved === true
    && clean(resolutionResults[0]?.canonical_row_id) === clean(resolution.canonicalRowId)
    && clean(resolutionResults[0]?.pending_doubt_id) === clean(resolution.pendingDoubtId)
    && clean(resolutionResults[0]?.live_row_id) === clean(resolution.liveRowId);

  if (!confirmed) {
    throw new Error("Exam Canonical resolution did not confirm the exact selected doubt.");
  }

  return "LEGACY_FALLBACK";
}

export async function recordStudentExamDoubtVerificationAttempt(
  sessionUuid: string,
  questionUuid: string,
  selectedValue: string,
): Promise<StudentExamDoubtVerificationAttempt> {
  const { data, error } = await client().rpc(
    "tp_exam_doubt_verification_v5_record_attempt",
    {
      p_verification_session_uuid: clean(sessionUuid),
      p_question_uuid: clean(questionUuid),
      p_selected_value: selectedValue,
    },
  );

  if (error) throw rpcError(error);

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.question_uuid) {
    throw new Error("The Cross Question answer could not be confirmed.");
  }

  return mapAttempt(row);
}
