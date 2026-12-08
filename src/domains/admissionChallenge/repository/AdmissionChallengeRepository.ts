import { getSupabaseClient } from "../../../supabaseClient";
import { requireSchoolIdentity } from "../../../services/identityService";
import { loadAdmissionReport } from "../../admissionIntelligence/repository/AdmissionApplicationRepository";
import type { ApplicantChoice, ChallengeReport } from "../types/ChallengeContract";

const PAGE_SIZE = 40;
function context() {
  const identity = requireSchoolIdentity();
  const db = getSupabaseClient();
  if (!identity.schoolUuid || !db) throw new Error("School session is unavailable.");
  return { db: db as any, schoolUuid: identity.schoolUuid };
}

export async function findChallengeApplicants(search: string, cursor: { created_at: string; applicant_uuid: string; watermark: string } | null, generation: number): Promise<{ rows: ApplicantChoice[]; hasMore: boolean; nextCursor: { created_at: string; applicant_uuid: string; watermark: string } | null; generation: number }> {
  const { db, schoolUuid } = context();
  const term = search.trim().replace(/[\\%_]/g, "");
  let query = db.from("admission_applicants")
    .select("applicant_uuid,student_name,age,admission_class,created_at")
    .eq("school_uuid", schoolUuid)
    .order("created_at", { ascending: false })
    .order("applicant_uuid", { ascending: true })
    .limit(PAGE_SIZE + 1);
  if (term) query = query.ilike("student_name", `%${term}%`);
  if (cursor) {
    query = query.lte("created_at", cursor.watermark)
      .or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},applicant_uuid.gt.${cursor.applicant_uuid})`);
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message || "Unable to search saved applicants.");
  const applicants = data ?? [];
  const hasMore = applicants.length > PAGE_SIZE;
  const pageRows = applicants.slice(0, PAGE_SIZE);
  if (!pageRows.length) return { rows: [], hasMore: false, nextCursor: null, generation };
  const ids = pageRows.map((row: any) => row.applicant_uuid);
  const eligibleByApplicant = new Map<string, string>();
  const completedApplicants = new Set<string>();
  const { data: completedRuns, error: completedError } = await db.from("admission_challenge_runs")
    .select("applicant_uuid")
    .eq("school_uuid", schoolUuid)
    .eq("run_status", "completed")
    .in("applicant_uuid", ids);
  if (completedError) throw new Error(completedError.message || "Unable to verify completed assessments.");
  for (const completed of completedRuns ?? []) completedApplicants.add(completed.applicant_uuid);
  // An unfinished Challenge run owns an immutable DNA snapshot. Keep that applicant
  // discoverable even if the source DNA report was later superseded or edited.
  // The start/resume RPC validates and returns the run-pinned snapshot authoritatively.
  const { data: openRuns, error: openRunError } = await db.from("admission_challenge_runs")
    .select("applicant_uuid,dna_report_uuid")
    .eq("school_uuid", schoolUuid)
    .eq("run_status", "open")
    .in("applicant_uuid", ids);
  if (openRunError) throw new Error(openRunError.message || "Unable to locate unfinished Challenge runs.");
  for (const run of openRuns ?? []) {
    if (!eligibleByApplicant.has(run.applicant_uuid)) eligibleByApplicant.set(run.applicant_uuid, run.dna_report_uuid);
  }
  // Scan every DNA report page in deterministic tuple order for applicants without
  // an unfinished run. The public DNA loader remains the authority for new-run eligibility.
  let reportCursor: { report_version: number; created_at: string; report_uuid: string } | null = null;
  while (true) {
    let reportQuery = db.from("admission_dna_reports").select("applicant_uuid,report_uuid,report_version,created_at")
      .eq("school_uuid", schoolUuid).in("applicant_uuid", ids)
      .order("report_version", { ascending: false }).order("created_at", { ascending: false }).order("report_uuid", { ascending: true })
      .limit(500);
    if (reportCursor) reportQuery = reportQuery.or(`report_version.lt.${reportCursor.report_version},and(report_version.eq.${reportCursor.report_version},created_at.lt.${reportCursor.created_at}),and(report_version.eq.${reportCursor.report_version},created_at.eq.${reportCursor.created_at},report_uuid.gt.${reportCursor.report_uuid})`);
    const { data: dnaRows, error: dnaError } = await reportQuery;
    if (dnaError) throw new Error(dnaError.message || "Unable to locate saved DNA reports.");
    const rows = dnaRows ?? [];
    if (!rows.length) break;
    for (const dna of rows) {
      if (eligibleByApplicant.has(dna.applicant_uuid)) continue;
      try { await loadAdmissionReport(dna.report_uuid); eligibleByApplicant.set(dna.applicant_uuid, dna.report_uuid); }
      catch (error) {
        const message = error instanceof Error ? error.message : String(error ?? "");
        if (message === "The saved DNA report is incomplete or uses an unsupported report version." ||
            message === "The requested saved report was not found.") {
          continue; // A known-invalid snapshot may fall back to an older saved report.
        }
        throw error; // Network, permission and database failures must not masquerade as ineligible DNA.
      }
    }
    if ([...ids].every((id: string) => eligibleByApplicant.has(id)) || rows.length < 500) break;
    const last = rows[rows.length - 1];
    reportCursor = { report_version: Number(last.report_version), created_at: last.created_at, report_uuid: last.report_uuid };
  }
  const eligible: ApplicantChoice[] = pageRows.filter((row: any) => eligibleByApplicant.has(row.applicant_uuid))
    .map((row: any) => ({
      ...row,
      report_uuid: eligibleByApplicant.get(row.applicant_uuid)!,
      assessment_completed: completedApplicants.has(row.applicant_uuid),
    }));
  const last = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && last ? { created_at: last.created_at, applicant_uuid: last.applicant_uuid, watermark: cursor?.watermark ?? pageRows[0].created_at } : null;
  return { rows: eligible, hasMore, nextCursor, generation };
}

export async function startOrResume(applicant: ApplicantChoice, stream: string | null) {
  const { db } = context();
  const { data, error } = await db.rpc("tp_challenge_start_or_resume_v3", {
    p_applicant_uuid: applicant.applicant_uuid,
    p_dna_report_uuid: applicant.report_uuid,
    p_admission_class: applicant.admission_class,
    p_senior_stream: stream,
  });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data[0] : data;
}

export async function beginModule(runUuid: string, module: "six" | "academic") {
  const { db } = context();
  const { data, error } = await db.rpc("tp_challenge_begin_module_v3", { p_run_uuid: runUuid, p_module: module });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data[0] : data;
}

export async function saveDraft(runUuid: string, module: "six" | "academic", responses: Record<string, string>) {
  const { db } = context();
  const { data, error } = await db.rpc("tp_challenge_save_draft_v3", { p_run_uuid: runUuid, p_module: module, p_responses: responses });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data[0] : data;
}

export async function submitModule(runUuid: string, module: "six" | "academic", responses: Record<string, string>) {
  const { db } = context();
  const { data, error } = await db.rpc("tp_challenge_submit_module_v3", { p_run_uuid: runUuid, p_module: module, p_responses: responses });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data[0] : data;
}

function validChallengeReport(module: "six" | "academic", snapshot: any): boolean {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return false;
  if (module === "six") {
    const baseValid = (snapshot.schemaVersion === "six-dimensions-report-v1" || snapshot.schemaVersion === "six-dimensions-report-v2") &&
      snapshot.responses && typeof snapshot.responses === "object" &&
      snapshot.dimensionObservations && typeof snapshot.dimensionObservations === "object";
    if (!baseValid) return false;
    if (snapshot.schemaVersion === "six-dimensions-report-v1") return snapshot.observationMode === "qualitative";
    return snapshot.observationMode === "reflective-rubric" && snapshot.dimensionScores && typeof snapshot.dimensionScores === "object" &&
      Number.isFinite(snapshot.scorePercent) && snapshot.scorePercent >= 0 && snapshot.scorePercent <= 100 &&
      Number.isInteger(snapshot.constructiveCount) && Number.isInteger(snapshot.developingCount) &&
      Number.isInteger(snapshot.practiceCount) && snapshot.questionCount === 6;
  }
  return snapshot.schemaVersion === "academic-challenge-report-v1" && Array.isArray(snapshot.reviewItems) &&
    Number.isInteger(snapshot.questionCount) && snapshot.questionCount > 0 &&
    Number.isInteger(snapshot.correctCount) && Number.isInteger(snapshot.unansweredCount);
}

async function latestValidReportForModule(db: any, schoolUuid: string, applicantUuid: string, module: "six" | "academic", dnaReportUuid?: string, runUuid?: string): Promise<ChallengeReport | null> {
  const table = module === "six" ? "admission_six_dimension_reports" : "admission_academic_challenge_reports";
  let cursor: { report_version: number; created_at: string; report_uuid: string } | null = null;
  while (true) {
    let query = db.from(table).select("report_uuid,run_uuid,applicant_uuid,dna_report_uuid,report_version,report_snapshot,created_at")
      .eq("school_uuid", schoolUuid).eq("applicant_uuid", applicantUuid)
      .order("report_version", { ascending: false }).order("created_at", { ascending: false }).order("report_uuid", { ascending: true })
      .limit(500);
    if (dnaReportUuid) query = query.eq("dna_report_uuid", dnaReportUuid);
    if (runUuid) query = query.eq("run_uuid", runUuid);
    if (cursor) query = query.or(`report_version.lt.${cursor.report_version},and(report_version.eq.${cursor.report_version},created_at.lt.${cursor.created_at}),and(report_version.eq.${cursor.report_version},created_at.eq.${cursor.created_at},report_uuid.gt.${cursor.report_uuid})`);
    const { data, error } = await query;
    if (error) throw new Error(error.message || `Unable to load ${module} challenge history.`);
    const rows = data ?? [];
    if (!rows.length) return null;
    for (const row of rows) if (validChallengeReport(module, row.report_snapshot)) return { ...row, module };
    if (rows.length < 500) return null;
    const last = rows[rows.length - 1];
    cursor = { report_version: Number(last.report_version), created_at: last.created_at, report_uuid: last.report_uuid };
  }
}

// Active combined viewer: both reports must belong to the exact DNA report pinned to this run.
export async function loadChallengeReports(runUuid: string, applicantUuid: string, dnaReportUuid: string): Promise<ChallengeReport[]> {
  const { db, schoolUuid } = context();
  const [six, academic] = await Promise.all([
    latestValidReportForModule(db, schoolUuid, applicantUuid, "six", dnaReportUuid, runUuid),
    latestValidReportForModule(db, schoolUuid, applicantUuid, "academic", dnaReportUuid, runUuid),
  ]);
  return [six, academic].filter((row): row is ChallengeReport => row !== null);
}

// Application History: latest valid Six and Academic reports are found independently by applicant.
// Each report retains its own dna_report_uuid; reports from different challenge runs are never implied to be paired.
export async function loadLatestChallengeHistoryReports(applicantUuid: string): Promise<ChallengeReport[]> {
  const { db, schoolUuid } = context();
  const [six, academic] = await Promise.all([
    latestValidReportForModule(db, schoolUuid, applicantUuid, "six"),
    latestValidReportForModule(db, schoolUuid, applicantUuid, "academic"),
  ]);
  const reports = [six, academic].filter((row): row is ChallengeReport => row !== null);
  return Promise.all(reports.map(async row => ({
    ...row,
    dna_snapshot: await loadAdmissionReport(row.dna_report_uuid),
  })));
}
