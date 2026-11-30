import type { StudentResolveRaisedDoubtResolution } from "../../studentExamRaisedDoubtResolution/types/StudentResolveRaisedDoubtTypes";

export type StudentExamDoubtVerificationSessionStatus =
  | "IN_PROGRESS"
  | "COOLDOWN"
  | "VERIFIED";

export type StudentExamDoubtVerificationResolutionStatus =
  | "RECORDED"
  | "FAILED"
  | "VERIFIED"
  | "INVALIDATED";

export type StudentExamDoubtVerificationQuestionType =
  | "MCQ"
  | "TRUE_FALSE"
  | "FILL_UPS"
  | "ONE_WORD";

export interface StudentExamDoubtVerificationQuestion {
  id: string;
  daily_log_uuid: string;
  question_order: number;
  question_type: StudentExamDoubtVerificationQuestionType;
  question_text: string | null;
  image_path: string | null;
  image_url?: string | null;
  options: string[] | null;
}

export interface StudentExamDoubtVerificationAttempt {
  verification_session_uuid: string;
  pending_doubt_uuid: string | null;
  live_row_id: string | null;
  daily_log_uuid: string;
  question_uuid: string;
  student_uuid: string;
  question_order: number;
  selected_value: string;
  is_correct: boolean;
  attempted_at?: string;
  resolution_status?: StudentExamDoubtVerificationResolutionStatus | null;
  cooldown_until?: string | null;
}

export interface StudentExamDoubtVerificationSession {
  verification_session_uuid: string;
  pending_doubt_uuid: string | null;
  live_row_id: string | null;
  daily_log_uuid: string;
  question_set_fingerprint: string;
  session_status: StudentExamDoubtVerificationSessionStatus;
  cooldown_until: string | null;
  questions: StudentExamDoubtVerificationQuestion[];
  attempts: Record<string, StudentExamDoubtVerificationAttempt>;
}

export type StudentExamDoubtVerificationResolution =
  StudentResolveRaisedDoubtResolution;
