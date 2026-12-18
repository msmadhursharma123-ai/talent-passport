import { getSupabaseClient } from "../../../supabaseClient";
import { requireSchoolIdentity } from "../../../services/identityService";
import { buildTeacherLiveStatus } from "../analytics/SchoolIntelligenceEngine";
import type { SchoolTeacherLiveStatus } from "../types/SchoolIntelligenceModels";

function indiaTodayKey(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/**
 * Narrow Teacher Intelligence loader. It fetches only the school roster, active
 * assignments and today's published logs required by buildTeacherLiveStatus.
 * It deliberately reuses the canonical projection function so teacher status,
 * lecture ordering and displayed fields remain identical to School Intelligence.
 */
export async function loadSchoolTeacherLiveStatus(): Promise<SchoolTeacherLiveStatus[]> {
  const identity = requireSchoolIdentity();
  const schoolUuid = String(identity.schoolUuid ?? "").trim();
  if (!schoolUuid) throw new Error("Authenticated school UUID is missing.");
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const db = supabase as any;

  const [teacherResult, assignmentResult] = await Promise.all([
    db.from("teachers_master")
      .select("teacher_uuid,full_name,school_uuid,subject,is_active")
      .eq("school_uuid", schoolUuid),
    db.from("teacher_classroom_assignments")
      .select("id,teacher_uuid,school_uuid,academic_year,is_active,class_name,section_name,subject_name")
      .eq("school_uuid", schoolUuid).eq("is_active", true),
  ]);
  if (teacherResult.error) throw teacherResult.error;
  if (assignmentResult.error) throw assignmentResult.error;

  const teachers = teacherResult.data ?? [];
  const assignments = assignmentResult.data ?? [];
  const assignmentIds = assignments.map((row: any) => String(row.id ?? "").trim()).filter(Boolean);
  let logs: any[] = [];
  if (assignmentIds.length) {
    const today = indiaTodayKey();
    const logResult = await db.from("teacher_daily_logs")
      .select("id,teacher_assignment_uuid,chapter_name,topic_name,concepts_covered,page_from,page_to,homework_given,activity_conducted,teacher_notes,log_date,created_at,updated_at")
      .in("teacher_assignment_uuid", assignmentIds)
      .eq("log_date", today);
    if (logResult.error) throw logResult.error;
    const assignmentById = new Map(assignments.map((row: any) => [String(row.id), row]));
    logs = (logResult.data ?? []).map((log: any) => {
      const assignment = assignmentById.get(String(log.teacher_assignment_uuid ?? ""));
      return {
        ...log,
        teacher_uuid: assignment?.teacher_uuid ?? null,
        school_uuid: assignment?.school_uuid ?? schoolUuid,
        class_name: assignment?.class_name ?? "",
        section_name: assignment?.section_name ?? "",
        subject_name: assignment?.subject_name ?? "",
      };
    });
  }

  return buildTeacherLiveStatus({
    schoolUuid, schoolName: String(identity.schoolName ?? ""),
    teachers, assignments, students: [], logs, feedback: [], doubts: [], doubtsLoadFailed: false,
  }) as SchoolTeacherLiveStatus[];
}
