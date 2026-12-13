import { useEffect, useMemo, useRef, useState } from "react";
import {
  getStudentLiveReconciliationState,
  recordStudentLiveReconciliationCompletion,
  normalizeLiveSubject,
  type LiveReconciliationSubject,
} from "../repository/LiveDoubtReconciliationRepository";
import { getCanonicalExamPreparationRows } from "../../examPreparationIntelligence/canonical/ExamPreparationCanonicalService";
import StudentExamDoubtVerificationFlow from "../../studentExamDoubtVerification/components/StudentExamDoubtVerificationFlow";
import type { StudentExamDoubtVerificationResolution } from "../../studentExamDoubtVerification/types/StudentExamDoubtVerificationTypes";
import { requireIdentity } from "../../../services/identityService";

interface Props {
  onSubmitted?: () => void;
}

/**
 * Formats the original doubt-raised date using the same source-date precedence
 * used by the Live/Exam Preparation historical-day logic. Deliberately excludes
 * last_seen_at, updated_at, and resolved_at because those are not raised dates.
 */
function formatDoubtRaisedDate(doubt: LiveReconciliationSubject["doubts"][number]) {
  const raw =
    doubt.first_seen_at ??
    doubt.source_submitted_at ??
    doubt.latest_source_submitted_at ??
    doubt.created_at ??
    null;

  if (!raw) return "Date unavailable";

  const value = String(raw).trim();
  let year: number;
  let month: number;
  let day: number;

  // Preserve database DATE values as calendar dates; do not let the browser
  // timezone shift a date-only value to the previous day.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    year = Number(dateOnly[1]);
    month = Number(dateOnly[2]);
    day = Number(dateOnly[3]);
  } else {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return "Date unavailable";

    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(parsed);
    year = Number(parts.find((part) => part.type === "year")?.value);
    month = Number(parts.find((part) => part.type === "month")?.value);
    day = Number(parts.find((part) => part.type === "day")?.value);
  }

  const valid = new Date(Date.UTC(year, month - 1, day));
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    valid.getUTCFullYear() !== year ||
    valid.getUTCMonth() !== month - 1 ||
    valid.getUTCDate() !== day
  ) {
    return "Date unavailable";
  }

  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function buildInitialSelection(subjects: LiveReconciliationSubject[]) {
  const state: Record<string, string[]> = {};
  subjects.forEach((subject) => {
    state[subject.subjectName] = [];
  });
  return state;
}

function buildInitialNothingResolved(subjects: LiveReconciliationSubject[]) {
  const state: Record<string, boolean> = {};
  subjects.forEach((subject) => {
    state[subject.subjectName] = false;
  });
  return state;
}

export default function LiveDoubtReconciliationGate({
  onSubmitted,
}: Props) {
  const [subjects, setSubjects] = useState<LiveReconciliationSubject[]>([]);
  const [checking, setChecking] = useState(true);
  const [available, setAvailable] = useState(true);
  const [resolvedSelections, setResolvedSelections] = useState<Record<string, string[]>>({});
  const [nothingResolved, setNothingResolved] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [verificationQueue, setVerificationQueue] = useState<StudentExamDoubtVerificationResolution[]>([]);
  const [verificationIndex, setVerificationIndex] = useState(0);
  const [verificationError, setVerificationError] = useState("");
  const [verificationRetry, setVerificationRetry] = useState(0);
  const [verifiedCount, setVerifiedCount] = useState(0);
  const [verifiedNotice, setVerifiedNotice] = useState<{ subtopicName: string } | null>(null);
  const verifiedLiveDoubtIds = useRef<Set<string>>(new Set());
  const [completionFailed, setCompletionFailed] = useState(false);
  const processedVerificationIndexes = useRef<Set<number>>(new Set());

  async function load() {
    try {
      setChecking(true);
      setError("");
      setLoadFailed(false);

      const result = await getStudentLiveReconciliationState();

      setAvailable(result.available);
      setSubjects(result.eligibleSubjects);
      setResolvedSelections(buildInitialSelection(result.eligibleSubjects));
      setNothingResolved(buildInitialNothingResolved(result.eligibleSubjects));

      if (!result.available) {
        setLoadFailed(false);
      }
    } catch (loadError) {
      console.error(
        "LIVE DOUBT RECONCILIATION GATE LOAD FAILED",
        loadError
      );
      setAvailable(false);
      setSubjects([]);
      setLoadFailed(true);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "The live learning check could not be loaded."
      );
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const totalDoubts = useMemo(
    () =>
      subjects.reduce(
        (total, subject) => total + subject.doubts.length,
        0
      ),
    [subjects]
  );

  function toggle(
    subjectName: string,
    doubtId: string
  ) {
    if (submitting) return;

    setResolvedSelections((current) => {
      const selected = current[subjectName] ?? [];
      const nextSelected = selected.includes(doubtId)
        ? selected.filter((id) => id !== doubtId)
        : [...selected, doubtId];

      return {
        ...current,
        [subjectName]: nextSelected,
      };
    });

    // Selecting any doubt means at least one doubt has been resolved, so
    // the explicit "Nothing resolved" choice for that subject is cleared.
    setNothingResolved((current) => ({
      ...current,
      [subjectName]: false,
    }));
  }

  function toggleNothingResolved(subjectName: string) {
    if (submitting) return;

    const next = !Boolean(nothingResolved[subjectName]);

    setNothingResolved((current) => ({
      ...current,
      [subjectName]: next,
    }));

    if (next) {
      setResolvedSelections((selectionState) => ({
        ...selectionState,
        [subjectName]: [],
      }));
    }
  }

  const subjectsWithoutResponse = subjects.filter((subject) => {
    const selected = resolvedSelections[subject.subjectName] ?? [];
    return selected.length === 0 && !nothingResolved[subject.subjectName];
  });

  async function finishDailyCheck() {
    const selectedBySubject = subjects.map((subject) => ({
      subjectName: subject.subjectName,
      presentedDoubtIds: subject.doubts.map((doubt) => doubt.id),
      // Record successful V5 resolutions, not merely the student's original intent.
      // Terminally blocked/failed selections remain unresolved and are excluded.
      selectedDoubtIds: subject.doubts
        .filter((doubt) => verifiedLiveDoubtIds.current.has(doubt.id))
        .map((doubt) => doubt.id),
    }));
    await recordStudentLiveReconciliationCompletion(selectedBySubject);
    setCompletionFailed(false);
    setVerificationError("");
    setVerificationQueue([]);
    setSubjects([]);
    onSubmitted?.();
  }

  async function advanceVerification(verified: boolean) {
    if (processedVerificationIndexes.current.has(verificationIndex)) return;
    processedVerificationIndexes.current.add(verificationIndex);
    if (verified) {
      const verifiedDoubt = verificationQueue[verificationIndex];
      const verifiedId = verifiedDoubt?.liveRowId;
      if (verifiedId) verifiedLiveDoubtIds.current.add(verifiedId);
      setVerifiedCount((count) => count + 1);
      setVerifiedNotice({ subtopicName: verifiedDoubt?.subtopicName?.trim() || "Selected subtopic" });

      // Keep the successful resolution acknowledgement visible before moving
      // to the next selected doubt or closing the popup. This delay is UI-only;
      // V5 has already completed the resolution before onVerified is called.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 900));
      setVerifiedNotice(null);
    }
    const nextIndex = verificationIndex + 1;
    if (nextIndex >= verificationQueue.length) {
      try {
        await finishDailyCheck();
      } catch (completionError: any) {
        setVerifiedNotice(null);
        setCompletionFailed(true);
        setVerificationError(completionError?.message ?? "The daily check could not be recorded. Verified doubts remain resolved; please retry the daily completion.");
      }
      return;
    }
    setVerificationIndex(nextIndex);
    setVerificationRetry((value) => value + 1);
  }

  async function submit() {
    if (submitting || subjects.length === 0 || subjectsWithoutResponse.length > 0) return;
    setSubmitting(true);
    setError("");
    setVerificationError("");
    setVerifiedCount(0);
    setVerifiedNotice(null);
    verifiedLiveDoubtIds.current = new Set();
    setCompletionFailed(false);
    processedVerificationIndexes.current = new Set();
    try {
      const selectedIds = new Set(
        subjects.flatMap((subject) => resolvedSelections[subject.subjectName] ?? [])
      );
      if (selectedIds.size === 0) {
        await finishDailyCheck();
        return;
      }

      const identity = requireIdentity();
      const canonicalRows = await getCanonicalExamPreparationRows({ scope: "student" });
      const queue: StudentExamDoubtVerificationResolution[] = [];
      for (const subject of subjects) {
        for (const doubt of subject.doubts) {
          if (!selectedIds.has(doubt.id)) continue;
          const matches = canonicalRows.filter((row) => row.liveRowId === doubt.id);
          if (matches.length !== 1) {
            throw new Error(`A selected doubt could not be matched to exactly one canonical Exam Preparation row (${doubt.id}). No verification was started.`);
          }
          const row = matches[0];
          if (
            row.studentUuid !== identity.studentUuid ||
            !row.teacherAssignmentUuid ||
            !row.dailyLogUuid ||
            !doubt.teacher_assignment_uuid ||
            !doubt.daily_log_uuid ||
            row.teacherAssignmentUuid !== doubt.teacher_assignment_uuid ||
            row.dailyLogUuid !== doubt.daily_log_uuid ||
            row.liveRowId !== doubt.id ||
            normalizeLiveSubject(row.subjectName) !==
              normalizeLiveSubject(doubt.subject_name)
          ) {
            throw new Error(`The selected doubt's canonical identity or originating Daily Log could not be validated (${doubt.id}). It remains unresolved.`);
          }
          const pendingDoubtId = row.pendingDoubtId || null;
          queue.push({
            canonicalRowId: pendingDoubtId ?? `live-${doubt.id}`,
            pendingDoubtId,
            liveRowId: doubt.id,
            studentUuid: identity.studentUuid,
            teacherAssignmentUuid: row.teacherAssignmentUuid,
            subjectName: row.subjectName,
            topicName: row.topicName,
            subtopicName: row.conceptName,
            canonicalDate: row.canonicalDate,
          });
        }
      }
      setVerificationQueue(queue);
      setVerificationIndex(0);
      setVerificationRetry((value) => value + 1);
    } catch (submitError: any) {
      setError(submitError?.message ?? "Unable to prepare strict V5 verification. No selected doubt was resolved.");
    } finally {
      setSubmitting(false);
    }
  }

  if (checking || (!loadFailed && (!available || subjects.length === 0))) {
    return null;
  }

  if (loadFailed) {
    return (
      <div
        className="fixed inset-0 z-[99999] flex items-center justify-center p-3 sm:p-4"
        style={{
          background: "rgba(7,20,45,.68)",
          backdropFilter: "blur(14px)",
          WebkitBackdropFilter: "blur(14px)",
        }}
        role="dialog"
        aria-modal="true"
      >
        <div className="w-full max-w-[390px] rounded-[22px] border border-white/70 bg-white p-5 shadow-[0_24px_80px_rgba(7,20,45,.28)]">
          <p className="text-[8px] font-black uppercase tracking-[0.22em] text-orange-500">
            Live Learning Check
          </p>
          <h2 className="mt-1 text-[17px] font-black leading-5 text-[#07142D]">
            Verification could not be loaded
          </h2>
          <p className="mt-2 text-[10px] font-semibold leading-4 text-slate-500">
            Your existing learning data is safe. The live doubt verification needs to be checked before the Talent Passport can continue.
          </p>
          {error && (
            <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[9px] font-bold leading-3.5 text-red-700">
              {error}
            </div>
          )}
          <button
            type="button"
            onClick={() => void load()}
            className="mt-4 w-full rounded-xl bg-[#0F2F63] px-4 py-2.5 text-[10px] font-black text-white"
          >
            Retry verification
          </button>
        </div>
      </div>
    );
  }

  if (verificationQueue.length > 0) {
    const current = verificationQueue[verificationIndex];
    return (
      <div className="fixed inset-0 z-[100000] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-2 sm:p-4" role="dialog" aria-modal="true">
        <div className="w-full max-w-[560px] rounded-2xl bg-white p-4 shadow-2xl sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-[9px] font-black uppercase tracking-wider text-orange-600">Strict V5 Multi-Cross Verification</p>
              <h2 className="text-base font-black text-slate-900">Doubt {verificationIndex + 1} of {verificationQueue.length}</h2>
            </div>
            <span className="text-xs font-bold text-slate-500">{verifiedCount} verified</span>
          </div>
          <div className="mb-3 rounded-xl border border-indigo-100 bg-indigo-50/80 px-3 py-2">
            <p className="text-[8px] font-black uppercase tracking-[0.16em] text-indigo-500">Selected subtopic</p>
            <p className="mt-0.5 break-words text-[12px] font-extrabold leading-5 text-[#243B73]">
              {current.subtopicName?.trim() || "Subtopic not available"}
            </p>
            {current.topicName?.trim() ? (
              <p className="mt-0.5 text-[9px] font-semibold text-slate-500">Topic: {current.topicName}</p>
            ) : null}
          </div>
          {verifiedNotice ? (
            <div role="status" aria-live="polite" className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3">
              <p className="text-[12px] font-black text-emerald-800">✓ Doubt resolved successfully</p>
              <p className="mt-0.5 break-words text-[10px] font-semibold text-emerald-700">{verifiedNotice.subtopicName}</p>
            </div>
          ) : null}
          {verificationError ? (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
              {verificationError}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-black text-white" onClick={() => { if (completionFailed) { void finishDailyCheck().catch((retryError: any) => setVerificationError(retryError?.message ?? "Daily completion retry failed.")); } else { setVerificationError(""); setVerificationRetry((value) => value + 1); } }}>{completionFailed ? "Retry daily completion" : "Retry current verification"}</button>
              </div>
            </div>
          ) : (
            <StudentExamDoubtVerificationFlow
              key={`${current.liveRowId}-${verificationRetry}`}
              resolution={current}
              strictV5
              onVerified={() => { void advanceVerification(true); }}
              onContinue={() => { void advanceVerification(false); }}
              onError={(flowError) => {
                const code = String((flowError as any)?.code ?? "");
                if (code === "QUESTION_SET_CHANGED" || code === "55000" || code === "23514") return;
                setVerificationError(String((flowError as Error)?.message ?? "V5 verification is temporarily unavailable. Retry before completing the daily check."));
              }}
            />
          )}
          <p className="mt-3 text-[10px] font-semibold text-slate-500">A doubt is resolved only by successful V5 verification. Failed or blocked doubts remain unresolved. The daily check is recorded after every selected doubt has been processed.</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center p-2 sm:p-4"
      style={{
        background:
          "radial-gradient(circle at 15% 15%, rgba(249,115,22,.24), transparent 32%), radial-gradient(circle at 85% 20%, rgba(37,99,235,.22), transparent 34%), radial-gradient(circle at 50% 100%, rgba(124,58,237,.18), transparent 42%), rgba(7,20,45,.62)",
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="live-doubt-reconciliation-title"
    >
      <div
        className="relative flex w-full max-w-[430px] flex-col overflow-hidden rounded-[24px] border border-white/70 bg-white shadow-[0_24px_80px_rgba(7,20,45,.28)]"
        style={{
          maxHeight: "94vh",
        }}
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-28 opacity-90"
          style={{
            background:
              "linear-gradient(120deg, #FFF4E8 0%, #EEF5FF 52%, #F6F0FF 100%)",
          }}
        />

        <div className="relative z-10 flex items-start justify-between gap-3 px-4 pb-2 pt-4 sm:px-5 sm:pt-5">
          <div className="min-w-0">
            <p className="text-[8px] font-black uppercase tracking-[0.22em] text-orange-500">
              Live Learning Check
            </p>

            <h2
              id="live-doubt-reconciliation-title"
              className="mt-1 text-[17px] font-black leading-5 text-[#07142D] sm:text-[19px]"
            >
              Which Doubts Have Been Resolved?
            </h2>

            <p className="mt-1 max-w-[320px] text-[9px] font-semibold leading-3.5 text-slate-500 sm:text-[10px]">
              Select the subtopics where your doubt has now been resolved.
              Leave a topic unselected if the doubt is still unresolved.
            </p>
          </div>

          <button
            type="button"
            disabled
            aria-label="This required check cannot be closed"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white/80 text-base font-black text-slate-300"
          >
            ×
          </button>
        </div>

        <div className="relative z-10 overflow-y-auto px-3 pb-3 sm:px-4">
          <div className="mb-2 flex items-center justify-between rounded-xl border border-orange-100 bg-orange-50/70 px-3 py-2">
            <span className="text-[9px] font-black uppercase tracking-wider text-orange-700">
              Subjects requiring confirmation
            </span>
            <span className="text-[9px] font-black text-[#07142D]">
              {subjects.length} subjects · {totalDoubts} doubts
            </span>
          </div>

          <div className="space-y-2.5">
            {subjects.map((subject) => {
              const selected =
                resolvedSelections[subject.subjectName] ?? [];

              return (
                <section
                  key={subject.subjectName}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-3 py-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-[11px] font-black text-[#07142D]">
                        {subject.subjectName}
                      </h3>
                      <p className="text-[8px] font-semibold text-slate-400">
                        {subject.doubts.length} unresolved first-loop
                        {subject.doubts.length === 1 ? " doubt" : " doubts"}
                      </p>
                    </div>

                    <span
                      className="shrink-0 rounded-full border px-2 py-1 text-[8px] font-black"
                      style={{
                        borderColor: nothingResolved[subject.subjectName]
                          ? "#CBD5E1"
                          : "#BBF7D0",
                        background: nothingResolved[subject.subjectName]
                          ? "#F8FAFC"
                          : "#F0FDF4",
                        color: nothingResolved[subject.subjectName]
                          ? "#64748B"
                          : "#166534",
                      }}
                    >
                      {nothingResolved[subject.subjectName]
                        ? "Nothing resolved"
                        : `${selected.length} resolved`}
                    </span>
                  </div>

                  <div className="space-y-1 px-2.5 py-2">
                    <button
                      type="button"
                      onClick={() => toggleNothingResolved(subject.subjectName)}
                      disabled={submitting}
                      className="flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 text-left transition"
                      style={{
                        borderColor: nothingResolved[subject.subjectName]
                          ? "#64748B"
                          : "#E2E8F0",
                        background: nothingResolved[subject.subjectName]
                          ? "#F1F5F9"
                          : "#FFFFFF",
                      }}
                    >
                      <span
                        className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[8px] font-black"
                        style={{
                          borderColor: nothingResolved[subject.subjectName]
                            ? "#475569"
                            : "#CBD5E1",
                          background: nothingResolved[subject.subjectName]
                            ? "#475569"
                            : "#FFFFFF",
                          color: nothingResolved[subject.subjectName]
                            ? "#FFFFFF"
                            : "transparent",
                        }}
                      >
                        ✓
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[9px] font-black leading-3.5 text-[#334155]">
                          Nothing resolved
                        </span>
                        <span className="mt-0.5 block text-[8px] font-semibold leading-3 text-slate-400">
                          None of these doubts have been resolved yet.
                        </span>
                      </span>
                    </button>

                    {subject.doubts.map((doubt) => {
                      const checked = selected.includes(doubt.id);

                      return (
                        <button
                          key={doubt.id}
                          type="button"
                          onClick={() =>
                            toggle(
                              subject.subjectName,
                              doubt.id
                            )
                          }
                          className="flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 text-left transition"
                          style={{
                            borderColor: checked
                              ? "#86EFAC"
                              : "#E2E8F0",
                            background: checked
                              ? "#F0FDF4"
                              : "#FFFFFF",
                          }}
                        >
                          <span
                            className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border text-[9px] font-black"
                            style={{
                              borderColor: checked
                                ? "#16A34A"
                                : "#CBD5E1",
                              background: checked
                                ? "#16A34A"
                                : "#FFFFFF",
                              color: checked
                                ? "#FFFFFF"
                                : "transparent",
                            }}
                          >
                            ✓
                          </span>

                          <span className="min-w-0 flex-1">
                            <span
                              className="block break-words text-[9px] font-bold leading-3.5"
                              style={{
                                color: checked
                                  ? "#166534"
                                  : "#475569",
                              }}
                            >
                              {doubt.doubt_concept}
                            </span>
                            <span className="mt-0.5 block text-[8px] font-semibold leading-3 text-slate-400">
                              Raised: {formatDoubtRaisedDate(doubt)}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          {error && (
            <div className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[9px] font-bold leading-3.5 text-red-700">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={submit}
            disabled={submitting || subjectsWithoutResponse.length > 0}
            className="mt-3 w-full rounded-xl px-4 py-2.5 text-[10px] font-black uppercase tracking-wider text-white shadow-sm transition disabled:opacity-60"
            style={{
              background:
                "linear-gradient(135deg,#FF6A00 0%,#F97316 52%,#E85D04 100%)",
            }}
          >
            {submitting
              ? "Saving Confirmation…"
              : "Confirm Resolved Doubts & Continue"}
          </button>

          {subjectsWithoutResponse.length > 0 && (
            <p className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-center text-[8px] font-black leading-3 text-amber-700">
              Please answer every subject before continuing. For a subject where
              nothing has been resolved, choose “Nothing resolved”.
            </p>
          )}

          <p className="mt-1.5 text-center text-[7px] font-bold leading-3 text-slate-400">
            Choose the doubts that are now resolved. If none are resolved, use
            “Nothing resolved”. Every subject requires one explicit response.
          </p>
        </div>
      </div>
    </div>
  );
}
