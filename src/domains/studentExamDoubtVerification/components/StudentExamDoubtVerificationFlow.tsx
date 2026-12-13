import { useEffect, useMemo, useRef, useState } from "react";
import MultiCrossQuestionFlow, {
  type MultiCrossQuestion,
  type MultiCrossQuestionAttempt,
} from "../../../components/MultiCrossQuestionFlow";
import {
  getStudentExamDoubtVerificationSession,
  recordStudentExamDoubtVerificationAttempt,
  tryResolveHistoricalExamDoubt,
} from "../repository/StudentExamDoubtVerificationRepository";
import type {
  StudentExamDoubtVerificationAttempt,
  StudentExamDoubtVerificationQuestion,
  StudentExamDoubtVerificationResolution,
} from "../types/StudentExamDoubtVerificationTypes";

interface Props {
  resolution: StudentExamDoubtVerificationResolution;
  onVerified: () => void | Promise<void>;
  onContinue: (outcome: "UNRESOLVED" | "BLOCKED") => void;
  onError?: (error: unknown) => void;
  /** Strict V5 mode disables the historical compatibility resolver. */
  strictV5?: boolean;
}

function toQuestion(
  question: StudentExamDoubtVerificationQuestion,
): MultiCrossQuestion {
  return question;
}

function toFlowAttempt(
  attempt: StudentExamDoubtVerificationAttempt,
): MultiCrossQuestionAttempt {
  return {
    daily_log_uuid: attempt.daily_log_uuid,
    question_uuid: attempt.question_uuid,
    selected_value: attempt.selected_value,
    is_correct: attempt.is_correct,
    attempted_at: attempt.attempted_at,
  };
}

function formatEligibility(value: string | null | undefined) {
  if (!value) return "after 24 hours";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  }).format(date);
}

function normalizeQuestions(questions: StudentExamDoubtVerificationQuestion[]) {
  return [...questions].sort(
    (a, b) => a.question_order - b.question_order || a.id.localeCompare(b.id),
  );
}

function isCode(error: unknown, code: string) {
  return String((error as any)?.code ?? "") === code;
}

function isIncompleteCrossQuestionSetError(error: unknown) {
  if (!isCode(error, "23514")) return false;
  return String((error as any)?.message ?? "").includes(
    "originating Cross Question set is incomplete",
  );
}

export default function StudentExamDoubtVerificationFlow({
  resolution,
  onVerified,
  onContinue,
  onError,
  strictV5 = false,
}: Props) {
  const [sessionUuid, setSessionUuid] = useState("");
  const [questions, setQuestions] = useState<StudentExamDoubtVerificationQuestion[]>([]);
  const [attempts, setAttempts] = useState<Record<string, StudentExamDoubtVerificationAttempt>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cooldownUntil, setCooldownUntil] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [errorCanContinue, setErrorCanContinue] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const inFlightQuestionsRef = useRef<Set<string>>(new Set());
  const terminalOutcomeRef = useRef<"VERIFIED" | "UNRESOLVED" | null>(null);

  const ordered = useMemo(() => normalizeQuestions(questions), [questions]);
  const flowQuestions = useMemo(() => ordered.map(toQuestion), [ordered]);
  const flowAttempts = useMemo(() => {
    const result: Record<string, MultiCrossQuestionAttempt> = {};
    for (const attempt of Object.values(attempts)) {
      result[attempt.question_uuid] = toFlowAttempt(attempt);
    }
    return result;
  }, [attempts]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setFailed(false);
    setErrorCanContinue(false);
    setCooldownUntil(null);
    setSessionUuid("");
    setQuestions([]);
    setAttempts({});
    inFlightQuestionsRef.current.clear();
    terminalOutcomeRef.current = null;

    async function loadVerification() {
      try {
        // V5 is the primary verification boundary for every selected doubt.
        // Historical compatibility is consulted only when V5 itself reports
        // the specific incomplete-question-set condition. This prevents the
        // legacy capability RPC from becoming a gate in front of modern V5
        // verification, while preserving the existing historical fallback.
        const session = await getStudentExamDoubtVerificationSession(resolution);
        if (cancelled) return;

        setSessionUuid(session.verification_session_uuid);
        setQuestions(session.questions);
        setAttempts(session.attempts);
        setCooldownUntil(session.cooldown_until);

        if (session.session_status === "VERIFIED") {
          if (terminalOutcomeRef.current !== null) return;
          terminalOutcomeRef.current = "VERIFIED";
          void onVerified();
          return;
        }

        if (session.session_status === "COOLDOWN") {
          setFailed(true);
        }
      } catch (loadError) {
        if (!strictV5 && isIncompleteCrossQuestionSetError(loadError)) {
          try {
            const capability = await tryResolveHistoricalExamDoubt(resolution);
            if (cancelled) return;

            if (capability === "LEGACY_FALLBACK") {
              terminalOutcomeRef.current = "VERIFIED";
              void onVerified();
              return;
            }
          } catch (legacyError) {
            loadError = legacyError;
          }
        }
        if (cancelled) return;
        if (isCode(loadError, "55000")) {
          const eligibleAt = String((loadError as any)?.cooldownUntil ?? "").trim() || null;
          setCooldownUntil(eligibleAt);
          setFailed(true);
          return;
        }
        if (isCode(loadError, "QUESTION_SET_CHANGED")) {
          setError("The Cross Question set changed while this doubt was being prepared. The doubt was not resolved. Please continue and try again with the current question set.");
          setErrorCanContinue(true);
          onError?.(loadError);
          return;
        }
        if (strictV5 && isIncompleteCrossQuestionSetError(loadError)) {
          setError("The originating Cross Question set is incomplete. Strict V5 verification is required, so this doubt remains unresolved.");
          setErrorCanContinue(true);
          return;
        }
        setError(
          String(
            (loadError as Error)?.message ||
              "Verification questions could not be loaded.",
          ),
        );
        setErrorCanContinue(false);
        onError?.(loadError);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadVerification();

    return () => {
      cancelled = true;
    };
  }, [resolution.canonicalRowId, resolution.pendingDoubtId, resolution.liveRowId, retryNonce, strictV5]);

  async function answer(
    question: MultiCrossQuestion,
    selectedValue: string,
  ): Promise<MultiCrossQuestionAttempt> {
    if (!sessionUuid) {
      throw new Error("The verification session is unavailable. Please return and try again.");
    }

    if (terminalOutcomeRef.current !== null) {
      throw Object.assign(
        new Error("This verification flow is already terminal."),
        { code: "VERIFICATION_TERMINAL" },
      );
    }

    if (inFlightQuestionsRef.current.has(question.id)) {
      throw Object.assign(
        new Error("This Cross Question answer is already being confirmed."),
        { code: "ATTEMPT_ALREADY_IN_FLIGHT" },
      );
    }

    inFlightQuestionsRef.current.add(question.id);

    try {
      const result = await recordStudentExamDoubtVerificationAttempt(
        sessionUuid,
        question.id,
        selectedValue,
      );

      setAttempts((current) => ({
        ...current,
        [result.question_uuid]: result,
      }));

      if (result.resolution_status === "INVALIDATED") {
        const invalidationError = Object.assign(
          new Error("The Cross Question set changed. The doubt was not resolved. Please continue and try again with the current question set."),
          { code: "QUESTION_SET_CHANGED" },
        );
        setError(invalidationError.message);
        setErrorCanContinue(true);
        throw invalidationError;
      }

      if (result.resolution_status === "FAILED" || !result.is_correct) {
        const eligibleAt = result.cooldown_until ?? null;
        setCooldownUntil(eligibleAt);
        setFailed(true);
        terminalOutcomeRef.current = "UNRESOLVED";
      }

      return toFlowAttempt(result);
    } finally {
      inFlightQuestionsRef.current.delete(question.id);
    }
  }

  if (loading) {
    return (
      <div className="student-resolve-raised-message-copy">
        Loading verification questions…
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="student-resolve-raised-message-panel">
        <div className="student-resolve-raised-message-title">
          Verification unavailable
        </div>
        <div className="student-resolve-raised-message-copy">{error}</div>
        <div className="student-resolve-raised-message-actions">
          {errorCanContinue ? (
            <button
              type="button"
              className="student-resolve-raised-secondary-button"
              onClick={() => onContinue("BLOCKED")}
            >
              CONTINUE
            </button>
          ) : (
            <button
              type="button"
              className="student-resolve-raised-secondary-button"
              onClick={() => setRetryNonce((value) => value + 1)}
            >
              RETRY
            </button>
          )}
        </div>
      </div>
    );
  }

  if (failed) {
    const livePopupFailureStyle = strictV5;
    return (
      <div className="student-resolve-raised-message-panel">
        <div
          className="student-resolve-raised-message-title"
          style={livePopupFailureStyle ? { color: "#B91C1C" } : undefined}
        >
          Doubt not resolved
        </div>
        <div
          className="student-resolve-raised-message-copy"
          style={livePopupFailureStyle ? { color: "#B91C1C" } : undefined}
        >
          {cooldownUntil
            ? `The verification answer was incorrect or this exact doubt is already on cooldown. You can try this exact doubt again after ${formatEligibility(cooldownUntil)}.`
            : "This exact doubt was not resolved. No canonical Exam Preparation state was changed."}
        </div>
        <div
          className="student-resolve-raised-message-actions"
          style={livePopupFailureStyle ? {
            display: "flex",
            justifyContent: "center",
            width: "100%",
            marginTop: 20,
          } : undefined}
        >
          <button
            type="button"
            className="student-resolve-raised-primary-button"
            onClick={() => onContinue("UNRESOLVED")}
            style={livePopupFailureStyle ? {
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: "min(100%, 220px)",
              minHeight: 42,
              padding: "0 24px",
              border: "1px solid #EA580C",
              borderRadius: 12,
              background: "linear-gradient(135deg, #F97316 0%, #EA580C 100%)",
              color: "#FFFFFF",
              fontSize: 12,
              fontWeight: 900,
              letterSpacing: "0.08em",
              boxShadow: "0 8px 18px rgba(234, 88, 12, 0.24)",
              cursor: "pointer",
              transition: "transform 140ms ease, box-shadow 140ms ease",
            } : undefined}
          >
            CONTINUE
          </button>
        </div>
      </div>
    );
  }

  if (!ordered.length) {
    return (
      <div className="student-resolve-raised-message-panel" role="alert">
        <div className="student-resolve-raised-message-title">
          Verification unavailable
        </div>
        <div className="student-resolve-raised-message-copy">
          This exact doubt has no complete originating Cross Question set and
          was not resolved.
        </div>
        <div className="student-resolve-raised-message-actions">
          <button
            type="button"
            className="student-resolve-raised-secondary-button"
            onClick={() => onContinue("UNRESOLVED")}
          >
            CONTINUE
          </button>
        </div>
      </div>
    );
  }

  return (
    <MultiCrossQuestionFlow
      logId={resolution.canonicalRowId}
      questions={flowQuestions}
      attempts={flowAttempts}
      onAttempt={answer}
      onWrong={() => undefined}
      onAllCorrect={() => {
        if (terminalOutcomeRef.current !== null) return;
        terminalOutcomeRef.current = "VERIFIED";
        void onVerified();
      }}
      wrongMessage={`Doubt not resolved. You can try this exact doubt again after ${formatEligibility(cooldownUntil)}.`}
      onError={(flowError) => {
        if (isCode(flowError, "VERIFICATION_TERMINAL") || isCode(flowError, "ATTEMPT_ALREADY_IN_FLIGHT")) {
          return;
        }
        const canContinue = isCode(flowError, "QUESTION_SET_CHANGED");
        setError(
          String(
            (flowError as Error)?.message ||
              "The Cross Question answer could not be confirmed. No canonical Exam Preparation state was changed.",
          ),
        );
        setErrorCanContinue(canContinue);
        onError?.(flowError);
      }}
    />
  );
}
