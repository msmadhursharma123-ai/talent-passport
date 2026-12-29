import { useEffect, useMemo, useState } from "react";
import { getCurrentSchool, type SchoolIdentity } from "../../../services/identityService";
import { loadSchoolReferralRequests, type SchoolReferralPageCursor } from "../repository/SchoolReferralRepository";
import { REFERRAL_CLASSES, type SchoolReferralRow } from "../types";
import "../styles/schoolReferrals.css";

type Period = "all" | "30" | "60" | "90" | "custom";
type TypeFilter = "all" | "student" | "teacher";

export default function SchoolReferralRequestsPage() {
  const school: SchoolIdentity | null = (() => { try { return getCurrentSchool(); } catch { return null; } })();
  const [rows, setRows] = useState<SchoolReferralRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [pageCursor, setPageCursor] = useState<SchoolReferralPageCursor | null>(null);
  const [seenCount, setSeenCount] = useState(0);
  const [cursorHistory, setCursorHistory] = useState<Array<{ cursor: SchoolReferralPageCursor | null; seen: number }>>([]);
  const [nextPageCursor, setNextPageCursor] = useState<SchoolReferralPageCursor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<Period>("all");
  const [type, setType] = useState<TypeFilter>("all");
  const [className, setClassName] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const queryFilters = useMemo(() => {
    const now = new Date();
    let createdAfter: string | undefined;
    let createdBefore: string | undefined;
    if (period === "30" || period === "60" || period === "90") {
      const cutoff = new Date(now);
      cutoff.setDate(cutoff.getDate() - Number(period));
      createdAfter = cutoff.toISOString();
    } else if (period === "custom") {
      if (startDate) createdAfter = new Date(`${startDate}T00:00:00`).toISOString();
      if (endDate) {
        const exclusive = new Date(`${endDate}T00:00:00`);
        exclusive.setDate(exclusive.getDate() + 1);
        createdBefore = exclusive.toISOString();
      }
    }
    return {
      search,
      referrerType: type,
      currentClass: className,
      createdAfter,
      createdBefore,
    };
  }, [search, type, className, period, startDate, endDate]);

  useEffect(() => {
    setLoading(true);
    setTotalCount(0);
    setPageCursor(null);
    setSeenCount(0);
    setCursorHistory([]);
    setNextPageCursor(null);
  }, [queryFilters]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      if (!school?.schoolUuid) {
        setError("School identity is unavailable. Please sign in again.");
        setLoading(false);
        return;
      }
      void loadSchoolReferralRequests(school.schoolUuid, queryFilters, pageCursor, pageCursor ? totalCount : null)
        .then(data => {
          if (active) {
            setRows(data.rows);
            setTotalCount(data.totalCount);
            setNextPageCursor(data.nextCursor);
          }
        })
        .catch(e => { if (active) { setRows([]); setTotalCount(0); setNextPageCursor(null); setError(e instanceof Error ? e.message : "Unable to load references."); } })
        .finally(() => { if (active) setLoading(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [school?.schoolUuid, queryFilters, reloadKey, pageCursor, seenCount]);

  const loadMoreAvailable = nextPageCursor !== null;
  const dateLabel = (value: string) => new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  return <div className="tp-referral-admin-page">
    <header className="tp-referral-admin-heading"><div><span className="tp-referral-eyebrow">ADMISSION & COMMUNITY GROWTH</span><h1>References Request</h1><p>Review student and teacher referrals submitted for {school?.schoolName || "your school"}.</p></div><div className="tp-referral-admin-heading-actions">
      <button type="button" className="tp-referral-secondary" onClick={() => { setLoading(true); setPageCursor(null); setSeenCount(0); setCursorHistory([]); setNextPageCursor(null); setReloadKey(value => value + 1); }} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
      <div className="tp-referral-admin-count"><strong>{totalCount}</strong><span>Matching at refresh</span></div>
    </div></header>
    <section className="tp-referral-admin-panel">
      <div className="tp-referral-admin-toolbar"><label className="tp-referral-search">Search referred student<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Enter student name…" /></label>
        <label>Time period<select value={period} onChange={e => setPeriod(e.target.value as Period)}><option value="all">All time</option><option value="30">Last 30 days</option><option value="60">Last 60 days</option><option value="90">Last 90 days</option><option value="custom">Custom date selection</option></select></label>
        <label>Reference by<select value={type} onChange={e => setType(e.target.value as TypeFilter)}><option value="all">Students & teachers</option><option value="student">Students</option><option value="teacher">Teachers</option></select></label>
        <label>Referred class<select value={className} onChange={e => setClassName(e.target.value)}><option value="all">All classes</option>{REFERRAL_CLASSES.map(c => <option key={c} value={c}>{c === "LKG" || c === "UKG" ? c : `Class ${c}`}</option>)}</select></label>
      </div>
      {period === "custom" && <div className="tp-referral-date-range"><label>From<input type="date" value={startDate} onChange={e => { setStartDate(e.target.value); if (endDate && e.target.value > endDate) setEndDate(""); }} /></label><label>To<input type="date" value={endDate} min={startDate || undefined} onChange={e => setEndDate(e.target.value)} /></label></div>}
      {error && <><p className="tp-referral-error" role="alert">{error}</p><button type="button" className="tp-referral-secondary" onClick={() => { setLoading(true); setReloadKey(value => value + 1); }}>Try again</button></>}
      {loading ? <div className="tp-referral-empty">Loading reference requests…</div> : rows.length === 0 ? <div className="tp-referral-empty">No reference requests match the selected filters.</div> : <div className="tp-referral-table-wrap"><table className="tp-referral-table"><thead><tr><th>Referred Student Name</th><th>Current Class</th><th>Current School</th><th>Father Name</th><th>Father Contact</th><th>Mother Name</th><th>Mother Contact</th><th>Referred By</th><th>Reference Type</th><th>Date of Reference</th><th>Why Referred</th></tr></thead><tbody>{rows.map(row => <tr key={row.referral_uuid}><td data-label="Referred Student Name"><strong>{row.referred_student_name}</strong></td><td data-label="Current Class">{row.current_class}</td><td data-label="Current School">{row.current_school}</td><td data-label="Father Name">{row.father_name}</td><td data-label="Father Contact">{row.father_contact}</td><td data-label="Mother Name">{row.mother_name}</td><td data-label="Mother Contact">{row.mother_contact}</td><td data-label="Referred By">{row.referrer_name}{row.referrer_type === "student" && row.referrer_class ? <small>Student · Class {row.referrer_class}</small> : null}</td><td data-label="Reference Type"><span className={`tp-referral-type tp-referral-type-${row.referrer_type}`}>{row.referrer_type === "student" ? "Student" : "Teacher"}</span></td><td data-label="Date of Reference">{dateLabel(row.created_at)}</td><td data-label="Why Referred">{row.reasons?.join("; ") || "—"}</td></tr>)}</tbody></table></div>}
      {!loading && (totalCount > 0 || rows.length > 0) && <div className="tp-referral-pagination">
        <span>Showing {seenCount + rows.length} loaded{nextPageCursor ? " · more available" : " · end of results"}</span>
        <div>
          <button type="button" className="tp-referral-secondary" disabled={cursorHistory.length === 0 || loading} onClick={() => {
            const previous = cursorHistory[cursorHistory.length - 1];
            if (!previous) return;
            setLoading(true);
            setCursorHistory(history => history.slice(0, -1));
            setPageCursor(previous.cursor);
            setSeenCount(previous.seen);
          }}>Previous</button>
          <button type="button" className="tp-referral-secondary" disabled={!loadMoreAvailable || loading} onClick={() => {
            setLoading(true);
            setCursorHistory(history => [...history, { cursor: pageCursor, seen: seenCount }]);
            setPageCursor(nextPageCursor);
            setSeenCount(value => value + rows.length);
          }}>Next</button>
        </div>
      </div>}
    </section>
  </div>;
}
