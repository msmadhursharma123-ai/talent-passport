import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  getCurrentStudent,
  getCurrentTeacher,
  type StudentIdentity,
  type TeacherIdentity,
} from "../../../services/identityService";
import ReferralFormModal from "./ReferralFormModal";
import {
  acknowledgeDailySchoolReferralPromptRendered,
  claimDailySchoolReferralPrompt,
  recordDailySchoolReferralActiveTime,
  renewDailySchoolReferralPromptLease,
  respondDailySchoolReferralPrompt,
} from "../repository/SchoolReferralRepository";
import type { ReferralActorType } from "../types";
import "../styles/schoolReferrals.css";

interface Props { portal: "student" | "teacher"; }

function localDateString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function createReferralSessionToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export default function PortalReferralWidget({ portal }: Props) {
  const studentIdentity: StudentIdentity | null = (() => {
    try { return portal === "student" ? getCurrentStudent() : null; }
    catch { return null; }
  })();
  const teacherIdentity: TeacherIdentity | null = (() => {
    try { return portal === "teacher" ? getCurrentTeacher() : null; }
    catch { return null; }
  })();
  const identity = studentIdentity ?? teacherIdentity;
  const actorType: ReferralActorType = portal;
  const actorUuid = studentIdentity?.studentUuid ?? teacherIdentity?.teacherUuid;
  const actorName = studentIdentity?.studentName ?? teacherIdentity?.teacherName;
  const schoolUuid = identity?.schoolUuid;
  const hasSchoolName = Boolean(identity?.schoolName?.trim());
  const schoolName = identity?.schoolName?.trim() || "your school";

  const [formOpen, setFormOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [promptRendered, setPromptRendered] = useState(false);
  const [promptActionBusy, setPromptActionBusy] = useState(false);
  const [promptError, setPromptError] = useState("");
  const [visibilityEpoch, setVisibilityEpoch] = useState(0);
  const promptOpenRef = useRef(false);
  const formOpenRef = useRef(false);
  const leaseTokenRef = useRef("");
  const leaseDateRef = useRef("");
  const deferredLeaseRef = useRef<{ date: string; token: string } | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const actionLockRef = useRef(false);
  const responseChoiceRef = useRef<"yes" | "no" | "dismissed" | null>(null);
  const terminalDateRef = useRef("");
  const activeSessionRef = useRef<{ date: string; token: string } | null>(null);
  const activeReleaseEpochRef = useRef(0);
  const activeResumeDelayRef = useRef<{ date: string; until: number; pending: boolean; epoch: number } | null>(null);
  promptOpenRef.current = promptOpen;
  formOpenRef.current = formOpen;

  const actorClaim = useCallback((date: string) => ({
    actorType, localDate: date,
  }), [actorType]);

  const releaseSessionToken = useCallback((date: string, token: string) => {
    const epoch = ++activeReleaseEpochRef.current;
    if (activeSessionRef.current?.date === date && activeSessionRef.current.token === token) {
      activeSessionRef.current = null;
    }
    activeResumeDelayRef.current = { date, until: Number.POSITIVE_INFINITY, pending: true, epoch };
    void recordDailySchoolReferralActiveTime({
      ...actorClaim(date), sessionToken: token, visible: false,
    }).then(() => {
      if (activeResumeDelayRef.current?.epoch === epoch) activeResumeDelayRef.current = null;
    }).catch(() => {
      // Keep the timer paused until the old server session is guaranteed stale.
      if (activeResumeDelayRef.current?.epoch === epoch) {
        activeResumeDelayRef.current = { date, until: Date.now() + 15_000, pending: false, epoch };
      }
      if (!activeSessionRef.current) activeSessionRef.current = { date, token };
    });
  }, [actorClaim]);

  const releaseActiveSession = useCallback((date: string) => {
    // A release epoch records a pause even if the visible heartbeat is in flight.
    const session = activeSessionRef.current;
    if (!session || session.date !== date) {
      activeReleaseEpochRef.current += 1;
      return;
    }
    releaseSessionToken(date, session.token);
  }, [releaseSessionToken]);

  const showLease = useCallback((date: string, token: string) => {
    releaseActiveSession(date);
    if (formOpenRef.current) {
      deferredLeaseRef.current = { date, token };
      return;
    }
    leaseDateRef.current = date;
    leaseTokenRef.current = token;
    responseChoiceRef.current = null;
    setPromptRendered(false);
    setPromptError("");
    setPromptOpen(true);
  }, [releaseActiveSession]);

  const openReferralForm = () => {
    if (promptOpenRef.current) return;
    releaseActiveSession(localDateString());
    formOpenRef.current = true;
    setFormOpen(true);
  };

  const closeReferralForm = () => {
    formOpenRef.current = false;
    setFormOpen(false);
    const deferred = deferredLeaseRef.current;
    if (deferred) {
      deferredLeaseRef.current = null;
      showLease(deferred.date, deferred.token);
    }
  };

  const finishPrompt = useCallback(async (response: "yes" | "no" | "dismissed") => {
    if (actionLockRef.current || !actorUuid || !schoolUuid) return;
    if (responseChoiceRef.current && responseChoiceRef.current !== response) return;
    if (!responseChoiceRef.current) responseChoiceRef.current = response;
    if (!promptRendered || !leaseTokenRef.current || !leaseDateRef.current) {
      setPromptError("The prompt is still being secured. Please wait a moment.");
      return;
    }
    actionLockRef.current = true;
    setPromptActionBusy(true);
    setPromptError("");
    try {
      const responseDate = leaseDateRef.current;
      const completed = await respondDailySchoolReferralPrompt({
        ...actorClaim(responseDate),
        leaseToken: leaseTokenRef.current,
        response,
      });
      if (!completed) {
        leaseTokenRef.current = "";
        leaseDateRef.current = "";
        responseChoiceRef.current = null;
        setPromptOpen(false);
        setPromptRendered(false);
        return;
      }
      terminalDateRef.current = responseDate;
      releaseActiveSession(responseDate);
      leaseTokenRef.current = "";
      leaseDateRef.current = "";
      responseChoiceRef.current = null;
      setPromptOpen(false);
      setPromptRendered(false);
      if (response === "yes") {
        formOpenRef.current = true;
        setFormOpen(true);
      }
    } catch (error) {
      setPromptError(error instanceof Error ? error.message : "Unable to save your response. Please try again.");
    } finally {
      actionLockRef.current = false;
      setPromptActionBusy(false);
    }
  }, [actorClaim, actorUuid, schoolUuid, promptRendered, releaseActiveSession]);

  useEffect(() => {
    if (!actorUuid || !schoolUuid || !actorName?.trim() || !hasSchoolName) return;
    let cancelled = false;
    let activeDate = localDateString();
    let claimInFlight = false;
    let queuedThresholdDate = "";
    let heartbeatInFlight = false;
    let nextClaimAttemptAt = 0;
    const sessionToken = createReferralSessionToken();
    activeSessionRef.current = { date: activeDate, token: sessionToken };

    const claim = async (date: string, createIfMissing: boolean, forceThresholdCheck = false) => {
      if (claimInFlight) {
        if (createIfMissing) queuedThresholdDate = date;
        return;
      }
      if (cancelled || formOpenRef.current || promptOpenRef.current
          || terminalDateRef.current === date || (!forceThresholdCheck && Date.now() < nextClaimAttemptAt)) return;
      claimInFlight = true;
      nextClaimAttemptAt = Date.now() + 15_000;
      try {
        const result = await claimDailySchoolReferralPrompt({
          ...actorClaim(date), createIfMissing,
        });
        if (cancelled || date !== localDateString()) return;
        if (result.state === "shown") {
          queuedThresholdDate = "";
          terminalDateRef.current = date;
          releaseActiveSession(date);
          return;
        }
        if (result.state === "pending" && result.leaseToken) {
          queuedThresholdDate = "";
          showLease(date, result.leaseToken);
        }
      } catch {
        // Server state is authoritative. Never display a local-only prompt.
      } finally {
        claimInFlight = false;
        const queuedDate = queuedThresholdDate;
        queuedThresholdDate = "";
        if (queuedDate && queuedDate === localDateString() && !cancelled) {
          // A threshold heartbeat can complete while the periodic claim is
          // still reading the previous counter value. Recheck immediately
          // after that claim settles instead of waiting another 15-second tick.
          void claim(queuedDate, true, true);
        }
      }
    };

    const heartbeat = async (date: string, visible: boolean) => {
      if (heartbeatInFlight || cancelled) return;
      if (visible && (terminalDateRef.current === date || formOpenRef.current || promptOpenRef.current)) return;
      if (visible && activeResumeDelayRef.current?.date === date) {
        if (activeResumeDelayRef.current.pending || Date.now() < activeResumeDelayRef.current.until) return;
        activeResumeDelayRef.current = null;
      }
      if (!visible && activeSessionRef.current?.date !== date) return;
      heartbeatInFlight = true;
      const releaseEpochAtStart = activeReleaseEpochRef.current;
      if (visible) activeSessionRef.current = { date, token: sessionToken };
      try {
        const accumulated = await recordDailySchoolReferralActiveTime({
          ...actorClaim(date), sessionToken, visible,
        });
        if (!visible) {
          if (activeSessionRef.current?.date === date && activeSessionRef.current.token === sessionToken) {
            activeSessionRef.current = null;
          }
          if (activeResumeDelayRef.current?.date === date && !activeResumeDelayRef.current.pending) {
            activeResumeDelayRef.current = null;
          }
        }
        if (!cancelled && date === localDateString() && visible && accumulated >= 60_000) {
          void claim(date, true, true);
        }
      } catch {
        // A failed pause/release must not let a quick modal close or visibility
        // return credit the paused interval. Wait for server takeover expiry.
        if (!visible) {
          const epoch = ++activeReleaseEpochRef.current;
          activeResumeDelayRef.current = { date, until: Date.now() + 15_000, pending: false, epoch };
        }
      } finally {
        heartbeatInFlight = false;
        // A visible heartbeat can finish after a manual form, prompt, hide, or
        // local-midnight transition requested release. Send a token-bound false
        // heartbeat after that in-flight request so it cannot leave stale ownership.
        if (visible && (cancelled || activeReleaseEpochRef.current !== releaseEpochAtStart
            || document.visibilityState !== "visible" || formOpenRef.current
            || promptOpenRef.current || terminalDateRef.current === date || date !== localDateString())) {
          releaseSessionToken(date, sessionToken);
        }
      }
    };

    // Recover a previously shown/pending daily state before accumulating more time.
    void claim(activeDate, false);
    void heartbeat(activeDate, document.visibilityState === "visible");
    const onVisibilityChange = () => {
      const today = localDateString();
      if (document.visibilityState === "visible") {
        void heartbeat(today, true);
        setVisibilityEpoch(value => value + 1);
      } else {
        releaseActiveSession(activeDate);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    setReady(true);

    const interval = window.setInterval(() => {
      if (cancelled) return;
      const today = localDateString();
      if (activeDate !== today) {
        const previousDate = activeDate;
        activeDate = today;
        nextClaimAttemptAt = 0;
        if (terminalDateRef.current === previousDate) terminalDateRef.current = "";
        releaseActiveSession(previousDate);
      }
      const terminal = terminalDateRef.current === today;
      const active = document.visibilityState === "visible"
        && !formOpenRef.current && !promptOpenRef.current && !terminal;
      if (terminal) releaseActiveSession(today);
      else void heartbeat(today, active);
      if (active && Date.now() >= nextClaimAttemptAt) void claim(today, false);
    }, 5_000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      releaseActiveSession(activeDate);
    };
  }, [actorName, actorUuid, actorClaim, hasSchoolName, portal, schoolUuid, showLease, releaseActiveSession, releaseSessionToken]);

  // Acknowledge only after the actual prompt DOM has committed while visible.
  // This render acknowledgement consumes the once-per-local-day display slot;
  // the user's later choice is stored separately as a token-bound response.
  useEffect(() => {
    if (!promptOpen || !ready || !actorUuid || !schoolUuid
        || document.visibilityState !== "visible" || !dialogRef.current?.isConnected) return;
    let cancelled = false;
    const date = leaseDateRef.current;
    const token = leaseTokenRef.current;
    if (!date || !token) return;
    void acknowledgeDailySchoolReferralPromptRendered({
      ...actorClaim(date), leaseToken: token,
    }).then(ok => {
      if (cancelled) return;
      if (ok === true) {
        terminalDateRef.current = date;
        releaseActiveSession(date);
        setPromptRendered(true);
        setPromptError("");
      } else {
        leaseTokenRef.current = "";
        leaseDateRef.current = "";
        responseChoiceRef.current = null;
        setPromptOpen(false);
        setPromptRendered(false);
      }
    }).catch(error => {
      if (!cancelled) setPromptError(error instanceof Error ? error.message : "Unable to confirm the prompt. Please retry.");
    });
    return () => { cancelled = true; };
  }, [promptOpen, ready, actorType, actorUuid, actorName, hasSchoolName, portal, schoolUuid, actorClaim, visibilityEpoch, releaseActiveSession]);

  const retryPromptRenderAck = async () => {
    if (!actorUuid || !schoolUuid || !leaseDateRef.current || !leaseTokenRef.current) return;
    setPromptError("");
    try {
      const ok = await acknowledgeDailySchoolReferralPromptRendered({
        ...actorClaim(leaseDateRef.current),
        leaseToken: leaseTokenRef.current,
      });
      if (ok) {
        const date = leaseDateRef.current;
        terminalDateRef.current = date;
        releaseActiveSession(date);
        setPromptRendered(true);
      } else {
        leaseTokenRef.current = "";
        leaseDateRef.current = "";
        responseChoiceRef.current = null;
        setPromptOpen(false);
      }
    } catch (error) {
      setPromptError(error instanceof Error ? error.message : "Unable to confirm the prompt. Please retry.");
    }
  };

  useEffect(() => {
    if (!promptOpen || !actorUuid || !schoolUuid) return;
    const renew = () => {
      if (document.visibilityState !== "visible") return;
      const date = leaseDateRef.current;
      const token = leaseTokenRef.current;
      if (!date || !token) return;
      void renewDailySchoolReferralPromptLease({
        ...actorClaim(date), leaseToken: token,
      }).then(ok => {
        if (!ok && leaseTokenRef.current === token) {
          leaseTokenRef.current = "";
          leaseDateRef.current = "";
          responseChoiceRef.current = null;
          setPromptOpen(false);
          setPromptRendered(false);
        }
      }).catch(() => {
        if (leaseTokenRef.current === token) {
          leaseTokenRef.current = "";
          leaseDateRef.current = "";
          responseChoiceRef.current = null;
          setPromptOpen(false);
          setPromptRendered(false);
        }
      });
    };
    const interval = window.setInterval(renew, 30_000);
    const onVisible = () => { if (document.visibilityState === "visible") renew(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [promptOpen, actorClaim, actorUuid, schoolUuid]);

  useEffect(() => {
    if (!promptOpen || document.visibilityState !== "visible") return;
    const dialog = dialogRef.current;
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && promptRendered && !promptActionBusy) {
        event.preventDefault();
        void finishPrompt("dismissed");
        return;
      }
      if (event.key !== "Tab") return;
      const items = dialog ? Array.from<HTMLElement>(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]),[tabindex]:not([tabindex="-1"])'
      )).filter(el => el.getClientRects().length > 0) : [];
      if (!items.length) { event.preventDefault(); dialog?.focus(); return; }
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (dialog && !dialog.contains(event.target as Node)) dialog.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
      document.body.style.overflow = previousOverflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [promptOpen, promptRendered, promptActionBusy, finishPrompt, visibilityEpoch]);

  if (!ready || !actorUuid || !schoolUuid || !actorName?.trim() || !hasSchoolName) return null;

  return <>
    <button type="button" className={`tp-referral-fab tp-referral-fab-${portal}`} onClick={openReferralForm} aria-label={`Open ${portal} referral form`}>{portal === "student" ? "Bring-a-Friend" : "Refer"}</button>
    {promptOpen && createPortal(<div className={`tp-referral-prompt-backdrop tp-referral-${portal}`} role="presentation">
      <section ref={dialogRef} tabIndex={-1} className="tp-referral-prompt" role="dialog" aria-modal="true" aria-labelledby="tp-referral-prompt-title">
        <button type="button" className="tp-referral-close" onClick={() => void finishPrompt("dismissed")} disabled={!promptRendered || promptActionBusy || (responseChoiceRef.current !== null && responseChoiceRef.current !== "dismissed")} aria-label="Close recommendation prompt">{responseChoiceRef.current === "dismissed" && promptError ? "Retry" : "×"}</button>
        <span className="tp-referral-eyebrow">HELP YOUR SCHOOL GROW</span>
        <h2 id="tp-referral-prompt-title">Would you recommend <strong>{schoolName}</strong> to a friend or a family member whose child is studying at another school?</h2>
        <p>Your recommendation can help another student discover a better learning environment.</p>
        {promptError && <p className="tp-referral-error" role="alert">{promptError}</p>}
        {promptError && !promptRendered && <button type="button" className="tp-referral-secondary" onClick={() => void retryPromptRenderAck()}>Retry confirmation</button>}
        <div className="tp-referral-prompt-actions">
          <button type="button" className="tp-referral-secondary" onClick={() => void finishPrompt("no")} disabled={!promptRendered || promptActionBusy || (responseChoiceRef.current !== null && responseChoiceRef.current !== "no")}>{responseChoiceRef.current === "no" && promptError ? "Retry No" : "No"}</button>
          <button type="button" className="tp-referral-primary" onClick={() => void finishPrompt("yes")} disabled={!promptRendered || promptActionBusy || (responseChoiceRef.current !== null && responseChoiceRef.current !== "yes")}>{promptActionBusy ? "Saving…" : responseChoiceRef.current === "yes" && promptError ? "Retry Yes" : "Yes, I would"}</button>
        </div>
      </section>
    </div>, document.body)}
    <ReferralFormModal open={formOpen} onClose={closeReferralForm} schoolName={schoolName} actorType={actorType} portal={portal} />
  </>;
}
