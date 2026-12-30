import { getSupabaseClient } from "../../../supabaseClient";
import type { ClassSectionOption, FeedbackRecord, FeedbackStatus, FeedbackStudentIdentity, FeedbackType, RespondentType } from "../types";

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const db = getSupabaseClient();
  if (!db) throw new Error("Supabase is not configured.");
  const { data, error } = await (db as any).rpc(name, args);
  if (error) throw error;
  return data as T;
}

export const getFeedbackSubmissionOwnerId = async (): Promise<string> => {
  const db = getSupabaseClient();
  if (!db) throw new Error("Supabase is not configured.");
  const { data, error } = await db.auth.getUser();
  if (error || !data?.user?.id) throw new Error("Your authenticated session could not be verified. Please sign in again.");
  return data.user.id;
};

export const getFeedbackStudentIdentity = async (): Promise<FeedbackStudentIdentity> => {
  const rows = await rpc<FeedbackStudentIdentity[]>("get_my_feedback_student_identity_v2", {});
  if (!Array.isArray(rows) || rows.length !== 1) {
    throw new Error("Verified student identity could not be resolved.");
  }
  return rows[0];
};

export const submitFeedbackComplaint = (input: { submissionId: string; respondent: RespondentType; type: FeedbackType; regarding: string; explanation: string }) =>
  rpc<string>("submit_student_feedback_complaint_v2", { p_respondent_type: input.respondent, p_query_type: input.type, p_regarding: input.regarding, p_explanation: input.explanation, p_submission_id: input.submissionId });

export const listMyFeedbackHistory = (limit = 25, before: { createdAt: string; id: string } | null = null) =>
  rpc<FeedbackRecord[]>("list_my_feedback_complaints_v2", { p_limit: limit, p_before_created_at: before?.createdAt ?? null, p_before_id: before?.id ?? null });

export interface InboxFilters { search: string; className: string; sectionName: string; type: string; regarding: string; fromDate: string | null; toDateExclusive: string | null; status: string; limit: number; before: { createdAt: string; id: string } | null; }
export const listFeedbackInbox = (f: InboxFilters) =>
  rpc<FeedbackRecord[]>("list_feedback_complaints_inbox_page_v2", { p_search: f.search, p_class_name: f.className, p_section_name: f.sectionName, p_query_type: f.type, p_regarding: f.regarding, p_from_date: f.fromDate, p_to_date_exclusive: f.toDateExclusive, p_status: f.status, p_before_created_at: f.before?.createdAt ?? null, p_before_id: f.before?.id ?? null, p_limit: f.limit });

export const listReviewerClassSections = () => rpc<ClassSectionOption[]>("list_feedback_reviewer_class_sections_v2", {});
export const getFeedbackUnreadCount = () => rpc<number>("count_unread_feedback_complaints_v2", {});
export const markFeedbackRead = (id: string) => rpc<boolean>("mark_feedback_complaint_read_v2", { p_feedback_id: id });
export const setFeedbackStatus = (id: string, status: FeedbackStatus) => rpc<boolean>("set_feedback_complaint_status_v2", { p_feedback_id: id, p_status: status });
