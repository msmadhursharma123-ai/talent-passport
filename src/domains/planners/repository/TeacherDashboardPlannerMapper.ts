import type { PlannerRecord, PlannerType, PlannerStatus } from "../types/PlannerModels";

/** Read-model mapper kept separate from PlannerRepository's private write mapper. */
export function mapRow(row: any): PlannerRecord {
  return {
    id: String(row.id),
    schoolUuid: String(row.school_uuid ?? ""),
    teacherUuid: String(row.teacher_uuid ?? ""),
    teacherName: String(row.teacher_name ?? "Teacher"),
    plannerType: row.planner_type as PlannerType,
    title: String(row.title ?? ""),
    templateKey: String(row.template_key ?? "default"),
    className: String(row.class_name ?? ""),
    sectionName: String(row.section_name ?? ""),
    subjectName: String(row.subject_name ?? ""),
    startDate: String(row.start_date ?? ""),
    endDate: String(row.end_date ?? ""),
    payload: (row.payload ?? {}) as PlannerRecord["payload"],
    status: row.status as PlannerStatus,
    reviewNote: String(row.review_note ?? ""),
    submittedAt: row.submitted_at ?? null,
    reviewedAt: row.reviewed_at ?? null,
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}
