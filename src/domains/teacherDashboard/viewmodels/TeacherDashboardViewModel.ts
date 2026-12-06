import { loadTeacherDashboardRawSnapshot } from "../repository/TeacherDashboardRepository";
import { buildTeacherDashboardSnapshot } from "../analytics/TeacherDashboardEngine";
import type { LoadTeacherDashboardInput, TeacherDashboardSnapshot } from "../types/TeacherDashboardModels";

/** One paired read + calculation boundary for the future Dashboard page. */
export async function loadTeacherDashboard(
  input: LoadTeacherDashboardInput,
): Promise<TeacherDashboardSnapshot> {
  const raw = await loadTeacherDashboardRawSnapshot(input);
  return buildTeacherDashboardSnapshot(raw);
}
