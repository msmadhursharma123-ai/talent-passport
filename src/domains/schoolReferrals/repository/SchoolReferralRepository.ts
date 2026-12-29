import { getSupabaseClient } from "../../../supabaseClient";
import type { SchoolReferralInput, SchoolReferralRow } from "../types";

const TABLE = "school_referral_requests";

export async function submitSchoolReferral(input: SchoolReferralInput): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("The school database is not configured. Please contact the school administrator.");

  // Actor identity, school identity, actor name/class and submission identity
  // are derived and verified by the V29 SECURITY DEFINER RPC from auth.uid().
  // The browser never supplies a trusted submission key or authoritative actor snapshot.
  const { data, error } = await supabase.rpc("submit_school_referral_v29", {
    p_payload: {
      referrerType: input.referrerType,
      relationship: input.relationship,
      referredStudentName: input.referredStudentName.trim(),
      currentClass: input.currentClass,
      currentSchool: input.currentSchool.trim(),
      fatherName: input.fatherName.trim(),
      fatherContact: input.fatherContact,
      motherName: input.motherName.trim(),
      motherContact: input.motherContact,
      reasons: [...input.reasons].sort(),
    },
  });
  if (error) throw error;
  if (typeof data !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data)) {
    throw new Error("The server did not confirm a valid referral submission. Please retry.");
  }
}

/**
 * Server-side filtering plus bounded keyset pages avoids transferring the whole
 * school history or relying on offset positions that shift during concurrent inserts.
 * A short page is a valid page; the next cursor is derived from the last returned row.
 */
export interface SchoolReferralFilters {
  search?: string;
  referrerType?: "student" | "teacher" | "all";
  currentClass?: string | "all";
  createdAfter?: string;
  createdBefore?: string;
}

export interface SchoolReferralPageCursor {
  createdAt: string;
  referralUuid: string;
}

export interface SchoolReferralPage {
  rows: SchoolReferralRow[];
  totalCount: number;
  nextCursor: SchoolReferralPageCursor | null;
}

export async function loadSchoolReferralRequests(
  schoolUuid: string,
  filters: SchoolReferralFilters = {},
  cursor: SchoolReferralPageCursor | null = null,
  knownTotalCount: number | null = null,
): Promise<SchoolReferralPage> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("The school database is not configured.");

  const applyFilters = (query: any) => {
    let filtered = query.eq("school_uuid", schoolUuid);
    const term = (filters.search ?? "").trim().replace(/[%,_()]/g, " ");
    if (term) filtered = filtered.ilike("referred_student_name", `%${term}%`);
    if (filters.referrerType && filters.referrerType !== "all") filtered = filtered.eq("referrer_type", filters.referrerType);
    if (filters.currentClass && filters.currentClass !== "all") filtered = filtered.eq("current_class", filters.currentClass);
    if (filters.createdAfter) filtered = filtered.gte("created_at", filters.createdAfter);
    if (filters.createdBefore) filtered = filtered.lt("created_at", filters.createdBefore);
    return filtered;
  };

  const columns = "referral_uuid,school_uuid,referrer_type,referrer_name,referrer_class,relationship,referred_student_name,current_class,current_school,father_name,father_contact,mother_name,mother_contact,reasons,created_at";
  let query = applyFilters(supabase.from(TABLE)
    .select(columns, cursor === null ? { count: "exact" } : undefined)
    .order("created_at", { ascending: false })
    .order("referral_uuid", { ascending: false })
    .limit(101));

  if (cursor) {
    query = query.or(`created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},referral_uuid.lt.${cursor.referralUuid})`);
  }

  const { data, error, count } = await query;
  if (error) throw error;
  const fetchedRows = (data ?? []) as SchoolReferralRow[];
  const hasMore = fetchedRows.length > 100;
  const rows = fetchedRows.slice(0, 100);

  // The first-page count and first-page rows are returned by one PostgREST
  // request. Later page availability is determined by a 101st sentinel row,
  // never by a count from a separate request/snapshot. A late-committing insert
  // can make a displayed snapshot count stale, but cannot prematurely stop the
  // keyset scan because the count is not used as its continuation condition.
  const countSnapshot = cursor === null || knownTotalCount === null
    ? (count ?? 0)
    : knownTotalCount;
  const resolvedTotalCount = Math.max(countSnapshot, rows.length);
  const nextCursor = hasMore && rows.length
    ? { createdAt: rows[rows.length - 1].created_at, referralUuid: rows[rows.length - 1].referral_uuid }
    : null;

  return { rows, totalCount: resolvedTotalCount, nextCursor };
}


export async function recordDailySchoolReferralActiveTime(input: {
  actorType: "student" | "teacher";
  localDate: string;
  sessionToken: string;
  visible: boolean;
}): Promise<number> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("The school database is not configured.");
  const { data, error } = await supabase.rpc("record_school_referral_active_time_v31", {
    p_actor_type: input.actorType,
    p_local_date: input.localDate,
    p_session_token: input.sessionToken,
    p_visible: input.visible,
  });
  if (error) throw error;
  const rawTotal = typeof data === "number"
    ? data
    : typeof data === "string" && /^\d+$/.test(data)
      ? Number(data)
      : NaN;
  if (!Number.isSafeInteger(rawTotal) || rawTotal < 0) {
    throw new Error("The active-time service returned an invalid duration.");
  }
  const total = rawTotal;
  return total;
}

export type DailySchoolReferralPromptState = "pending" | "shown" | null;
export interface DailySchoolReferralLease {
  state: DailySchoolReferralPromptState;
  leaseToken: string | null;
  leaseExpiresAt: string | null;
}

export async function claimDailySchoolReferralPrompt(input: {
  actorType: "student" | "teacher";
  localDate: string;
  createIfMissing?: boolean;
}): Promise<DailySchoolReferralLease> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("The school database is not configured.");
  const { data, error } = await supabase.rpc("claim_school_referral_prompt_v29", {
    p_actor_type: input.actorType,
    p_local_date: input.localDate,
    p_create_if_missing: input.createIfMissing ?? false,
  });
  if (error) throw error;
  const rows = Array.isArray(data) ? data : data == null ? [] : [data];
  if (rows.length > 1) throw new Error("The prompt claim returned more than one row.");
  if (rows.length === 0) return { state: null, leaseToken: null, leaseExpiresAt: null };
  const row = rows[0] as Record<string, unknown>;
  const state = row.prompt_state;
  const leaseToken = row.lease_token;
  const leaseExpiresAt = row.lease_expires_at;
  if (state !== "pending" && state !== "shown") {
    throw new Error("The prompt claim returned an invalid state.");
  }
  if (leaseToken !== null && leaseToken !== undefined &&
      (typeof leaseToken !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leaseToken))) {
    throw new Error("The prompt claim returned an invalid lease token.");
  }
  if (leaseExpiresAt !== null && leaseExpiresAt !== undefined &&
      (typeof leaseExpiresAt !== "string" || !Number.isFinite(Date.parse(leaseExpiresAt)))) {
    throw new Error("The prompt claim returned an invalid lease expiry.");
  }
  const hasLeaseToken = typeof leaseToken === "string";
  const hasLeaseExpiry = typeof leaseExpiresAt === "string";
  if (hasLeaseToken !== hasLeaseExpiry) {
    throw new Error("The prompt claim returned an incomplete display lease.");
  }
  if (state === "shown" && (hasLeaseToken || hasLeaseExpiry)) {
    throw new Error("A completed prompt cannot retain a display lease.");
  }
  return {
    state,
    leaseToken: typeof leaseToken === "string" ? leaseToken : null,
    leaseExpiresAt: typeof leaseExpiresAt === "string" ? leaseExpiresAt : null,
  };
}

export async function acknowledgeDailySchoolReferralPromptRendered(input: {
  actorType: "student" | "teacher";
  localDate: string;
  leaseToken: string;
}): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("The school database is not configured.");
  const { data, error } = await supabase.rpc("ack_school_referral_prompt_rendered_v29", {
    p_actor_type: input.actorType,
    p_local_date: input.localDate,
    p_lease_token: input.leaseToken,
  });
  if (error) throw error;
  if (data === true) return true;
  if (data === false) return false;
  throw new Error("The prompt render acknowledgement returned an invalid response.");
}


export async function renewDailySchoolReferralPromptLease(input: {
  actorType: "student" | "teacher";
  localDate: string;
  leaseToken: string;
}): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("The school database is not configured.");
  const { data, error } = await supabase.rpc("renew_school_referral_prompt_v29", {
    p_actor_type: input.actorType,
    p_local_date: input.localDate,
    p_lease_token: input.leaseToken,
  });
  if (error) throw error;
  if (data === true) return true;
  if (data === false) return false;
  throw new Error("The prompt lease renewal returned an invalid response.");
}

export type DailySchoolReferralPromptResponse = "yes" | "no" | "dismissed";

export async function respondDailySchoolReferralPrompt(input: {
  actorType: "student" | "teacher";
  localDate: string;
  leaseToken: string;
  response: DailySchoolReferralPromptResponse;
}): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("The school database is not configured.");
  const { data, error } = await supabase.rpc("respond_school_referral_prompt_v29", {
    p_actor_type: input.actorType,
    p_local_date: input.localDate,
    p_lease_token: input.leaseToken,
    p_response: input.response,
  });
  if (error) throw error;
  if (data === true) return true;
  if (data === false) return false;
  throw new Error("The prompt response returned an invalid response.");
}
