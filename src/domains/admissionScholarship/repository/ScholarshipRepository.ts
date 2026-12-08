import { getSupabaseClient } from "../../../supabaseClient";
import { requireSchoolIdentity } from "../../../services/identityService";
import type { ScholarshipApplicant, ScholarshipFeeReport, ScholarshipFeeRow, ScholarshipPreview, ScholarshipSchedule } from "../types/ScholarshipContract";

function context() {
  const identity = requireSchoolIdentity();
  const db = getSupabaseClient();
  if (!identity.schoolUuid || !db) throw new Error("School session is unavailable.");
  return { db: db as any, schoolUuid: identity.schoolUuid, schoolName: identity.schoolName || "School" };
}

export async function loadScholarshipSchoolContext() {
  const { db, schoolUuid, schoolName } = context();
  const { data, error } = await db.from("schools_master").select("school_name").eq("school_uuid",schoolUuid).maybeSingle();
  if (error) throw new Error(error.message || "Unable to load school details.");
  return { schoolUuid, schoolName: data?.school_name || schoolName };
}

export async function searchScholarshipApplicants(search: string): Promise<ScholarshipApplicant[]> {
  const { db, schoolUuid } = context();
  let query = db.from("admission_applicants")
    .select("applicant_uuid,student_name,admission_class,age,created_at")
    .eq("school_uuid",schoolUuid)
    .order("student_name",{ascending:true})
    .order("applicant_uuid",{ascending:true})
    .limit(100);
  const term = search.trim().replace(/[\\%_]/g,"");
  if (term) query = query.ilike("student_name",`%${term}%`);
  const { data,error } = await query;
  if (error) throw new Error(error.message || "Unable to search applicant profiles.");
  return (data ?? []) as ScholarshipApplicant[];
}


// Mirrors the database coupon-eligibility predicate for Application History.
// Use one PostgREST statement with INNER joins so eligibility is evaluated from
// one database snapshot and cannot be lost to independently-latest reports,
// offset pagination, non-unique report ordering, or page-size configuration.
// The generate-coupon RPC remains the final authority.
export async function loadScholarshipCouponEligibility(applicantUuid: string): Promise<boolean> {
  const { db, schoolUuid } = context();
  const { data, error } = await db.from("admission_challenge_runs")
    .select("run_uuid,admission_six_dimension_reports!inner(report_uuid),admission_academic_challenge_reports!inner(report_uuid)")
    .eq("school_uuid", schoolUuid)
    .eq("applicant_uuid", applicantUuid)
    .eq("run_status", "completed")
    // Match the database coupon-generation predicate exactly: both child reports
    // must belong to this same run, applicant and school. The nested relationship
    // already joins each report to run_uuid; these filters also reject inconsistent
    // child rows whose denormalized applicant/school identity does not match.
    .eq("admission_six_dimension_reports.applicant_uuid", applicantUuid)
    .eq("admission_six_dimension_reports.school_uuid", schoolUuid)
    .eq("admission_academic_challenge_reports.applicant_uuid", applicantUuid)
    .eq("admission_academic_challenge_reports.school_uuid", schoolUuid)
    .limit(1);
  if (error) throw new Error(error.message || "Unable to verify Scholarship eligibility from completed Student Health Analysis runs.");
  return (data ?? []).length > 0;
}

export async function loadScholarshipCoupon(applicantUuid:string) {
  const { db,schoolUuid } = context();
  const { data,error } = await db.from("admission_scholarship_coupons")
    .select("coupon_uuid,coupon_code,created_at")
    .eq("school_uuid",schoolUuid).eq("applicant_uuid",applicantUuid).maybeSingle();
  if (error) throw new Error(error.message || "Unable to load the scholarship coupon.");
  return data;
}

export async function generateScholarshipCoupon(applicantUuid:string) {
  const { db } = context();
  const { data,error } = await db.rpc("admission_scholarship_generate_coupon",{p_applicant_uuid:applicantUuid});
  if (error) throw new Error(error.message || "Unable to generate the scholarship coupon.");
  return Array.isArray(data) ? data[0] : data;
}

export async function loadScholarshipSchedule():Promise<ScholarshipSchedule|null> {
  const { db,schoolUuid } = context();
  // One SECURITY DEFINER RPC returns schedule metadata and all twelve rows from
  // one SQL statement/snapshot; separate SELECTs could combine version N metadata
  // with version N+1 fee rows during a concurrent administrator save.
  const { data:schedule,error } = await db.rpc("admission_scholarship_get_fee_schedule",{p_school_uuid:schoolUuid});
  if (error) throw new Error(error.message || "Unable to load the saved fee structure.");
  if (!schedule) return null;
  const rows = schedule.rows ?? [];
  if (!Array.isArray(rows) || rows.length !== 12) throw new Error("The saved fee structure is incomplete. It must contain exactly 12 class rows; no values were substituted.");
  const expected = ["1st","2nd","3rd","4th","5th","6th","7th","8th","9th","10th","11th","12th"];
  const labels = rows.map((row:any)=>row.class_label);
  const labelSet = new Set(labels);
  if (labelSet.size !== 12 || expected.some(label=>!labelSet.has(label)) || labels.some((label:string)=>!expected.includes(label))) {
    throw new Error("The saved fee structure does not contain exactly one row for every class from 1st through 12th. No values were substituted.");
  }
  return {...schedule,rows:rows as ScholarshipFeeRow[]};
}

export async function saveScholarshipSchedule(input:{startMonth:number;startYear:number;endMonth:number;endYear:number;rows:ScholarshipFeeRow[];expectedScheduleVersion:number|null}) {
  const { db,schoolUuid } = context();
  const { data,error } = await db.rpc("admission_scholarship_save_fee_schedule",{
    p_school_uuid:schoolUuid,p_start_month:input.startMonth,p_start_year:input.startYear,p_end_month:input.endMonth,p_end_year:input.endYear,p_rows:input.rows,
    p_expected_schedule_version:input.expectedScheduleVersion
  });
  if (error) throw new Error(error.message || "Unable to save the school fee structure.");
  return Array.isArray(data) ? data[0] : data;
}

export async function previewScholarshipFee(applicantUuid:string,couponCode:string):Promise<ScholarshipPreview> {
  const { db } = context();
  const { data,error } = await db.rpc("admission_scholarship_preview_fee",{p_applicant_uuid:applicantUuid,p_coupon_code:couponCode});
  if (error) throw new Error(error.message || "Unable to prepare the scholarship fee report.");
  return (Array.isArray(data) ? data[0] : data) as ScholarshipPreview;
}

export async function saveScholarshipFeeReport(applicantUuid:string,couponCode:string,couponBenefit:number,requestKey:string,expectedScheduleUuid:string,expectedScheduleVersion:number) {
  const { db } = context();
  const { data,error } = await db.rpc("admission_scholarship_save_fee_report",{
    p_applicant_uuid:applicantUuid,p_coupon_code:couponCode,p_coupon_benefit:couponBenefit,p_request_key:requestKey,
    p_expected_schedule_uuid:expectedScheduleUuid,p_expected_schedule_version:expectedScheduleVersion
  });
  if (error) throw new Error(error.message || "Unable to save the scholarship fee report.");
  return Array.isArray(data) ? data[0] : data;
}

export async function loadScholarshipFeeReports(applicantUuid:string):Promise<ScholarshipFeeReport[]> {
  const { db } = context();
  // Return the complete applicant history from one server-side SQL statement.
  // A JSONB scalar avoids PostgREST's table-row cap and offset-page drift.
  const { data,error } = await db.rpc("admission_scholarship_list_fee_reports",{
    p_applicant_uuid:applicantUuid
  });
  if (error) throw new Error(error.message || "Unable to load saved scholarship fee reports.");
  if (!Array.isArray(data)) throw new Error("Scholarship fee report history returned an invalid response.");
  return data as ScholarshipFeeReport[];
}
