export type FeedbackType = "feedback" | "complaint";
export type RespondentType = "Father" | "Mother" | "Student" | "Brother" | "Sister" | "Grandfather" | "Grandmother" | "Uncle" | "Aunt";
export type FeedbackStatus = "open" | "closed";
export const RESPONDENTS: RespondentType[] = ["Father", "Mother", "Student", "Brother", "Sister", "Grandfather", "Grandmother", "Uncle", "Aunt"];
export const FEEDBACK_REGARDING = ["Bullying and teasing", "Campus security", "Classroom disruption", "Co-curricular activities", "Communication gaps", "discipline", "Homework and Workload", "Individual attention", "Lab and library access", "Lack of counseling", "Learning support in academics", "Medical care", "Participation balance", "Route and timing delays", "Selection bias", "Skill development", "Staff conduct", "Teacher behaviour", "Teacher-student rapport", "Teaching quality", "Unfair punishment", "Vehicle safety", "Washroom and campus hygiene"];
export interface FeedbackRecord { id: string; created_at: string; student_name: string; class_name: string; section_name: string; respondent_type: RespondentType; query_type: FeedbackType; regarding: string; explanation: string; status: FeedbackStatus; is_read: boolean; }
export interface ClassSectionOption { class_name: string; section_name: string; }

export interface FeedbackStudentIdentity { student_name: string; school_name: string; }
