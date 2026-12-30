import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FEEDBACK_REGARDING, RESPONDENTS, type ClassSectionOption, type FeedbackRecord, type FeedbackStatus, type FeedbackType, type RespondentType, type FeedbackStudentIdentity } from "../types";
import { getFeedbackStudentIdentity, getFeedbackSubmissionOwnerId, getFeedbackUnreadCount, listFeedbackInbox, listMyFeedbackHistory, listReviewerClassSections, markFeedbackRead, setFeedbackStatus, submitFeedbackComplaint } from "../repository/FeedbackComplaintsRepository";
import "../styles/feedbackComplaints.css";

type Props = { portal: "student" | "teacher" | "school" };
const PAGE_SIZE = 25;
function localDateOffset(days: number): string { const d = new Date(); d.setDate(d.getDate() - days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function nextDate(date: string): string | null { if (!date) return null; const d = new Date(`${date}T00:00:00`); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function localMidnightIso(date: string): string | null { if (!date) return null; const [year, month, day] = date.split("-").map(Number); return new Date(year, month - 1, day, 0, 0, 0, 0).toISOString(); }
function errorText(e: unknown): string { return e instanceof Error ? e.message : "Something went wrong. Please try again."; }
function createSubmissionKey(): string | null {
  if (typeof crypto === "undefined") return null;
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  if (typeof crypto.getRandomValues !== "function") return null;
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export default function FeedbackComplaintsWidget({ portal }: Props) {
  const isStudent = portal === "student";
  const [studentIdentity, setStudentIdentity] = useState<FeedbackStudentIdentity | null>(null);
  const [studentIdentityLoading, setStudentIdentityLoading] = useState(false);
  const [studentIdentityError, setStudentIdentityError] = useState("");
  const studentName = studentIdentity?.student_name?.trim() || "Student";
  const schoolName = studentIdentity?.school_name?.trim() || "Your school";

  const [modalOpen, setModalOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [rows, setRows] = useState<FeedbackRecord[]>([]);
  const [classSections, setClassSections] = useState<ClassSectionOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [updatingStatusIds, setUpdatingStatusIds] = useState<string[]>([]);
  const loadStateRequest = useRef(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [respondent, setRespondent] = useState<RespondentType>("Student");
  const [queryType, setQueryType] = useState<FeedbackType>("feedback");
  const [regarding, setRegarding] = useState(FEEDBACK_REGARDING[0]);
  const [explanation, setExplanation] = useState("");
  const [search, setSearch] = useState("");
  const [classSection, setClassSection] = useState("");
  const [filterType, setFilterType] = useState("");
  const [filterRegarding, setFilterRegarding] = useState("");
  const [period, setPeriod] = useState("30");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [selectedRecord, setSelectedRecord] = useState<FeedbackRecord | null>(null);
  const historyRequest = useRef(0);
  const inboxRequest = useRef(0);
  const submitLock = useRef(false);
  const loadingMoreLock = useRef(false);
  const modalSession = useRef(0);
  const unreadRequest = useRef(0);
  const statusLocks = useRef(new Set<string>());
  const filterGeneration = useRef(0);
  const loadRef = useRef<() => Promise<void>>(async () => {});
  const modalOpenRef = useRef(false);
  const mountedRef = useRef(true);
  type DraftSnapshot = { respondent: RespondentType; queryType: FeedbackType; regarding: string; explanation: string };
  const draftSnapshot = useRef<DraftSnapshot>({ respondent: "Student", queryType: "feedback", regarding: FEEDBACK_REGARDING[0], explanation: "" });
  // The pending idempotency map is persisted per authenticated user so a reload,
  // route unmount, or browser restart cannot silently discard an ambiguous request.
  // Only SHA-256 fingerprints and UUID request keys are stored; complaint text is not.
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  // Modal focus and scroll lifecycle are synchronized with DOM commits.

  const closeModal = useCallback(() => {
    modalOpenRef.current = false;
    // Invalidate requests synchronously in the event handler; a passive effect
    // alone leaves a small window for a response to commit after closing.
    inboxRequest.current += 1;
    historyRequest.current += 1;
    loadStateRequest.current += 1;
    modalSession.current += 1;
    filterGeneration.current += 1;
    setSelectedRecord(null);
    setBusy(false);
    setModalOpen(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; modalOpenRef.current = false; };
  }, []);

  useEffect(() => {
    if (!modalOpen) { inboxRequest.current += 1; historyRequest.current += 1; loadStateRequest.current += 1; }
  }, [modalOpen]);

  const classOptions = useMemo(() => classSections.map(x => ({ value: JSON.stringify([x.class_name, x.section_name]), label: `${x.class_name} - ${x.section_name}` })), [classSections]);
  const selectedClass = classOptions.find(x => x.value === classSection);

  // Invalidate pending inbox requests synchronously at the filter event, not
  // after the debounced effect runs. Clear rows so results from the old filter
  // cannot remain visible while the new filter is loading or invalid.
  const changeInboxFilter = <T,>(setter: (value: T) => void, value: T) => {
    inboxRequest.current += 1;
    filterGeneration.current += 1;
    loadStateRequest.current += 1;
    setRows([]);
    setHasMore(false);
    // A detail panel belongs to the filter result set that opened it. Clear it
    // synchronously with the rows so a filter change cannot leave a stale
    // record visible after it has disappeared from the authorised result set.
    setSelectedRecord(null);
    setError("");
    setter(value);
  };

  const refreshUnread = useCallback(async () => {
    if (isStudent) return;
    const requestId = ++unreadRequest.current;
    try {
      const count = await getFeedbackUnreadCount();
      if (requestId === unreadRequest.current) setUnread(Math.max(0, Number(count) || 0));
    } catch { /* keep last known count; do not disturb portal */ }
  }, [isStudent]);

  const loadStudentHistory = useCallback(async (append: boolean, cursor?: { createdAt: string; id: string } | null) => {
    const requestId = ++historyRequest.current;
    const result = await listMyFeedbackHistory(PAGE_SIZE, append ? (cursor ?? null) : null);
    if (requestId !== historyRequest.current) return;
    setRows(current => append ? [...current, ...result] : result);
    setHasMore(result.length === PAGE_SIZE);
  }, []);

  const loadInbox = useCallback(async (before: { createdAt: string; id: string } | null = null) => {
    // Invalidate every earlier request before validating the new filter state.
    // Otherwise an older in-flight response could overwrite the UI when the
    // newly selected custom date range is incomplete or invalid.
    const requestId = ++inboxRequest.current;
    let fromDate: string | null = null;
    let toDateExclusive: string | null = null;
    if (period === "custom") {
      if (!customStart || !customEnd) throw new Error("Select both a start date and an end date for the custom period.");
      if (customStart > customEnd) throw new Error("Start date must be on or before end date.");
      fromDate = localMidnightIso(customStart);
      toDateExclusive = localMidnightIso(nextDate(customEnd) || "");
    } else {
      fromDate = localMidnightIso(localDateOffset(Number(period) - 1));
      const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowString = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
      toDateExclusive = localMidnightIso(tomorrowString);
    }
    const [className, sectionName] = selectedClass ? JSON.parse(selectedClass.value) as [string, string] : ["", ""];
    let result: FeedbackRecord[];
    try {
      result = await listFeedbackInbox({ search: search.trim(), className, sectionName, type: filterType, regarding: filterRegarding, fromDate, toDateExclusive, status: filterStatus, limit: PAGE_SIZE, before });
    } catch (e) {
      if (requestId !== inboxRequest.current) return;
      throw e;
    }
    if (requestId !== inboxRequest.current) return;
    setRows(current => before ? [...current, ...result] : result);
    setHasMore(result.length === PAGE_SIZE);
  }, [period, customStart, customEnd, selectedClass, search, filterType, filterRegarding, filterStatus]);

  const load = useCallback(async () => {
    const stateRequestId = ++loadStateRequest.current;
    setBusy(true); setError("");
    try {
      if (isStudent) await loadStudentHistory(false);
      else await loadInbox(null);
    } catch (e) {
      if (stateRequestId === loadStateRequest.current) setError(errorText(e));
    } finally {
      if (stateRequestId === loadStateRequest.current) setBusy(false);
    }
  }, [isStudent, loadStudentHistory, loadInbox]);
  // Async row actions may settle after filters change. Keep a stable pointer to
  // the latest loader so reconciliation never reloads a stale filter closure.
  loadRef.current = load;

  useEffect(() => {
    if (isStudent) return;
    void refreshUnread();
    const timer = window.setInterval(() => void refreshUnread(), 120000);
    return () => window.clearInterval(timer);
  }, [isStudent, refreshUnread]);

  useEffect(() => {
    if (!modalOpen || !isStudent) return;
    let alive = true;
    setStudentIdentity(null);
    setStudentIdentityLoading(true);
    setStudentIdentityError("");
    getFeedbackStudentIdentity()
      .then(result => { if (alive) setStudentIdentity(result); })
      .catch(e => {
        if (alive) {
          setStudentIdentity(null);
          setStudentIdentityError(errorText(e));
        }
      })
      .finally(() => { if (alive) setStudentIdentityLoading(false); });
    return () => { alive = false; };
  }, [modalOpen, isStudent]);

  useEffect(() => {
    if (!modalOpen || isStudent) return;
    let alive = true;
    listReviewerClassSections().then(result => { if (alive) setClassSections(result); }).catch(e => { if (alive) setError(errorText(e)); });
    return () => { alive = false; };
  }, [modalOpen, isStudent]);

  useEffect(() => {
    if (!modalOpen) return;
    const timer = window.setTimeout(() => { void load(); }, isStudent ? 0 : 250);
    return () => window.clearTimeout(timer);
  }, [modalOpen, isStudent, load]);
  useLayoutEffect(() => {
    if (!modalOpen) return;
    const previousActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusableSelector = [
      'a[href]',
      'button:not([disabled])',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])'
    ].join(",");
    const focusables = () => Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(focusableSelector) ?? [])
      .filter(el => !el.hasAttribute("hidden") && el.getAttribute("aria-hidden") !== "true");
    const focusTimer = window.setTimeout(() => {
      const first = focusables()[0];
      (first ?? dialogRef.current)?.focus();
    }, 0);

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeModal();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (!items.length) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const activeIsFocusable = active instanceof HTMLElement && items.includes(active);
      if (event.shiftKey && (!activeIsFocusable || active === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!activeIsFocusable || active === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousBodyOverflow;
      // useLayoutEffect cleanup runs in the same commit as dialog removal.
      // Restore synchronously so no stale timer can steal focus from a reopened
      // dialog; its next layout-effect setup will establish focus inside it.
      if (triggerRef.current?.isConnected) triggerRef.current.focus();
      else if (previousActive?.isConnected) previousActive.focus();
    };
  }, [modalOpen, closeModal]);

  const changeDraft = <K extends keyof DraftSnapshot>(field: K, setter: (value: DraftSnapshot[K]) => void, value: DraftSnapshot[K]) => {
    draftSnapshot.current = { ...draftSnapshot.current, [field]: value };
    setter(value);
  };

  const currentDraftFingerprint = () => {
    const draft = draftSnapshot.current;
    return JSON.stringify([draft.respondent, draft.queryType, draft.regarding, draft.explanation.trim()]);
  };

  const hashSubmissionFingerprint = async (fingerprint: string): Promise<string> => {
    if (typeof crypto === "undefined" || !crypto.subtle || typeof TextEncoder === "undefined") {
      throw new Error("Secure browser storage support is unavailable. Your submission was not sent.");
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fingerprint));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  };

  type PendingAttemptEntry = { key: string; state: "pending" | "completed"; expiresAt: number | null };
  type PendingAttemptMap = Record<string, PendingAttemptEntry>;
  const pendingStorageKey = (userId: string) => `tp.feedbackComplaints.pending.v3:${userId}`;
  const readPendingAttempts = (userId: string): PendingAttemptMap => {
    const raw = window.localStorage.getItem(pendingStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { version?: number; attempts?: PendingAttemptMap };
    if (parsed.version !== 3 || !parsed.attempts || typeof parsed.attempts !== "object" || Array.isArray(parsed.attempts)) {
      throw new Error("Pending submission storage is corrupted. Do not retry until browser storage is available and recoverable.");
    }
    const entries = Object.entries(parsed.attempts);
    if (entries.some(([hash, entry]) => !/^[a-f0-9]{64}$/.test(hash) || !entry || typeof entry !== "object" || typeof entry.key !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(entry.key) || !["pending", "completed"].includes(entry.state) || (entry.state === "completed" && typeof entry.expiresAt !== "number") || (entry.state === "pending" && entry.expiresAt !== null))) {
      throw new Error("Pending submission storage is corrupted. Do not retry until browser storage is available and recoverable.");
    }
    return parsed.attempts;
  };
  const writePendingAttempts = (userId: string, attempts: PendingAttemptMap) => {
    window.localStorage.setItem(pendingStorageKey(userId), JSON.stringify({ version: 3, attempts }));
  };

  const submit = async () => {
    if (!explanation.trim() || submitting || submitLock.current) return;
    const submittedDraft = { ...draftSnapshot.current, explanation: draftSnapshot.current.explanation.trim() };
    const submittedExplanation = submittedDraft.explanation;
    const fingerprint = JSON.stringify([submittedDraft.respondent, submittedDraft.queryType, submittedDraft.regarding, submittedExplanation]);
    submitLock.current = true;
    setSubmitting(true); setError("");
    let ownerId = "";
    let fingerprintHash = "";
    let requestKey = "";
    let storageReady = false;
    let requestSent = false;
    let submissionConfirmed = false;
    try {
      ownerId = await getFeedbackSubmissionOwnerId();
      fingerprintHash = await hashSubmissionFingerprint(fingerprint);
      // Web Locks serializes same-user/same-draft submissions across tabs. If
      // unsupported, fail closed rather than silently weakening deduplication.
      if (typeof navigator === "undefined" || !navigator.locks || typeof navigator.locks.request !== "function") {
        throw new Error("Cross-tab safe submission locking is unavailable. Update your browser before submitting.");
      }
      storageReady = true;
      await navigator.locks.request(`tp-feedback-complaint:${ownerId}:${fingerprintHash}`, async () => {
        const attempts = readPendingAttempts(ownerId);
        const stored = attempts[fingerprintHash];
        const reusableCompleted = stored?.state === "completed" && stored.expiresAt !== null && stored.expiresAt > Date.now();
        requestKey = (stored && (stored.state === "pending" || reusableCompleted) ? stored.key : createSubmissionKey()) ?? "";
        if (!requestKey) throw new Error("This browser cannot create a secure submission request key. Please update your browser and try again.");
        // A completed key is retained briefly so another tab that submits the
        // same still-open draft receives the original row instead of a duplicate.
        attempts[fingerprintHash] = { key: requestKey, state: "pending", expiresAt: null };
        writePendingAttempts(ownerId, attempts);
        requestSent = true;
        await submitFeedbackComplaint({ submissionId: requestKey, respondent: submittedDraft.respondent, type: submittedDraft.queryType, regarding: submittedDraft.regarding, explanation: submittedExplanation });
        submissionConfirmed = true;
        const afterSuccess = readPendingAttempts(ownerId);
        if (afterSuccess[fingerprintHash]?.key === requestKey) {
          afterSuccess[fingerprintHash] = { key: requestKey, state: "completed", expiresAt: Date.now() + 5 * 60 * 1000 };
          writePendingAttempts(ownerId, afterSuccess);
        }
      });
      // Compare actual current values, not a revision counter: an edit-then-revert
      // to the submitted draft is still the same committed draft and must clear.
      if (currentDraftFingerprint() === fingerprint && mountedRef.current) {
        draftSnapshot.current = { ...draftSnapshot.current, explanation: "" };
        setExplanation("");
      }
      if (mountedRef.current && modalOpenRef.current) {
        try { await loadRef.current(); }
        catch { if (mountedRef.current) setError("Your complaint was submitted successfully, but its history could not be refreshed. Close and reopen this panel to verify it; do not submit the same complaint again."); }
      }
    } catch (e) {
      // Separate a confirmed database commit from a transport failure. A later
      // history-refresh/storage-cleanup error must never be presented as an
      // unconfirmed submission that invites a second, newly-keyed insert.
      if (mountedRef.current && modalOpenRef.current && currentDraftFingerprint() === fingerprint) {
        setError(submissionConfirmed
          ? "Your complaint was submitted successfully. A local refresh step failed; close and reopen this panel to verify it, and do not submit it again."
          : !storageReady
            ? "Your authenticated session, secure browser storage or cross-tab lock could not be verified. The complaint was not sent; restore the session/site storage or update your browser before retrying."
            : !requestSent
              ? "Secure retry storage is unavailable or corrupted. The complaint was not sent; restore browser site storage before retrying."
              : "We could not confirm the submission. You can safely retry this unchanged draft; its request key is retained.");
      }
    } finally {
      if (mountedRef.current) setSubmitting(false);
      submitLock.current = false;
    }
  };

  const openRecord = async (record: FeedbackRecord) => {
    const session = modalSession.current;
    const generation = filterGeneration.current;
    // Do not leave the previously selected record displayed while a new
    // unread record is being authorised/marked read.
    setSelectedRecord(null);
    {
      try {
        // Revalidate current reviewer identity and assignment scope on every
        // detail open, even when this reviewer previously marked the row read.
        const marked = await markFeedbackRead(record.id);
        if (session !== modalSession.current || !modalOpen) return;
        if (!marked) { setSelectedRecord(null); void loadRef.current(); void refreshUnread(); return; }
        if (generation !== filterGeneration.current) { void loadRef.current(); void refreshUnread(); return; }
        setRows(current => current.map(x => x.id === record.id ? { ...x, is_read: true } : x));
        await refreshUnread();
      } catch (e) { if (session === modalSession.current && modalOpen) { setSelectedRecord(null); setError(errorText(e)); } return; }
    }
    if (session !== modalSession.current || !modalOpen) return;
    if (generation !== filterGeneration.current) { void loadRef.current(); return; }
    // Read is deliberately separate from the Open/Close status control.
    setSelectedRecord({ ...record, is_read: true });
  };

  const updateStatus = async (record: FeedbackRecord, status: FeedbackStatus) => {
    if (record.status === status || statusLocks.current.has(record.id)) return;
    const session = modalSession.current;
    const generation = filterGeneration.current;
    statusLocks.current.add(record.id);
    setUpdatingStatusIds(current => current.includes(record.id) ? current : [...current, record.id]);
    try {
      const updated = await setFeedbackStatus(record.id, status);
      if (session === modalSession.current && modalOpen) {
        if (!updated) {
          setSelectedRecord(current => current?.id === record.id ? null : current);
          setError("This record is no longer available or your reviewer access has changed. The inbox has been refreshed.");
          void loadRef.current();
        } else if (generation !== filterGeneration.current) {
          void loadRef.current();
        } else if (filterStatus && filterStatus !== status) {
          setRows(current => current.filter(x => x.id !== record.id));
          setSelectedRecord(current => current?.id === record.id ? null : current);
        } else {
          setRows(current => current.map(x => x.id === record.id ? { ...x, status } : x));
        }
      }
    } catch (e) {
      if (session === modalSession.current && modalOpen) setError(errorText(e));
    } finally {
      statusLocks.current.delete(record.id);
      setUpdatingStatusIds(current => current.filter(id => id !== record.id));
    }
  };

  const loadMore = async () => {
    if (loadingMore || loadingMoreLock.current || !hasMore) return;
    const session = modalSession.current;
    const generation = filterGeneration.current;
    loadingMoreLock.current = true;
    setLoadingMore(true); setError("");
    try {
      if (isStudent) {
        const last = rows[rows.length - 1];
        await loadStudentHistory(true, last ? { createdAt: last.created_at, id: last.id } : null);
      } else {
        const last = rows[rows.length - 1];
        await loadInbox(last ? { createdAt: last.created_at, id: last.id } : null);
      }
    } catch (e) {
      if (session === modalSession.current && generation === filterGeneration.current && modalOpen) setError(errorText(e));
    } finally {
      // The synchronous lock prevents another page request until this promise
      // settles. Always clear the visible state, including after close/reopen.
      setLoadingMore(false);
      loadingMoreLock.current = false;
    }
  };

  return <>
    <button ref={triggerRef} className={`fc-tag fc-${portal}`} type="button" onClick={() => { modalOpenRef.current = true; setModalOpen(true); void refreshUnread(); }} aria-haspopup="dialog" aria-expanded={modalOpen}>
      Feedback &amp; Complaints{!isStudent && unread > 0 ? <span className="fc-count">{unread} pending</span> : null}
    </button>
    {modalOpen ? <div className="fc-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) closeModal(); }}>
      <section ref={dialogRef} className={`fc-modal fc-${portal}`} role="dialog" aria-modal="true" aria-label="Feedback and complaints" tabIndex={-1}>
        <button className="fc-x" type="button" onClick={closeModal} aria-label="Close feedback and complaints">×</button>
        <header className="fc-heading">
          <div className="fc-heading-card">
            <span className="fc-eyebrow">TALENT PASSPORT · VOICE MATTERS</span>
            <h2>{isStudent ? studentIdentity ? `Hello ${studentName}, what would you like to say?` : studentIdentityError ? "Student identity could not be verified" : "Loading your verified details…" : portal === "teacher" ? "Student Feedback & Complaints" : "School Feedback & Complaints"}</h2>
            <p>{isStudent
              ? studentIdentity ? `Your voice matters at ${schoolName}. Share a suggestion or concern to help your school improve.`
                : studentIdentityLoading ? "Loading your verified student and school details…"
                  : "Your verified student and school details could not be loaded. Please close and reopen this panel."
              : "Review student feedback and complaints within your authorised school or class sections."}</p>
          </div>
        </header>
        {isStudent ? <>
          <section className="fc-form-card" aria-label="Submit feedback or complaint">
            <div className="fc-card-heading">
              <span className="fc-card-kicker">SHARE YOUR VOICE</span>
              <h3>Tell us what matters</h3>
              <p>Your feedback helps your school understand concerns and improve the student experience.</p>
            </div>
            <div className="fc-form-grid">
              <label>User (who is submitting)<select value={respondent} onChange={e => changeDraft("respondent", setRespondent, e.target.value as RespondentType)}>{RESPONDENTS.map(x => <option key={x} value={x}>{x}</option>)}</select></label>
              <label>Query type<select value={queryType} onChange={e => changeDraft("queryType", setQueryType, e.target.value as FeedbackType)}><option value="feedback">Feedback</option><option value="complaint">Complaint</option></select></label>
              <label className="fc-wide">Regarding<select value={regarding} onChange={e => changeDraft("regarding", setRegarding, e.target.value)}>{FEEDBACK_REGARDING.map(x => <option key={x} value={x}>{x}</option>)}</select></label>
              <label className="fc-wide">Explanation / comments<textarea rows={5} maxLength={5000} value={explanation} onChange={e => changeDraft("explanation", setExplanation, e.target.value)} placeholder="Please describe your feedback or concern…" /></label>
            </div>
            <div className="fc-char-count">{explanation.length}/5000</div>
            <div className="fc-actions"><button className="fc-secondary" type="button" onClick={closeModal}>Close</button><button className="fc-primary" type="button" disabled={submitting || studentIdentityLoading || !studentIdentity || !explanation.trim()} onClick={() => void submit()}>{submitting ? "Submitting…" : "Submit"}</button></div>
          </section>
          <h3 className="fc-subheading">Your feedback &amp; complaint history</h3>
        </> : <>
          <section className="fc-filter-card" aria-label="Filter feedback and complaints">
            <div className="fc-card-heading">
              <span className="fc-card-kicker">REVIEW WORKSPACE</span>
              <h3>Find feedback and complaints</h3>
              <p>Filter records within your authorised school or classroom scope.</p>
            </div>
            <div className="fc-filters">
            <label className="fc-search-label">Search student<input type="search" maxLength={100} placeholder="Search student name" value={search} onChange={e => changeInboxFilter(setSearch, e.target.value)} /></label>
            <label>Class + Section<select value={classSection} onChange={e => changeInboxFilter(setClassSection, e.target.value)}><option value="">{portal === "teacher" ? "All assigned class sections" : "All active class sections"}</option>{classOptions.map(x => <option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
            <label>Type<select value={filterType} onChange={e => changeInboxFilter(setFilterType, e.target.value)}><option value="">All types</option><option value="feedback">Feedback</option><option value="complaint">Complaint</option></select></label>
            <label>Regarding<select value={filterRegarding} onChange={e => changeInboxFilter(setFilterRegarding, e.target.value)}><option value="">All categories</option>{FEEDBACK_REGARDING.map(x => <option key={x} value={x}>{x}</option>)}</select></label>
            <label>Time period<select value={period} onChange={e => changeInboxFilter(setPeriod, e.target.value)}><option value="30">Last 30 days</option><option value="60">Last 60 days</option><option value="90">Last 90 days</option><option value="custom">Custom dates</option></select></label>
            <label>Status<select value={filterStatus} onChange={e => changeInboxFilter(setFilterStatus, e.target.value)}><option value="">All statuses</option><option value="open">Open</option><option value="closed">Close</option></select></label>
            {period === "custom" ? <><label>Start date<input type="date" value={customStart} onChange={e => changeInboxFilter(setCustomStart, e.target.value)} /></label><label>End date<input type="date" value={customEnd} min={customStart || undefined} onChange={e => changeInboxFilter(setCustomEnd, e.target.value)} /></label></> : null}
            </div>
          </section>
          <h3 className="fc-subheading">Feedback &amp; complaint inbox</h3>
        </>}
        {selectedRecord ? <section className="fc-detail-panel" aria-label="Feedback details">
          <div className="fc-detail-head"><h3>Feedback / complaint details</h3><button type="button" onClick={() => setSelectedRecord(null)} aria-label="Close details">×</button></div>
          <dl><div><dt>Student</dt><dd>{selectedRecord.student_name}</dd></div><div><dt>Class + Section</dt><dd>{selectedRecord.class_name} - {selectedRecord.section_name}</dd></div><div><dt>Submitted by</dt><dd>{selectedRecord.respondent_type}</dd></div><div><dt>Type</dt><dd>{selectedRecord.query_type === "feedback" ? "Feedback" : "Complaint"}</dd></div><div><dt>Regarding</dt><dd>{selectedRecord.regarding}</dd></div><div><dt>Date</dt><dd>{new Date(selectedRecord.created_at).toLocaleString()}</dd></div></dl>
          <p className="fc-detail-explanation">{selectedRecord.explanation}</p>
        </section> : null}
        {studentIdentityError ? <p className="fc-error" role="alert">Unable to load verified student profile: {studentIdentityError}</p> : null}
        {error ? <p className="fc-error" role="alert">{error}</p> : null}
        <div className="fc-table-wrap"><table className="fc-table"><thead><tr>{(isStudent ? ["Date", "User", "Type", "Regarding"] : ["Date", "Student", "Class + Section", "Submitted by", "Type", "Explanation / comments", "Actions"]).map(x => <th key={x}>{x}</th>)}</tr></thead>
          <tbody>{rows.map(r => <tr key={r.id}>
            <td>{new Date(r.created_at).toLocaleString()}</td>
            {!isStudent ? <><td>{r.student_name}</td><td>{r.class_name} - {r.section_name}</td></>:null}
            <td>{r.respondent_type}</td><td>{r.query_type === "feedback" ? "Feedback" : "Complaint"}</td>
            {isStudent ? <td>{r.regarding}</td> : <><td className="fc-explanation-cell">{r.explanation}</td><td><div className="fc-row-actions"><button type="button" className={`fc-open-record ${r.is_read ? "is-read" : "is-unread"}`} onClick={() => void openRecord(r)}>{r.is_read ? "View" : "Open · New"}</button><select aria-label={`Actions for ${r.student_name}`} className={`fc-status-select fc-${r.status}`} value={r.status} disabled={updatingStatusIds.includes(r.id)} onChange={e => void updateStatus(r, e.target.value as FeedbackStatus)}><option value="open">Open</option><option value="closed">Close</option></select></div></td></>}
          </tr>)}
          {rows.length === 0 ? <tr><td colSpan={isStudent ? 4 : 7} className="fc-empty">{busy ? "Loading…" : "No records found."}</td></tr> : null}</tbody>
        </table></div>
        {hasMore ? <div className="fc-load-more"><button type="button" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load more"}</button></div> : null}
        <div className="fc-modal-footer"><button type="button" className="fc-secondary" onClick={closeModal}>Close</button></div>
      </section>
    </div> : null}
  </>;
}
