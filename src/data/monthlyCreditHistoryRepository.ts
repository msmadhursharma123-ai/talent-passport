import { getSupabaseClient } from "../supabaseClient";
import { requireIdentity } from "../services/identityService";


/**
 * Identity readiness probe for the monthly-history UI.
 * getCurrentStudent() can return null while authentication is still restoring,
 * and storage access itself can throw in restricted browser contexts. Treat
 * both cases as "not ready" rather than allowing a retry timer to throw.
 */
export function isMonthlyStudentIdentityAvailable(
  readIdentity: () => { studentUuid?: string | null } | null | undefined,
): boolean {
  try {
    const identity = readIdentity();
    return typeof identity?.studentUuid === "string" && identity.studentUuid.trim().length > 0;
  } catch {
    return false;
  }
}

export interface MonthlyCreditSnapshot {
  ok: boolean;
  error?: string;
  student_created_at?: string | null;
  snapshot_at?: string;
  lecture_logs?: Array<{ id?: string | null; log_date?: string | null }>;
  feedback_rows?: Array<{ id?: string | null; daily_log_uuid?: string | null; understanding_level?: string | null }>;
  loop2_rows?: Array<{
    id?: string | null;
    student_uuid?: string | null;
    subject_name?: string | null;
    previous_topic_name?: string | null;
    previous_difficult_concept?: string | null;
    log_date?: string | null;
    status?: string | null;
    student_response?: string | null;
    revision_checked_at?: string | null;
    created_at?: string | null;
  }>;
}

/**
 * Fetches all monthly-history source rows in one read-only SQL statement.
 * The RPC is SECURITY INVOKER and relies on the existing RLS policies.
 * No client-side timestamp filters are applied: PostgreSQL MVCC visibility
 * at the statement snapshot is the inclusion boundary, including nullable
 * timestamp rows. This reader is isolated from all legacy repositories.
 */
export async function getMonthlyCreditHistorySnapshot(): Promise<MonthlyCreditSnapshot> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Monthly credit history could not be loaded: Supabase is not configured.");

  const identity = requireIdentity();
  if (!identity?.studentUuid) throw new Error("Monthly credit history could not be loaded: student identity is unavailable.");

  // A stalled PostgREST request must not leave the dashboard in "loading"
  // forever. Use the supported PostgREST abort signal and a bounded timeout;
  // the caller's request-generation guard still prevents stale results from
  // publishing if a transport cannot be cancelled by its implementation.
  // AbortController is available in supported modern browsers, but the UI can
  // also run inside older/restricted embedded WebViews. Its absence must not
  // prevent the independent Promise.race timeout from being installed.
  // Some embedded runtimes expose a partial AbortController polyfill whose
  // constructor itself throws. Treat construction as optional and isolate it
  // from timeout installation so it can never bypass the bounded UI wait.
  let controller: AbortController | null = null;
  try {
    if (typeof AbortController === "function") {
      controller = new AbortController();
    }
  } catch {
    controller = null;
  }
  const rpcBuilder = (supabase as any).rpc(
    "tp_get_student_monthly_credit_history_v4",
    { p_student_uuid: identity.studentUuid },
  );

  // Treat abortSignal as an optional transport optimization, not a prerequisite
  // for bounded UI failure handling. If the client builder lacks the method or
  // its implementation throws, retain the original thenable request and still
  // enforce the 30-second UI timeout below.
  let abortableRequest = rpcBuilder;
  // Even reading abortSignal can throw when a custom builder exposes it via a
  // getter/Proxy. Guard property access and invocation together. Preserve the
  // builder as `this` when calling the optional method.
  if (controller) {
    try {
      const abortSignalMethod = rpcBuilder?.abortSignal;
      if (typeof abortSignalMethod === "function") {
        abortableRequest = abortSignalMethod.call(rpcBuilder, controller.signal) ?? rpcBuilder;
      }
    } catch {
      abortableRequest = rpcBuilder;
    }
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error("Monthly credit snapshot request timed out after 30 seconds."));
      // UI timeout remains effective when transport cancellation is unavailable.
      // In that fallback case the underlying request may continue in background.
      // Abort is best-effort only. A partial polyfill can expose an abort
      // getter/method that throws; never let cancellation failure escape the
      // timer callback after the UI timeout has already been rejected.
      try {
        controller?.abort();
      } catch {
        // The Promise.race timeout remains authoritative for UI recovery.
      }
    }, 30_000);
  });

  let result: any;
  try {
    result = await Promise.race([abortableRequest, timeout]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }

  const { data, error } = result;

  if (error) {
    throw new Error(`Monthly credit snapshot request failed: ${error.message ?? "database request failed"}`);
  }
  if (!data || typeof data !== "object" || data.ok !== true) {
    const code = data && typeof data === "object" ? String(data.error ?? "INVALID_SNAPSHOT") : "INVALID_SNAPSHOT";
    throw new Error(`Monthly credit snapshot was rejected: ${code}`);
  }
  if (!Array.isArray(data.lecture_logs) || !Array.isArray(data.feedback_rows) || !Array.isArray(data.loop2_rows)) {
    throw new Error("Monthly credit snapshot is incomplete; history was not published.");
  }
  if (!data.snapshot_at || Number.isNaN(Date.parse(String(data.snapshot_at)))) {
    throw new Error("Monthly credit snapshot has an invalid database timestamp.");
  }

  return data as MonthlyCreditSnapshot;
}
