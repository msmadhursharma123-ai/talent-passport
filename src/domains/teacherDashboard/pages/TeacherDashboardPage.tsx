import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useAcademicYearContext } from "../../academicYear/context/AcademicYearContext";
import { getSupabaseClient } from "../../../supabaseClient";
import { loadTeacherDashboard } from "../viewmodels/TeacherDashboardViewModel";
import type {
  TeacherDashboardAssignmentRow,
  TeacherDashboardChapterRow,
  TeacherDashboardPeriodMode,
  TeacherDashboardSnapshot,
  TeacherDashboardDataFilters,
} from "../types/TeacherDashboardModels";
import "./teacherDashboard.css";
import TeacherClassroomInsightsPage from "../../portalInsights/components/TeacherClassroomInsightsPage";

type CardKey = "students" | "logs" | "doubts" | "closure" | "topics" | "subtopics" | "lessons" | "worksheets" | "unitTests" | "examPapers";
interface CardDefinition { key: CardKey; title: string; subtitle: string; icon: string; value: number | null; format?: "percent"; }

function displayNumber(value: number | null | undefined, format?: "percent"): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return format === "percent" ? `${value.toFixed(1)}%` : value.toLocaleString("en-IN");
}
function dateLabel(value: string): string {
  if (!value) return "—";
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
function todayIndiaDate(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function daysBefore(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - days);
  return value.toISOString().slice(0, 10);
}
function assignmentLabel(row: Pick<TeacherDashboardAssignmentRow, "className" | "sectionName" | "subjectName">): string {
  return `${row.className || "Class —"} · ${row.sectionName || "Section —"} · ${row.subjectName || "Subject —"}`;
}

export default function TeacherDashboardPage() {
  const { academicYear, years } = useAcademicYearContext();
  const currentAcademicYear = years.find((year) => year.isCurrent) ?? academicYear;
  const [periodMode, setPeriodMode] = useState<TeacherDashboardPeriodMode>("CURRENT_ACADEMIC_YEAR");
  const [assignmentFilter, setAssignmentFilter] = useState("ALL");
  const [rangeMode, setRangeMode] = useState("30");
  const [customStart, setCustomStart] = useState(daysBefore(todayIndiaDate(), 29));
  const [customEnd, setCustomEnd] = useState(todayIndiaDate());
  const dashboardFilters = useMemo<TeacherDashboardDataFilters>(() => {
    const endDate = rangeMode === "CUSTOM" ? customEnd : todayIndiaDate();
    const startDate = rangeMode === "CUSTOM" ? customStart : daysBefore(endDate, Number(rangeMode) - 1);
    return { assignmentUuid: assignmentFilter === "ALL" ? null : assignmentFilter, startDate, endDate };
  }, [assignmentFilter, rangeMode, customStart, customEnd]);
  const [snapshot, setSnapshot] = useState<TeacherDashboardSnapshot | null>(null);
  const snapshotCriteriaKey = useRef<string | null>(null);
  const currentCriteriaKey = useMemo(() => JSON.stringify({ periodMode, academicYearId: periodMode === "CURRENT_ACADEMIC_YEAR" ? currentAcademicYear?.id ?? null : null, assignmentUuid: dashboardFilters.assignmentUuid, startDate: dashboardFilters.startDate, endDate: dashboardFilters.endDate }), [periodMode, currentAcademicYear?.id, dashboardFilters]);
  // Keep the last successful snapshot available during transient refresh failures.
  // This also keeps the Realtime/polling subscription alive while a retry is pending.
  const snapshotRef = useRef<TeacherDashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCard, setSelectedCard] = useState<CardKey | null>(null);
  const [selectedAssignment, setSelectedAssignment] = useState<TeacherDashboardAssignmentRow | null>(null);
  const requestId = useRef(0);
  const loadingRef = useRef(false);

  // A snapshot is valid only for the exact period and dashboard filters that
  // produced it. Invalidate it before changing those criteria so old figures
  // can never remain visible beneath newly selected filter labels.
  const invalidateSnapshotForCriteriaChange = useCallback(() => {
    requestId.current += 1;
    loadingRef.current = false;
    setError(null);
    setSelectedCard(null);
    setSelectedAssignment(null);
    setLoading(true);
  }, []);

  const refresh = useCallback(async () => {
    const request = ++requestId.current;
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const result = await loadTeacherDashboard({
        periodMode,
        academicYear: periodMode === "CURRENT_ACADEMIC_YEAR" ? currentAcademicYear : null,
      }, dashboardFilters);
      if (request !== requestId.current) return;
      snapshotRef.current = result;
      snapshotCriteriaKey.current = currentCriteriaKey;
      setSnapshot(result);
    } catch (cause: any) {
      if (request !== requestId.current) return;
      const detail = cause?.message ?? "Teacher Dashboard could not be loaded.";
      if (snapshotRef.current && snapshotCriteriaKey.current === currentCriteriaKey) {
        // Retain the last known-good data. The active snapshot keeps the
        // school-scoped Realtime channel and polling fallback mounted.
        setError(`Refresh failed. Showing the last successfully loaded data. ${detail}`);
      } else {
        snapshotRef.current = null;
        snapshotCriteriaKey.current = null;
        setSnapshot(null);
        setError(detail);
      }
    } finally {
      if (request === requestId.current) { loadingRef.current = false; setLoading(false); }
    }
  }, [periodMode, currentAcademicYear?.id, dashboardFilters, currentCriteriaKey]);

  useEffect(() => {
    void refresh();
    return () => { requestId.current += 1; };
  }, [refresh]);

  // Match School Overview's freshness contract: Realtime is the fast path;
  // bounded polling is the fallback for dropped events or unavailable publication.
  useEffect(() => {
    const schoolUuid = snapshot?.schoolUuid;
    if (!schoolUuid) return;
    const supabase = getSupabaseClient() as any;
    let active = true;
    let debounce: number | undefined;
    const requestRefresh = () => {
      if (debounce !== undefined) window.clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        if (active && !loadingRef.current) void refresh();
      }, 1200);
    };
    const channel = supabase?.channel?.(`teacher-dashboard-live-${schoolUuid}`);
    if (channel?.on) {
      channel
        .on("postgres_changes", { event: "*", schema: "public", table: "student_daily_feedback", filter: `school_uuid=eq.${schoolUuid}` }, requestRefresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "teacher_daily_logs" }, requestRefresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "pending_teacher_doubts" }, requestRefresh)
        .subscribe();
    }
    const poll = window.setInterval(requestRefresh, 30000);
    return () => {
      active = false;
      if (debounce !== undefined) window.clearTimeout(debounce);
      window.clearInterval(poll);
      if (channel && supabase?.removeChannel) void supabase.removeChannel(channel);
    };
  }, [snapshot?.schoolUuid, refresh]);

  const changeAssignmentFilter = useCallback((value: string) => {
    if (value === assignmentFilter) return;
    invalidateSnapshotForCriteriaChange();
    setAssignmentFilter(value);
  }, [assignmentFilter, invalidateSnapshotForCriteriaChange]);

  const changeRangeMode = useCallback((value: string) => {
    if (value === rangeMode) return;
    invalidateSnapshotForCriteriaChange();
    setRangeMode(value);
  }, [rangeMode, invalidateSnapshotForCriteriaChange]);

  const changeCustomStart = useCallback((value: string) => {
    if (value === customStart) return;
    invalidateSnapshotForCriteriaChange();
    setCustomStart(value);
  }, [customStart, invalidateSnapshotForCriteriaChange]);

  const changeCustomEnd = useCallback((value: string) => {
    if (value === customEnd) return;
    invalidateSnapshotForCriteriaChange();
    setCustomEnd(value);
  }, [customEnd, invalidateSnapshotForCriteriaChange]);

  const clearDashboardFilters = useCallback(() => {
    const resetEnd = todayIndiaDate();
    const resetStart = daysBefore(resetEnd, 29);
    const alreadyAtDefaults =
      assignmentFilter === "ALL" &&
      rangeMode === "30" &&
      customStart === resetStart &&
      customEnd === resetEnd;

    invalidateSnapshotForCriteriaChange();
    setAssignmentFilter("ALL");
    setRangeMode("30");
    setCustomStart(resetStart);
    setCustomEnd(resetEnd);

    // If Clear Filters is pressed while every control is already at its
    // default value, React has no changed dependency to trigger the loading
    // effect. Explicitly reload so clearing can also recover an unavailable
    // or previously failed dashboard snapshot.
    if (alreadyAtDefaults) void refresh();
  }, [assignmentFilter, rangeMode, customStart, customEnd, invalidateSnapshotForCriteriaChange, refresh]);

  const changePeriodMode = useCallback((nextMode: TeacherDashboardPeriodMode) => {
    if (nextMode === periodMode) return;
    // Invalidate any request for the previous period. Keep the previous
    // dashboard visible under a preparing indicator until the new snapshot arrives.
    requestId.current += 1;
    loadingRef.current = false;
    setError(null);
    setSelectedCard(null);
    setSelectedAssignment(null);
    // An assignment from one period may not exist in the other period.
    // Reset that scope instead of issuing a request with a stale assignment ID.
    setAssignmentFilter("ALL");
    setLoading(true);
    setPeriodMode(nextMode);
  }, [periodMode]);

  const cards = useMemo<CardDefinition[]>(() => {
    const values = snapshot?.cards;
    return [
      { key: "students", title: "Students", subtitle: "Unique assigned students", icon: "♙", value: values?.uniqueStudents ?? null },
      { key: "logs", title: "Daily Logs", subtitle: "Submitted teaching logs", icon: "▤", value: values?.dailyLogs ?? null },
      { key: "doubts", title: "Active Doubts", subtitle: "Currently unresolved", icon: "?", value: values?.activeDoubts ?? null },
      { key: "closure", title: "Doubt Closure", subtitle: "Resolved doubt percentage", icon: "✓", value: values?.doubtClosureRate ?? null, format: "percent" },
      { key: "topics", title: "Topics Taught", subtitle: "Distinct topics recorded", icon: "▧", value: values?.topicsTaught ?? null },
      { key: "subtopics", title: "Subtopics Taught", subtitle: "Distinct subtopics recorded", icon: "☷", value: values?.subtopicsTaught ?? null },
      { key: "lessons", title: "Lesson Plans", subtitle: "Submitted lesson plans", icon: "▣", value: values?.lessonPlans ?? null },
      { key: "worksheets", title: "Worksheets", subtitle: "Submitted worksheets", icon: "▤", value: values?.worksheets ?? null },
      { key: "unitTests", title: "Unit Tests", subtitle: "Submitted unit tests", icon: "✎", value: values?.unitTests ?? null },
      { key: "examPapers", title: "Exam Papers", subtitle: "Submitted exam papers", icon: "▥", value: values?.examPapers ?? null },
    ];
  }, [snapshot]);

  const periodLabel = periodMode === "CURRENT_ACADEMIC_YEAR"
    ? (snapshot?.academicYearCode || currentAcademicYear?.academicYearCode || "Current Academic Year")
    : "All-Time History";

  return (
    <div className="teacher-dashboard-page">
      <div className="tdash-header">
        <div>
          <div className="tdash-eyebrow">CLASSROOM INTELLIGENCE</div>
          <h1>Teacher Dashboard</h1>
          <p>Teaching activity and learning evidence across your assigned classes.</p>
        </div>
        <div className="tdash-header-actions">
          <div className="tdash-period-switch" role="group" aria-label="Dashboard period">
            <button type="button" className={periodMode === "CURRENT_ACADEMIC_YEAR" ? "active" : ""} onClick={() => changePeriodMode("CURRENT_ACADEMIC_YEAR")}>Current Year</button>
            <button type="button" className={periodMode === "ALL_TIME" ? "active" : ""} onClick={() => changePeriodMode("ALL_TIME")}>All-Time</button>
          </div>
          <button type="button" className="tdash-refresh" onClick={() => void refresh()} disabled={loading} aria-label="Refresh dashboard">↻ <span>Refresh</span></button>
        </div>
      </div>

      <div className="tdash-period-caption">Showing: <strong>{periodLabel}</strong>{periodMode === "ALL_TIME" ? <span> · Historical records are read-only</span> : null}</div>

      {error ? <div className="tdash-state tdash-error"><strong>{snapshot ? "Dashboard refresh issue" : "Dashboard data unavailable"}</strong><span>{error}</span><button type="button" onClick={() => void refresh()}>Retry</button></div> : null}
      {loading && !snapshot ? <div className="tdash-state">Loading your teaching overview…</div> : null}
      {loading && snapshot ? <div className="tdash-preparing" role="status" aria-live="polite"><span className="tdash-preparing-spinner" aria-hidden="true" />Preparing the data for your selected filters…</div> : null}
      {!loading && !error && snapshot && snapshot.assignments.length === 0 ? <div className="tdash-state">No teacher assignments were found for this period.</div> : null}

      <div className="tdash-card-grid" aria-busy={loading}>
        {cards.map((card) => (
          <button type="button" key={card.key} className={`tdash-card tdash-card-${({students:"orange",logs:"blue",doubts:"green",closure:"purple",topics:"orange",subtopics:"blue",lessons:"green",worksheets:"purple",unitTests:"orange",examPapers:"blue"} as Record<CardKey,string>)[card.key]}`} onClick={() => setSelectedCard(card.key)} disabled={!snapshot || loading}>
            <span className="tdash-card-icon" aria-hidden="true">{card.icon}</span>
            <span className="tdash-card-copy"><span className="tdash-card-title">{card.title}</span><strong>{displayNumber(card.value, card.format)}</strong><small>{card.subtitle}</small></span>
            <span className="tdash-card-arrow" aria-hidden="true">↗</span>
          </button>
        ))}
      </div>

      {snapshot ? (
        <>
          <section className="tdash-filter-panel" aria-label="Dashboard filters">
            <div className="tdash-filter-field">
              <label htmlFor="tdash-assignment-filter">CLASS / SECTION / SUBJECT</label>
              <select id="tdash-assignment-filter" value={assignmentFilter} onChange={(event) => changeAssignmentFilter(event.target.value)}>
                <option value="ALL">All Assignments</option>
                {snapshot.availableAssignments.map((row) => <option key={row.assignmentUuid} value={row.assignmentUuid}>{assignmentLabel(row)}</option>)}
              </select>
            </div>
            <div className="tdash-filter-field">
              <label htmlFor="tdash-range-filter">TIME PERIOD</label>
              <select id="tdash-range-filter" value={rangeMode} onChange={(event) => changeRangeMode(event.target.value)}>
                <option value="30">Last 30 Days</option><option value="60">Last 60 Days</option><option value="90">Last 90 Days</option><option value="CUSTOM">Custom</option>
              </select>
            </div>
            {rangeMode === "CUSTOM" ? <div className="tdash-filter-custom">
              <label>From <input type="date" value={customStart} max={customEnd || undefined} onChange={(event) => changeCustomStart(event.target.value)} /></label>
              <label>To <input type="date" value={customEnd} min={customStart || undefined} onChange={(event) => changeCustomEnd(event.target.value)} /></label>
            </div> : null}
            <div className="tdash-filter-footer"><span>{loading ? "Preparing assignment rows for the selected filters…" : `${snapshot.assignments.length} assignment rows match the current filters.`}</span>
              <button type="button" onClick={clearDashboardFilters}>Clear filters</button>
            </div>
          </section>
          <section className="tdash-table-section">
            <div className="tdash-section-heading"><div><h2>Teacher Assignment Overview</h2><p>One row per assigned class, section and subject. Select a row for chapter-level details.</p></div><span>{loading ? "Preparing…" : `${snapshot.assignments.length} assignments`}</span></div>
            <div className="tdash-table-scroll" role="region" aria-label="Teacher assignment overview table" tabIndex={0}>
              <table className="tdash-assignment-table">
                <thead><tr>
                  <th className="tdash-sticky-col tdash-sticky-one">Class</th><th className="tdash-sticky-col tdash-sticky-two">Section</th><th className="tdash-sticky-col tdash-sticky-three">Subject</th>
                  <th>Teacher</th><th>Subtopics</th><th>Topics</th><th>Students</th><th>Response %</th><th>Understanding %</th><th>Partial %</th><th>Didn't Understand %</th><th>Doubts Raised</th><th>Resolved</th><th>Active Doubts</th><th>Doubt %</th><th>Closure %</th><th>Class Health %</th>
                </tr></thead>
                <tbody>
                  {snapshot.assignments.map((row) => (
                    <tr key={row.assignmentUuid} onClick={() => { if (!loading) setSelectedAssignment(row); }} tabIndex={loading ? -1 : 0} aria-disabled={loading} onKeyDown={(event) => { if (!loading && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setSelectedAssignment(row); } }} aria-label={`View chapter details for ${assignmentLabel(row)}`}>
                      <td className="tdash-sticky-col tdash-sticky-one">{row.className}</td><td className="tdash-sticky-col tdash-sticky-two">{row.sectionName}</td><td className="tdash-sticky-col tdash-sticky-three">{row.subjectName}</td>
                      <td>{row.teacherName}</td><td>{displayNumber(row.subtopicsTaught)}</td><td>{displayNumber(row.topicsTaught)}</td><td>{displayNumber(row.totalStudents)}</td><td>{displayNumber(row.responseRate, "percent")}</td><td>{displayNumber(row.understandingRate, "percent")}</td><td>{displayNumber(row.partialUnderstandingRate, "percent")}</td><td>{displayNumber(row.didntUnderstandRate, "percent")}</td><td>{displayNumber(row.doubtsRaised)}</td><td>{displayNumber(row.doubtsResolved)}</td><td>{displayNumber(row.activeDoubts)}</td><td>{displayNumber(row.doubtRate, "percent")}</td><td>{displayNumber(row.doubtClosureRate, "percent")}</td><td>{displayNumber(row.classHealthPercentage, "percent")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="tdash-table-hint">Scroll horizontally to view all metrics. The first three assignment columns remain visible.</div>
          </section>
        </>
      ) : null}

      <TeacherClassroomInsightsPage filters={{ assignmentUuid: dashboardFilters.assignmentUuid, startDate: dashboardFilters.startDate, endDate: dashboardFilters.endDate, periodMode }} />
      {selectedCard && snapshot && !loading ? <CardDetailModal cardKey={selectedCard} snapshot={snapshot} onClose={() => setSelectedCard(null)} /> : null}
      {selectedAssignment && snapshot && !loading ? <ChapterDetailModal assignment={selectedAssignment} rows={snapshot.chaptersByAssignment[selectedAssignment.assignmentUuid] ?? []} unassignedDoubts={snapshot.unassignedChapterDoubtsByAssignment[selectedAssignment.assignmentUuid] ?? null} onClose={() => setSelectedAssignment(null)} /> : null}
    </div>
  );
}

function CardDetailModal({ cardKey, snapshot, onClose }: { cardKey: CardKey; snapshot: TeacherDashboardSnapshot; onClose: () => void }) {
  const assignment = (id: string) => snapshot.assignments.find((row) => row.assignmentUuid === id);
  const titleMap: Record<CardKey, string> = { students: "Students by Assignment", logs: "Daily Logs by Assignment", doubts: "Active Doubts by Assignment", closure: "Doubt Closure by Assignment", topics: "Topics Taught", subtopics: "Subtopics Taught", lessons: "Lesson Plans by Assignment", worksheets: "Worksheets by Assignment", unitTests: "Unit Tests by Assignment", examPapers: "Exam Papers by Assignment" };
  const topicRows = snapshot.topicHistory;
  const subtopicRows = snapshot.subtopicHistory;
  const historyMode = cardKey === "topics" || cardKey === "subtopics";
  return <Modal title={titleMap[cardKey]} onClose={onClose}>
    {historyMode ? (
      <div className="tdash-detail-table-wrap"><table className="tdash-detail-table"><thead><tr><th>Class / Section / Subject</th><th>Chapter</th><th>Topic</th>{cardKey === "subtopics" ? <th>Subtopic</th> : null}<th>Date</th></tr></thead><tbody>
        {(cardKey === "topics" ? topicRows : subtopicRows).map((row, index) => <tr key={`${row.dailyLogUuid}-${index}`}><td>{assignment(row.assignmentUuid) ? assignmentLabel(assignment(row.assignmentUuid)!) : "Assignment unavailable"}</td><td>{row.chapterName}</td><td>{row.topicName || "—"}</td>{cardKey === "subtopics" ? <td>{(row as any).subtopicName}</td> : null}<td>{dateLabel(row.date)}</td></tr>)}
        {(cardKey === "topics" ? topicRows : subtopicRows).length === 0 ? <tr><td colSpan={cardKey === "subtopics" ? 5 : 4} className="tdash-empty-cell">No teaching history recorded for this period.</td></tr> : null}
      </tbody></table></div>
    ) : (
      <div className="tdash-detail-table-wrap"><table className="tdash-detail-table"><thead><tr><th>Class / Section / Subject</th><th>{cardKey === "students" ? "Students" : cardKey === "logs" ? "Daily Logs" : cardKey === "doubts" ? "Active Doubts" : cardKey === "closure" ? "Closure %" : "Submitted"}</th></tr></thead><tbody>
        {snapshot.assignments.map((row) => <tr key={row.assignmentUuid}><td>{assignmentLabel(row)}</td><td>{displayNumber(cardValue(row, cardKey), cardKey === "closure" ? "percent" : undefined)}</td></tr>)}
        {snapshot.assignments.length === 0 ? <tr><td colSpan={2} className="tdash-empty-cell">No assignments found.</td></tr> : null}
      </tbody></table></div>
    )}
    {cardKey === "students" ? <p className="tdash-modal-note">The teacher-wide total deduplicates students by student UUID. A student may appear in more than one assignment-level row when the teacher teaches multiple subjects to the same class.</p> : null}
    {cardKey === "students" && snapshot.assignments.some((row) => row.totalStudents === null) ? <p className="tdash-modal-note">Some assignment rosters could not be verified. Those counts are shown as unavailable and are not treated as zero.</p> : null}
    {snapshot.unattributedPlannerDocuments > 0 && ["lessons", "worksheets", "unitTests", "examPapers"].includes(cardKey) ? <p className="tdash-modal-note">{snapshot.unattributedPlannerDocuments} submitted planner document(s) could not be attributed to exactly one assignment. They are not duplicated across assignment rows.</p> : null}
  </Modal>;
}

function cardValue(row: TeacherDashboardAssignmentRow, key: CardKey): number | null {
  switch (key) {
    case "students": return row.totalStudents;
    case "logs": return row.dailyLogs;
    case "doubts": return row.activeDoubts;
    case "closure": return row.doubtClosureRate;
    case "lessons": return row.lessonPlans;
    case "worksheets": return row.worksheets;
    case "unitTests": return row.unitTests;
    case "examPapers": return row.examPapers;
    default: return null;
  }
}

function ChapterDetailModal({ assignment, rows, unassignedDoubts, onClose }: { assignment: TeacherDashboardAssignmentRow; rows: TeacherDashboardChapterRow[]; unassignedDoubts: number | null; onClose: () => void }) {
  return <Modal title={`Chapter Breakdown · ${assignmentLabel(assignment)}`} onClose={onClose}>
    <div className="tdash-detail-table-wrap"><table className="tdash-detail-table"><thead><tr><th>Chapter</th><th>Topics</th><th>Subtopics</th><th>Understanding</th><th>Difficulty</th><th>Doubts</th><th>Resolved</th><th>Active</th><th>Closure</th></tr></thead><tbody>
      {rows.map((row, index) => <tr key={`${row.chapterName}-${index}`}><td>{row.chapterName}</td><td>{row.topicsTaught}</td><td>{row.subtopicsTaught}</td><td>{displayNumber(row.understandingRate, "percent")}</td><td>{row.difficulty}</td><td>{displayNumber(row.doubtsRaised)}</td><td>{displayNumber(row.doubtsResolved)}</td><td>{displayNumber(row.activeDoubts)}</td><td>{displayNumber(row.doubtClosureRate, "percent")}</td></tr>)}
      {rows.length === 0 ? <tr><td colSpan={9} className="tdash-empty-cell">No chapter-level teaching evidence is available for this assignment in the selected period.</td></tr> : null}
    </tbody></table></div>
    {unassignedDoubts !== null && unassignedDoubts > 0 ? <p className="tdash-modal-note">{unassignedDoubts} doubt(s) could not be linked to a chapter's teaching log and are kept separate rather than assigned to an incorrect chapter.</p> : null}
  </Modal>;
}

function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return <div className="tdash-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="tdash-modal" role="dialog" aria-modal="true" aria-label={title}>
      <header className="tdash-modal-header"><div><span>TEACHER INTELLIGENCE</span><h2>{title}</h2></div><button type="button" onClick={onClose} aria-label="Close details">×</button></header>
      <div className="tdash-modal-body">{children}</div>
    </section>
  </div>;
}
