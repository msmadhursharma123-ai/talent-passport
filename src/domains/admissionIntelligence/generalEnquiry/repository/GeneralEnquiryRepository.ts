import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "../../../../supabaseClient";
import { requireSchoolIdentity } from "../../../../services/identityService";
import type {
  GeneralEnquiryClass,
  GeneralEnquiryInput,
  GeneralEnquiryPage,
  GeneralEnquiryPageRequest,
  GeneralEnquiryRow,
  GeneralEnquiryStatus,
} from "../types/GeneralEnquiry";

interface GeneralEnquiryTable {
  Row: GeneralEnquiryRow;
  Insert: Partial<GeneralEnquiryRow> & Pick<GeneralEnquiryRow, "school_uuid" | "code_no" | "submission_key" | "student_name" | "current_class" | "admission_class" | "father_name" | "father_number" | "visit_at">;
  Update: Partial<Pick<GeneralEnquiryRow, "status" | "updated_at">>;
  Relationships: [];
}
interface GeneralEnquiryDatabase {
  public: {
    Tables: { school_general_enquiries: GeneralEnquiryTable };
    Views: Record<string, never>;
    Functions: {
      create_school_general_enquiry_v5: {
        Args: {
          p_submission_key: string;
          p_student_name: string;
          p_current_class: GeneralEnquiryClass;
          p_father_name: string;
          p_father_number: string;
          p_visit_at: string;
          p_school_prefix: string;
        };
        Returns: GeneralEnquiryRow[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

type TypedClient = SupabaseClient<GeneralEnquiryDatabase>;
const SCHOOL_TIME_ZONE = "Asia/Kolkata";
const PAGE_SIZE = 100;
const CLASS_VALUES: readonly GeneralEnquiryClass[] = ["1st","2nd","3rd","4th","5th","6th","7th","8th","9th","10th","11th","12th"];

function context(): { schoolUuid: string; supabase: TypedClient } {
  const school = requireSchoolIdentity();
  if (!school.schoolUuid) throw new Error("School identity is missing its school UUID.");
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  return { schoolUuid: school.schoolUuid, supabase: client as unknown as TypedClient };
}

function normalizePhone(value: string): string {
  return value.replace(/[\s()-]/g, "");
}

function schoolPrefix(name: string): string {
  const words = name.normalize("NFKD").replace(/[^a-zA-Z0-9 ]/g, " ").trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 4).map(word => word[0]).join("") : (words[0] ?? "SCH").slice(0, 4);
  return (letters || "SCH").toUpperCase().slice(0, 8);
}

export function nextAdmissionClass(currentClass: GeneralEnquiryClass): string {
  const current = Number.parseInt(currentClass, 10);
  if (current === 12) return "Post-12th / Higher Education";
  const next = current + 1;
  const suffix = next === 1 ? "st" : next === 2 ? "nd" : next === 3 ? "rd" : "th";
  return `${next}${suffix}`;
}

export function indiaLocalDateTimeToIso(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("Choose a valid appointment date and time.");
  const [, y, mo, d, h, mi] = match;
  const year = Number(y), month = Number(mo), day = Number(d), hour = Number(h), minute = Number(mi);
  const utc = Date.UTC(year, month - 1, day, hour, minute) - 330 * 60 * 1000;
  const date = new Date(utc);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: SCHOOL_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  if (get("year") !== y || get("month") !== mo || get("day") !== d || get("hour") !== h || get("minute") !== mi) {
    throw new Error("The selected appointment date and time is invalid for the school timezone.");
  }
  return date.toISOString();
}

export function indiaDateBoundaryIso(date: string, endExclusive = false): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) throw new Error("Choose a valid date range.");
  const target = endExclusive ? new Date(Date.UTC(year, month - 1, day + 1)) : new Date(Date.UTC(year, month - 1, day));
  const nextDate = `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}-${String(target.getUTCDate()).padStart(2, "0")}`;
  return indiaLocalDateTimeToIso(`${nextDate}T00:00`);
}

export function getIndiaTodayDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: SCHOOL_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export async function createGeneralEnquiry(
  input: GeneralEnquiryInput,
  schoolName: string,
  submissionKey: string,
): Promise<GeneralEnquiryRow> {
  const { supabase } = context();
  const studentName = input.studentName.trim();
  const fatherName = input.fatherName.trim();
  const fatherNumber = normalizePhone(input.fatherNumber);
  if (!studentName || studentName.length > 120) throw new Error("Enter a valid student name (maximum 120 characters).");
  if (!fatherName || fatherName.length > 120) throw new Error("Enter a valid father name (maximum 120 characters).");
  if (!/^\+?[0-9]{10,15}$/.test(fatherNumber)) throw new Error("Enter a valid father contact number (10–15 digits, optional leading +).");
  if (!input.currentClass || !CLASS_VALUES.includes(input.currentClass)) throw new Error("Select a valid current class.");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionKey)) throw new Error("The secure submission identifier is invalid. Please retry.");
  const visitAt = indiaLocalDateTimeToIso(input.visitAt);
  if (new Date(visitAt).getTime() <= Date.now()) throw new Error("Choose an appointment time later than the current school time.");
  const { data, error } = await supabase.rpc("create_school_general_enquiry_v5", {
    p_submission_key: submissionKey,
    p_student_name: studentName,
    p_current_class: input.currentClass,
    p_father_name: fatherName,
    p_father_number: fatherNumber,
    p_visit_at: visitAt,
    p_school_prefix: schoolPrefix(schoolName),
  }).single();
  if (error) throw new Error(error.message || "Unable to save this enquiry.");
  if (!data) throw new Error("The database did not return the saved enquiry.");
  return data as GeneralEnquiryRow;
}

export async function listGeneralEnquiriesPage(request: GeneralEnquiryPageRequest): Promise<GeneralEnquiryPage> {
  const { schoolUuid, supabase } = context();
  const limit = Math.min(Math.max(request.limit ?? PAGE_SIZE, 1), PAGE_SIZE);
  let query = supabase.from("school_general_enquiries").select("*").eq("school_uuid", schoolUuid)
    .order("created_at", { ascending: false }).order("enquiry_uuid", { ascending: false }).limit(limit + 1);
  const term = request.search.trim().replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ");
  if (request.admissionClass !== "ALL") query = query.eq("admission_class", request.admissionClass);
  if (request.status !== "ALL") query = query.eq("status", request.status);
  if (request.createdFrom) query = query.gte("created_at", request.createdFrom);
  if (request.createdBefore) query = query.lt("created_at", request.createdBefore);
  // PostgREST receives one combined OR expression so search and cursor
  // predicates cannot overwrite one another as duplicate `or` parameters.
  const searchExpression = term ? `or(student_name.ilike.%${term}%,father_name.ilike.%${term}%)` : "";
  const cursorExpression = request.cursor
    ? `or(created_at.lt.${request.cursor.createdAt},and(created_at.eq.${request.cursor.createdAt},enquiry_uuid.lt.${request.cursor.enquiryUuid}))`
    : "";
  if (searchExpression && cursorExpression) query = query.or(`and(${searchExpression},${cursorExpression})`);
  else if (searchExpression) query = query.or(searchExpression.slice(3, -1));
  else if (cursorExpression) query = query.or(cursorExpression.slice(3, -1));
  const { data, error } = await query;
  if (error) throw new Error(error.message || "Unable to load enquiries.");
  const fetched = (data ?? []) as GeneralEnquiryRow[];
  const hasMore = fetched.length > limit;
  const rows = hasMore ? fetched.slice(0, limit) : fetched;
  const last = rows[rows.length - 1];
  return { rows, nextCursor: hasMore && last ? { createdAt: last.created_at, enquiryUuid: last.enquiry_uuid } : null };
}

export async function updateGeneralEnquiryStatus(
  enquiryUuid: string,
  status: GeneralEnquiryStatus,
  expectedUpdatedAt: string,
): Promise<GeneralEnquiryRow> {
  const { schoolUuid, supabase } = context();
  if (!["booked", "visited", "not_visited", "denied"].includes(status)) throw new Error("Invalid enquiry status.");
  const { data, error } = await supabase.from("school_general_enquiries")
    .update({ status })
    .eq("enquiry_uuid", enquiryUuid).eq("school_uuid", schoolUuid).eq("updated_at", expectedUpdatedAt)
    .select("*").maybeSingle();
  if (error) throw new Error(error.message || "Unable to update enquiry status.");
  if (!data) throw new Error("This enquiry was changed in another session. Reload the latest row and try again.");
  return data as GeneralEnquiryRow;
}
