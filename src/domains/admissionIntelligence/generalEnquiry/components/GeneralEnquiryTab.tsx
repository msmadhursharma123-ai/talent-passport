import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createGeneralEnquiry, getIndiaTodayDate, indiaDateBoundaryIso, listGeneralEnquiriesPage, updateGeneralEnquiryStatus } from "../repository/GeneralEnquiryRepository";
import type { GeneralEnquiryCursor, GeneralEnquiryInput, GeneralEnquiryRow, GeneralEnquiryStatus } from "../types/GeneralEnquiry";
import { downloadAdmissionReportPdf } from "../../services/AdmissionReportPdfService";
import { requireSchoolIdentity } from "../../../../services/identityService";
import AdmissionTabHero from "../../components/AdmissionTabHero";
import "../styles/generalEnquiry.css";

const CLASSES = ["1st","2nd","3rd","4th","5th","6th","7th","8th","9th","10th","11th","12th"] as const;
const STATUS_LABEL: Record<GeneralEnquiryStatus, string> = { booked: "Booked", visited: "Visited", not_visited: "Not Visited", denied: "Denied" };
const emptyForm: GeneralEnquiryInput = { studentName: "", currentClass: "", fatherName: "", fatherNumber: "", visitAt: "" };
const TIME_ZONE = "Asia/Kolkata";
const PAGE_SIZE = 100;

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: TIME_ZONE, day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}
function formatTime(value: string): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(value));
}
function localInputDateTime(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}
function firstName(value: string): string { return value.trim().split(/\s+/)[0] || "your child"; }
function createSubmissionKey(): string {
  if (typeof crypto === "undefined" || typeof crypto.randomUUID !== "function") {
    throw new Error("This browser cannot create a secure enquiry identifier. Please update the browser before submitting.");
  }
  return crypto.randomUUID();
}
function statusClass(status: GeneralEnquiryStatus): string { return `ge-status ge-status--${status.replace("_", "-")}`; }
function submissionStorageKey(schoolUuid: string): string {
  return `tp:general-enquiry:v7:submission:${schoolUuid}`;
}
async function submissionFingerprint(input: GeneralEnquiryInput): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new Error("Secure browser hashing is unavailable. Please update the browser before submitting.");
  }
  const normalized = JSON.stringify({
    studentName: input.studentName.trim(),
    currentClass: input.currentClass,
    fatherName: input.fatherName.trim(),
    fatherNumber: input.fatherNumber.replace(/[\s()-]/g, ""),
    visitAt: input.visitAt,
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}

export default function GeneralEnquiryTab({ schoolName }: { schoolName: string }) {
  const [form, setForm] = useState<GeneralEnquiryInput>(emptyForm);
  const [saved, setSaved] = useState<GeneralEnquiryRow | null>(null);
  const [rows, setRows] = useState<GeneralEnquiryRow[]>([]);
  const [nextCursor, setNextCursor] = useState<GeneralEnquiryCursor | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [pendingStatusIds, setPendingStatusIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("ALL");
  const [period, setPeriod] = useState("30");
  const [statusFilter, setStatusFilter] = useState<GeneralEnquiryStatus | "ALL">("ALL");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const cardRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);
  const pendingStatusRef = useRef<Set<string>>(new Set());

  const filters = useMemo(() => {
    let from: string | null = null;
    let before: string | null = null;
    if (period === "custom") {
      if (customStart) from = indiaDateBoundaryIso(customStart);
      if (customEnd) before = indiaDateBoundaryIso(customEnd, true);
    } else {
      const count = Number(period);
      if ([30, 60, 90].includes(count)) {
        const today = getIndiaTodayDate();
        const [year, month, day] = today.split("-").map(Number);
        const start = new Date(Date.UTC(year, month - 1, day - (count - 1)));
        const startDate = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, "0")}-${String(start.getUTCDate()).padStart(2, "0")}`;
        from = indiaDateBoundaryIso(startDate);
      }
    }
    return { search, admissionClass: classFilter, status: statusFilter, createdFrom: from, createdBefore: before };
  }, [search, classFilter, period, statusFilter, customStart, customEnd]);

  // Keep the latest filter object visible to async status handlers. A response
  // started under old filters must never mutate rows belonging to a newer view.
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const loadFirstPage = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setLoadError("");
    try {
      const page = await listGeneralEnquiriesPage({ ...filters, cursor: null, limit: PAGE_SIZE });
      if (requestId !== requestIdRef.current) return;
      setRows(page.rows);
      setNextCursor(page.nextCursor);
    } catch (cause) {
      if (requestId === requestIdRef.current) setLoadError(cause instanceof Error ? cause.message : "Unable to load enquiries.");
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    if (expanded) void loadFirstPage();
  }, [expanded, loadFirstPage]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadError("");
    try {
      const requestId = requestIdRef.current;
      const page = await listGeneralEnquiriesPage({ ...filters, cursor: nextCursor, limit: PAGE_SIZE });
      if (requestId !== requestIdRef.current) return;
      setRows(current => [...current, ...page.rows]);
      setNextCursor(page.nextCursor);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "Unable to load the next page.");
    } finally {
      setLoadingMore(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const lockManager = (navigator as Navigator & { locks?: { request<T>(name: string, callback: () => Promise<T>): Promise<T> } }).locks;
    if (!lockManager) {
      setError("This browser does not support the secure cross-tab submission lock. Please update the browser before submitting.");
      return;
    }
    setSubmitting(true);
    setError("");
    // Do not leave a previous invitation card labelled as the result of this
    // new submission if the new attempt later fails or has an uncertain outcome.
    setSaved(null);
    try {
      const schoolUuid = requireSchoolIdentity().schoolUuid;
      if (!schoolUuid) throw new Error("School identity is unavailable. Please sign in again.");
      const fingerprint = await submissionFingerprint(form);
      const result = await lockManager.request(`tp-general-enquiry-v5:${schoolUuid}`, async () => {
        const keyName = submissionStorageKey(schoolUuid);
        // Keep pending idempotency keys by payload fingerprint. A failed
        // submission for Form A must never lend its key to edited Form B.
        type CompletedEntry = { key: string; expiresAt: number };
        type Ledger = { pending: Record<string, string>; completed: Record<string, CompletedEntry> };
        const COMPLETED_DEDUPE_WINDOW_MS = 5 * 1000;
        const emptyLedger = (): Ledger => ({ pending: {}, completed: {} });
        let ledger: Ledger = emptyLedger();
        const raw = window.localStorage.getItem(keyName);
        if (raw) {
          try {
            const candidate = JSON.parse(raw) as Partial<Ledger>;
            const validUuid = (value: unknown): value is string =>
              typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
            const sanitize = (value: unknown): Record<string, string> => {
              if (!value || typeof value !== "object" || Array.isArray(value)) return {};
              return Object.fromEntries(Object.entries(value).filter(
                ([savedFingerprint, savedKey]) => /^[0-9a-f]{64}$/i.test(savedFingerprint) && validUuid(savedKey),
              ));
            };
            const pending = sanitize(candidate.pending);
            // Backward-compatible recovery of V5/V6 pending records. Preserve
            // an unresolved key for its exact payload fingerprint.
            const legacyPending = candidate.pending as unknown;
            if (legacyPending && typeof legacyPending === "object" && !Array.isArray(legacyPending)) {
              const legacy = legacyPending as { key?: unknown; fingerprint?: unknown };
              if (typeof legacy.fingerprint === "string" && /^[0-9a-f]{64}$/i.test(legacy.fingerprint)
                && validUuid(legacy.key)) {
                pending[legacy.fingerprint] = legacy.key;
              }
            }
            // V6 completed entries had no expiry and could suppress an
            // identical future enquiry forever. Deliberately discard them.
            const completed: Record<string, CompletedEntry> = {};
            if (candidate.completed && typeof candidate.completed === "object" && !Array.isArray(candidate.completed)) {
              for (const [savedFingerprint, rawEntry] of Object.entries(candidate.completed)) {
                if (!/^[0-9a-f]{64}$/i.test(savedFingerprint) || !rawEntry || typeof rawEntry !== "object") continue;
                const entry = rawEntry as { key?: unknown; expiresAt?: unknown };
                if (validUuid(entry.key) && typeof entry.expiresAt === "number" && entry.expiresAt > Date.now()) {
                  completed[savedFingerprint] = { key: entry.key, expiresAt: entry.expiresAt };
                }
              }
            }
            ledger = { pending, completed };
          } catch {
            ledger = emptyLedger();
          }
        }
        const completedEntry = ledger.completed[fingerprint];
        const liveCompletedKey = completedEntry && completedEntry.expiresAt > Date.now()
          ? completedEntry.key
          : undefined;
        if (!liveCompletedKey) delete ledger.completed[fingerprint];
        const submissionKey = liveCompletedKey ?? ledger.pending[fingerprint] ?? createSubmissionKey();
        if (!liveCompletedKey) ledger.pending[fingerprint] = submissionKey;
        window.localStorage.setItem(keyName, JSON.stringify(ledger));
        const row = await createGeneralEnquiry(form, schoolName, submissionKey);
        delete ledger.pending[fingerprint];
        // Very short dedupe window coalesces near-simultaneous submissions from
        // separate tabs without imposing a meaningful cooldown on a later
        // intentionally identical enquiry. An uncertain network outcome retains the pending key above.
        ledger.completed[fingerprint] = {
          key: submissionKey,
          expiresAt: Date.now() + COMPLETED_DEDUPE_WINDOW_MS,
        };
        ledger.completed = Object.fromEntries(Object.entries(ledger.completed)
          .filter(([, entry]) => entry.expiresAt > Date.now()).slice(-50));
        window.localStorage.setItem(keyName, JSON.stringify(ledger));
        return row;
      });
      setSaved(result);
      setForm(emptyForm);
      if (expanded) await loadFirstPage();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save enquiry. If the network failed after saving, retry without changing the form so the same submission can be safely recovered.");
    } finally {
      setSubmitting(false);
    }
  }

  async function changeStatus(row: GeneralEnquiryRow, status: GeneralEnquiryStatus) {
    if (pendingStatusRef.current.has(row.enquiry_uuid)) return;
    pendingStatusRef.current.add(row.enquiry_uuid);
    setPendingStatusIds(new Set(pendingStatusRef.current));
    setError("");
    const filtersAtStart = filters;
    const requestIdAtStart = requestIdRef.current;
    try {
      const updated = await updateGeneralEnquiryStatus(row.enquiry_uuid, status, row.updated_at);
      // A filter change starts a newer list request. Do not apply this response
      // to that newer result set; its own server query is authoritative.
      if (filtersRef.current !== filtersAtStart || requestIdRef.current !== requestIdAtStart) return;
      setRows(current => filtersAtStart.status !== "ALL" && updated.status !== filtersAtStart.status
        ? current.filter(item => item.enquiry_uuid !== row.enquiry_uuid)
        : current.map(item => item.enquiry_uuid === row.enquiry_uuid ? updated : item));
    } catch (cause) {
      // No optimistic row mutation is made. Do not launch a fallback refresh
      // from this potentially stale event closure: a filter change may already
      // have started a newer request. Keep the last confirmed rows and let the
      // user explicitly reload the current filter set.
      setError(cause instanceof Error ? cause.message : "Status update could not be confirmed. The displayed status remains the last confirmed value. Reload enquiries to verify the latest status.");
    } finally {
      pendingStatusRef.current.delete(row.enquiry_uuid);
      setPendingStatusIds(new Set(pendingStatusRef.current));
    }
  }

  async function downloadCard() {
    if (!cardRef.current || !saved) return;
    try {
      // Opt into source-element capture so the PDF uses this card's rendered
      // width and responsive viewport while leaving other PDF callers unchanged.
      await downloadAdmissionReportPdf(cardRef.current, `Scholarship-Discovery-${saved.code_no}`, { captureMode: "source-element" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to download the student discovery pass.");
    }
  }

  const earliestLocalDateTime = localInputDateTime(new Date(Date.now() + 60_000));
  const earliestDate = earliestLocalDateTime.slice(0, 10);
  const selectedDate = form.visitAt.slice(0, 10);
  const earliestTime = earliestLocalDateTime.slice(11, 16);
  // When the date is still blank, the time picker is treated as an appointment
  // on the earliest selectable date. This prevents time-first selection from
  // storing a past same-day value before the date field is chosen.
  const minTime = !selectedDate || selectedDate === earliestDate ? earliestTime : undefined;

  return <div className="ge-page">
    <AdmissionTabHero kicker="ADMISSION INQUIRY · STUDENT DISCOVERY" title="General" accent="Enquiry" subtitle="Capture a prospective family’s visit and invite the child to a scholarship discovery experience." badge="PARENT & STUDENT DISCOVERY" />
    <section className="ge-panel">
      <div className="ge-panel-heading"><div><span className="ge-kicker">PARENT & STUDENT DETAILS</span><h3>Book a discovery visit</h3><p>Enter the details shared at reception and select a convenient appointment.</p></div><span className="ge-heading-mark" aria-hidden="true">✦</span></div>
      <form onSubmit={submit} className="ge-form">
        <label className="admission-field">Student Name *<input value={form.studentName} maxLength={120} required placeholder="Enter student's full name" onChange={event => setForm(current => ({ ...current, studentName: event.target.value }))} /></label>
        <label className="admission-field">Current Class *<select required value={form.currentClass} onChange={event => setForm(current => ({ ...current, currentClass: event.target.value as GeneralEnquiryInput["currentClass"] }))}><option value="">Select current class</option>{CLASSES.map(value => <option key={value} value={value}>{`Class ${value}`}</option>)}</select></label>
        <label className="admission-field">Father Name *<input value={form.fatherName} maxLength={120} required placeholder="Enter father's name" onChange={event => setForm(current => ({ ...current, fatherName: event.target.value }))} /></label>
        <label className="admission-field">Father Number *<input type="tel" inputMode="tel" value={form.fatherNumber} maxLength={18} required placeholder="10-digit mobile number" onChange={event => setForm(current => ({ ...current, fatherNumber: event.target.value }))} /></label>
        <label className="admission-field">Visit Date *<input type="date" required min={earliestDate} value={selectedDate} onChange={event => setForm(current => {
          if (!event.target.value) return { ...current, visitAt: "" };
          const existingTime = current.visitAt.slice(11, 16) || "10:00";
          const safeTime = event.target.value === earliestDate && existingTime < earliestTime ? earliestTime : existingTime;
          return { ...current, visitAt: `${event.target.value}T${safeTime}` };
        })} /></label>
        <label className="admission-field">Visit Time *<input type="time" required min={minTime} value={form.visitAt.slice(11, 16)} onChange={event => setForm(current => {
          const date = current.visitAt.slice(0, 10) || earliestDate;
          const selectedTime = event.target.value;
          const safeTime = date === earliestDate && selectedTime && selectedTime < earliestTime ? earliestTime : selectedTime;
          return { ...current, visitAt: `${date}T${safeTime}` };
        })} /></label>
        <div className="ge-form-foot"><span>Appointment is recorded as <b>Booked</b> after successful submission. School timezone: Asia/Kolkata.</span><button type="submit" className="admission-primary" disabled={submitting}>{submitting ? "Booking…" : "Submit & Generate Pass"}</button></div>
      </form>
    </section>
    {error && <div className="admission-error" role="alert">{error}</div>}
    {saved && <section className="ge-result"><div className="ge-result-toolbar"><div><span className="ge-kicker">APPOINTMENT CONFIRMED</span><h3>Student discovery pass</h3></div><button type="button" className="admission-primary" onClick={() => void downloadCard()}>Download</button></div>
      <div className="ge-pass" ref={cardRef}>
        <header className="ge-pass-header">
          <div className="ge-pass-school-mark" aria-hidden="true">{schoolName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()}</div>
          <div className="ge-pass-school"><span className="ge-pass-overline">OFFICIAL SCHOOL PASS</span><h2>{schoolName}</h2><p>Invites you for a scholarship task !</p></div>
          <div className="ge-pass-type"><span>STUDENT</span><strong>DISCOVERY PASS</strong></div>
        </header>
        <div className="ge-pass-main">
          <div className="ge-pass-code"><span>PASS CODE</span><strong>{saved.code_no}</strong><small>SCHOLARSHIP DISCOVERY</small></div>
          <div className="ge-pass-student">
            <span className="ge-pass-section-label">STUDENT IDENTITY</span>
            <span className="ge-pass-field-label">STUDENT NAME</span>
            <strong className="ge-pass-student-name">{saved.student_name}</strong>
            <div className="ge-pass-admission"><span>ADMISSION SEEKING</span><strong>{saved.admission_class === "Post-12th / Higher Education" ? saved.admission_class : `Class ${saved.admission_class}`}</strong></div>
          </div>
          <div className="ge-pass-appointment">
            <div><span>VISIT DATE</span><strong>{formatDate(saved.visit_at)}</strong></div>
            <div><span>APPOINTMENT TIME</span><strong>{formatTime(saved.visit_at)}</strong></div>
          </div>
        </div>
        <footer className="ge-pass-footer">
          <div className="ge-pass-discovery"><strong>Let&apos;s discover {firstName(saved.student_name)}&apos;s potential!</strong><p>An engaging six-game experience designed to discover your child&apos;s strengths, abilities and potential.</p><p>Your child is invited to participate in six engaging discovery games.</p></div>
          <div className="ge-pass-preparation"><strong>PLEASE BRING</strong><span>Pen</span><span>Compass box</span><p>Mother and father are encouraged to accompany the child.</p></div>
          <div className="ge-pass-closing"><strong>Your discovery journey awaits!</strong><p>Our school team will contact you 24 hours before your scheduled visit.</p></div>
        </footer>
      </div>
      <div className="ge-pass-meta">Booking saved successfully · Status: <span className={statusClass(saved.status)}>{STATUS_LABEL[saved.status]}</span></div>
    </section>}
    <section className="ge-all-section"><button type="button" className="ge-all-toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}><span>All Enquiries</span><span>{expanded ? "− Hide enquiries" : "＋ View all enquiries"}</span></button>
      {expanded && <div className="ge-table-panel"><div className="ge-filters">
        <label className="admission-field">Search student or father name<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by name…" /></label>
        <label className="admission-field">Admission Class<select value={classFilter} onChange={event => setClassFilter(event.target.value)}><option value="ALL">All classes</option>{CLASSES.slice(1).map(value => <option key={value} value={value}>{`Class ${value}`}</option>)}<option value="Post-12th / Higher Education">Post-12th / Higher Education</option></select></label>
        <label className="admission-field">Time Period<select value={period} onChange={event => setPeriod(event.target.value)}><option value="30">Last 30 days</option><option value="60">Last 60 days</option><option value="90">Last 90 days</option><option value="custom">Custom date</option></select></label>
        <label className="admission-field">Status<select value={statusFilter} onChange={event => setStatusFilter(event.target.value as GeneralEnquiryStatus | "ALL")}><option value="ALL">All statuses</option><option value="booked">Booked</option><option value="visited">Visited</option><option value="not_visited">Not Visited</option><option value="denied">Denied</option></select></label>
        {period === "custom" && <><label className="admission-field">Start Date<input type="date" value={customStart} max={customEnd || undefined} onChange={event => setCustomStart(event.target.value)} /></label><label className="admission-field">End Date<input type="date" min={customStart || undefined} value={customEnd} onChange={event => setCustomEnd(event.target.value)} /></label></>}
      </div>
      <div className="ge-table-summary">{loading ? "Loading enquiries…" : `${rows.length}${nextCursor ? "+" : ""} enquiries loaded`}</div>
      {loadError && <div className="admission-error" role="alert">{loadError} <button type="button" className="admission-text-button" onClick={() => void loadFirstPage()}>Retry</button></div>}
      {!loading && rows.length === 0 ? <div className="admission-empty">No enquiries match the selected filters.</div> : <div className="ge-table-wrap"><table className="ge-table"><thead><tr><th>Enquiry Date</th><th>Student Name</th><th>Admission Class</th><th>Father Name</th><th>Contact Number</th><th>Visit Date</th><th>Time</th><th>Status</th></tr></thead><tbody>{rows.map(row => <tr key={row.enquiry_uuid}><td>{formatDate(row.created_at)}</td><td><b>{row.student_name}</b><small>{row.code_no}</small></td><td>{row.admission_class}</td><td>{row.father_name}</td><td>{row.father_number}</td><td>{formatDate(row.visit_at)}</td><td>{formatTime(row.visit_at)}</td><td><select aria-label={`Status for ${row.student_name}`} className={statusClass(row.status)} disabled={pendingStatusIds.has(row.enquiry_uuid)} value={row.status} onChange={event => void changeStatus(row, event.target.value as GeneralEnquiryStatus)}><option value="booked">Booked</option><option value="visited">Visited</option><option value="not_visited">Not Visited</option><option value="denied">Denied</option></select></td></tr>)}</tbody></table></div>}
      <div className="ge-table-footer">{nextCursor && <button type="button" className="admission-secondary" onClick={() => void loadMore()} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load more enquiries"}</button>}<button type="button" className="admission-secondary" onClick={() => setExpanded(false)}>Close</button></div></div>}
    </section>
  </div>;
}
