import React, { useEffect, useMemo, useRef, useState } from "react";
import { loadSchoolIntelligenceWithDetailRaw } from "../../../schoolIntelligence/viewmodels/SchoolIntelligenceViewModel";
import type { SchoolClassroomHealthRow, SchoolIntelligenceSnapshot } from "../../../schoolIntelligence/types/SchoolIntelligenceModels";
import type { SchoolIntelligenceRawData } from "../../../schoolIntelligence/repository/SchoolIntelligenceRepository";
import { buildSchoolOverviewTableRowDetail } from "../../../schoolIntelligence/analytics/SchoolOverviewTableRowDetailEngine";
import SchoolOverviewTableRowDetailPopup from "../../../schoolIntelligence/components/SchoolOverviewTableRowDetailPopup";
import type { SchoolOverviewTableRowDetailSnapshot } from "../../../schoolIntelligence/types/SchoolOverviewTableRowDetailModels";
import { calculateUnweightedAveragePercentage, calculateUnweightedAveragePercentageFromSum } from "../../../learningAnalytics/canonical/LearningAnalyticsCanonicalService";
import { getSupabaseClient } from "../../../../supabaseClient";
import "../styles/schoolTrackingOverviewTableV14.css";

type SortKey = "responseRate" | "understandingRate" | "partialUnderstandingRate" | "doubtRate" | "doubtClosureRate";
type Period = 30 | 60 | 90 | "custom";
function todayIso(){ return new Date().toISOString().slice(0,10); }
function daysAgoIso(days:number){ const date=new Date(); date.setDate(date.getDate()-(days-1)); return date.toISOString().slice(0,10); }

function classKey(row: SchoolClassroomHealthRow) { return JSON.stringify([String(row.className ?? ""), String(row.sectionName ?? "")]); }
function classLabel(row: SchoolClassroomHealthRow) { return `Class ${row.className} · Section ${row.sectionName}`; }

export default function SchoolTrackingOverviewTable() {
  const [snapshot, setSnapshot] = useState<SchoolIntelligenceSnapshot | null>(null);
  const [detailRaw, setDetailRaw] = useState<SchoolIntelligenceRawData | null>(null);
  const [detail, setDetail] = useState<SchoolOverviewTableRowDetailSnapshot | null>(null);
  const [detailError, setDetailError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [customStart, setCustomStart] = useState(daysAgoIso(30));
  const [customEnd, setCustomEnd] = useState(todayIso());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<Period>(30);
  const [classes, setClasses] = useState<string[]>([]);
  const [classMenuOpen, setClassMenuOpen] = useState(false);
  const classMenuRef = useRef<HTMLDivElement | null>(null);
  const [subject, setSubject] = useState("ALL");
  const [teacher, setTeacher] = useState("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("doubtClosureRate");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [loadedPeriodDates, setLoadedPeriodDates] = useState<{startDate:string;endDate:string} | null>(null);
  const [liveRefreshTick, setLiveRefreshTick] = useState(0);
  const refreshRequestRef = useRef(0);

  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    setDetail(null); setDetailError(""); setDetailLoading(false);
    // Match School Overview's custom-range guard: never interpret incomplete or
    // reversed dates as an all-history query.
    if (period === "custom" && (!customStart || !customEnd || customStart > customEnd || customEnd > todayIso())) {
      setSnapshot(null); setDetailRaw(null); setLoadedPeriodDates(null);
      setError(!customStart || !customEnd ? "Choose both start and end dates." : "Choose a valid date range ending today or earlier.");
      setLoading(false);
      return () => { active = false; };
    }
    const endDate = todayIso();
    const startDate = period === "custom" ? customStart : daysAgoIso(period);
    const dates = {startDate, endDate: period === "custom" ? customEnd : endDate};
    setLoadedPeriodDates(dates);
    const request = loadSchoolIntelligenceWithDetailRaw(undefined, dates.startDate, dates.endDate);
    request
      .then(result => { if (active) { setSnapshot(result.snapshot); setDetailRaw(result.detailRaw); } })
      .catch(() => { if (active) { setSnapshot(null); setDetailRaw(null); setError("School Overview evidence could not be loaded. Please retry from the authenticated school-admin session."); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; refreshRequestRef.current += 1; };
  }, [period, customStart, customEnd]);

  // Keep this embedded School Overview table fresh using the same event sources
  // and bounded 30-second fallback polling as the canonical School Overview page.
  useEffect(() => {
    const schoolUuid = snapshot?.schoolUuid;
    if (!schoolUuid) return;
    const supabase = getSupabaseClient() as any;
    let active = true;
    let debounce: number | undefined;
    const requestRefresh = () => {
      if (debounce !== undefined) window.clearTimeout(debounce);
      debounce = window.setTimeout(() => { if (active) setLiveRefreshTick(value => value + 1); }, 1200);
    };
    const channel = supabase?.channel?.(`school-tracking-overview-live-${schoolUuid}`);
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
  }, [snapshot?.schoolUuid]);

  useEffect(() => {
    if (loading || liveRefreshTick === 0 || !loadedPeriodDates) return;
    let active = true;
    const requestId = ++refreshRequestRef.current;
    loadSchoolIntelligenceWithDetailRaw(undefined, loadedPeriodDates.startDate, loadedPeriodDates.endDate, { forceRefresh: true })
      .then(result => {
        if (!active || requestId !== refreshRequestRef.current) return;
        setDetail(null); setDetailError(""); setDetailLoading(false);
        setSnapshot(result.snapshot); setDetailRaw(result.detailRaw);
      })
      .catch(() => { /* Retain the last known-good paired snapshot; next event/poll retries. */ })
      .finally(() => { /* No page-level loading state for background refreshes. */ });
    return () => { active = false; };
  }, [liveRefreshTick, loading, loadedPeriodDates]);

  useEffect(() => {
    if (!classMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (classMenuRef.current && !classMenuRef.current.contains(event.target as Node)) setClassMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setClassMenuOpen(false); };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [classMenuOpen]);

  const classOptions = useMemo(() => Array.from(new Map((snapshot?.classrooms ?? []).map(row => [classKey(row), classLabel(row)])).entries()).map(([value,label]) => ({value,label})).sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true})), [snapshot]);
  const subjects = useMemo(() => Array.from(new Set((snapshot?.classrooms ?? []).map(row=>row.subjectName).filter(Boolean))).sort(), [snapshot]);
  const teachers = useMemo(() => Array.from(new Map((snapshot?.classrooms ?? []).map(row=>[row.teacherUuid,row.teacherName])).entries()).map(([uuid,name])=>({uuid,name})).sort((a,b)=>a.name.localeCompare(b.name)), [snapshot]);

  const rows = useMemo(() => (snapshot?.classrooms ?? []).filter(row =>
    (classes.length === 0 || classes.includes(classKey(row))) &&
    (subject === "ALL" || row.subjectName === subject) &&
    (teacher === "ALL" || row.teacherUuid === teacher)
  ).map(row => ({...row, classHealthPercentage: calculateUnweightedAveragePercentageFromSum(row.healthPercentageSum,row.healthLectureCount)}))
    .sort((a,b) => { const delta = a[sortKey]-b[sortKey]; return sortDirection === "asc" ? delta : -delta; }), [snapshot,classes,subject,teacher,sortKey,sortDirection]);

  const showClassAverages = classes.length > 0 && subject === "ALL" && teacher === "ALL";
  const groupedRows = useMemo(() => {
    if (!showClassAverages) return [];
    return classes.flatMap(key => {
      const groupRows = rows.filter(row => classKey(row) === key);
      if (!groupRows.length) return [];
      const avg = (values:number[]) => calculateUnweightedAveragePercentage(values);
      return [{key,label:classOptions.find(item=>item.value===key)?.label ?? groupRows[0].classroom,rows:groupRows,average:{topics:avg(groupRows.map(row=>row.topicsTaught)),subtopics:avg(groupRows.map(row=>row.subtopicsTaught)),students:groupRows[0].totalStudents,response:avg(groupRows.map(row=>row.responseRate)),understanding:avg(groupRows.map(row=>row.understandingRate)),didnt:avg(groupRows.map(row=>row.didntUnderstandRate)),partial:avg(groupRows.map(row=>row.partialUnderstandingRate)),doubt:avg(groupRows.map(row=>row.doubtRate)),closure:avg(groupRows.map(row=>row.doubtClosureRate)),health:avg(groupRows.map(row=>row.classHealthPercentage)),raised:avg(groupRows.map(row=>row.doubtsAsked)),resolved:avg(groupRows.map(row=>row.doubtsResolved)),active:avg(groupRows.map(row=>Math.max(0,row.doubtsAsked-row.doubtsResolved)))}}];
    });
  },[showClassAverages,classes,rows,classOptions]);

  const openDetail = (row: typeof rows[number]) => {
    if (!detailRaw || !loadedPeriodDates || loading) return;
    setDetailLoading(true); setDetailError(""); setDetail(null);
    try { setDetail(buildSchoolOverviewTableRowDetail(detailRaw,row.assignmentUuid,loadedPeriodDates,row.totalStudents)); }
    catch (error) { setDetailError(error instanceof Error ? error.message : "Unable to load classroom detail."); }
    finally { setDetailLoading(false); }
  };

  const toggleSort = (key: SortKey) => { if (sortKey === key) setSortDirection(value=>value === "asc" ? "desc" : "asc"); else {setSortKey(key);setSortDirection("desc");} };
  const sortMark = (key: SortKey) => sortKey === key ? (sortDirection === "asc" ? "↑" : "↓") : "↕";
  const toggleClass = (key:string) => setClasses(value=>value.includes(key)?value.filter(item=>item!==key):[...value,key]);

  return <section className="st-overview-table-v14" aria-labelledby="st-overview-table-title">
    <div className="st-overview-table-head"><div><span className="st-overview-eyebrow">THE SCHOOL ADMIN VIEW · LIVE SCHOOL EVIDENCE</span><h3 id="st-overview-table-title">How the school reviews classroom performance</h3><p>The same classroom-level evidence model used in School Admin Portal → School Overview. Values load for the authenticated school; they are not illustrative figures.</p></div><span className="st-overview-live">School data</span></div>
    <div className="st-overview-controls">
      <label>Timeline<select value={period} onChange={e=>setPeriod(e.target.value === "custom" ? "custom" : Number(e.target.value) as Period)}><option value={30}>Last 30 days</option><option value={60}>Last 60 days</option><option value={90}>Last 90 days</option><option value="custom">Custom</option></select></label>{period === "custom" && <><label>From<input type="date" required value={customStart} max={customEnd || todayIso()} onChange={e=>setCustomStart(e.target.value)}/></label><label>To<input type="date" required value={customEnd} min={customStart || undefined} max={todayIso()} onChange={e=>setCustomEnd(e.target.value)}/></label></>}
      <label>Subject<select value={subject} onChange={e=>setSubject(e.target.value)}><option value="ALL">All subjects</option>{subjects.map(item=><option key={item} value={item}>{item}</option>)}</select></label>
      <label>Teacher<select value={teacher} onChange={e=>setTeacher(e.target.value)}><option value="ALL">All teachers</option>{teachers.map(item=><option key={item.uuid} value={item.uuid}>{item.name}</option>)}</select></label>
      <div className="st-overview-class-filter" ref={classMenuRef}>
        <span className="st-overview-class-label">Class / section</span>
        <button type="button" className="st-overview-class-trigger" aria-haspopup="listbox" aria-expanded={classMenuOpen} onClick={()=>setClassMenuOpen(open=>!open)}>
          <span>{classes.length === 0 ? "All Classes" : classes.length === 1 ? (classOptions.find(item=>item.value===classes[0])?.label ?? "1 Class") : `${classes.length} Classes Selected`}</span>
          <span aria-hidden="true">{classMenuOpen ? "▲" : "▼"}</span>
        </button>
        {classMenuOpen && <div className="st-overview-class-menu" role="group" aria-label="Filter by class or section">
          <div className="st-overview-class-menu-actions">
            <button type="button" onClick={()=>setClasses(classOptions.map(item=>item.value))}>Select all</button>
            <button type="button" onClick={()=>setClasses([])}>Clear</button>
          </div>
          {classOptions.map(item=><label className="st-overview-class-option" key={item.value}><input type="checkbox" checked={classes.includes(item.value)} onChange={()=>toggleClass(item.value)}/><span>{item.label}</span></label>)}
        </div>}
      </div>
      <button type="button" className="st-overview-clear" onClick={()=>{setClasses([]);setSubject("ALL");setTeacher("ALL");}}>Clear filters</button>
    </div>
    <div className="st-overview-status" role="status">{loading ? "Loading school evidence…" : error || `${rows.length} classroom / subject rows match the selected filters.`}</div>
    {!error && <div className="st-overview-scroll"><table><thead><tr>
      <th>Classroom</th><th>Subject</th><th>Teacher</th><th>Subtopics</th><th>Topics</th><th>Students</th>
      <th><button onClick={()=>toggleSort("responseRate")}>Response % {sortMark("responseRate")}</button></th>
      <th><button onClick={()=>toggleSort("understandingRate")}>Understanding % {sortMark("understandingRate")}</button></th>
      <th>Didn't Understand %</th><th><button onClick={()=>toggleSort("partialUnderstandingRate")}>Partial % {sortMark("partialUnderstandingRate")}</button></th>
      <th>Doubts Raised</th><th>Doubts Resolved</th><th>Active Doubts</th><th><button onClick={()=>toggleSort("doubtRate")}>Doubt % {sortMark("doubtRate")}</button></th>
      <th><button onClick={()=>toggleSort("doubtClosureRate")}>Doubt Closure % {sortMark("doubtClosureRate")}</button></th><th>Class Health %</th>
    </tr></thead><tbody>{!loading && !showClassAverages && rows.map(row=><tr key={row.assignmentUuid} tabIndex={0} role="button" aria-label={`View ${row.classroom} ${row.subjectName} details`} onClick={()=>openDetail(row)} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();openDetail(row);}}}>
      <td><b>{row.classroom}</b></td><td>{row.subjectName}</td><td>{row.teacherName}</td><td>{row.subtopicsTaught}</td><td>{row.topicsTaught}</td><td>{row.totalStudents}</td>
      <td><span className="st-metric st-response">{row.responseRate}%</span></td><td><span className="st-metric st-understanding">{row.understandingRate}%</span></td><td><span className="st-metric st-didnt-understand">{row.didntUnderstandRate}%</span></td><td><span className="st-metric st-partial">{row.partialUnderstandingRate}%</span></td>
      <td><span className="st-metric st-doubts-raised">{snapshot?.doubtsLoadFailed ? "Unavailable" : row.doubtsAsked}</span></td><td><span className="st-metric st-doubts-resolved">{snapshot?.doubtsLoadFailed ? "Unavailable" : row.doubtsResolved}</span></td><td><span className="st-metric st-active-doubts">{snapshot?.doubtsLoadFailed ? "Unavailable" : Math.max(0,row.doubtsAsked-row.doubtsResolved)}</span></td>
      <td><span className="st-metric st-doubt">{snapshot?.doubtsLoadFailed ? "Unavailable" : `${row.doubtRate}%`}</span></td><td><span className="st-metric st-closure">{snapshot?.doubtsLoadFailed ? "Unavailable" : `${row.doubtClosureRate}%`}</span></td><td><span className="st-metric st-understanding">{row.classHealthPercentage}%</span></td>
    </tr>)}{!loading && showClassAverages && groupedRows.map(group=><React.Fragment key={group.key}>{group.rows.map(row=><tr key={row.assignmentUuid} tabIndex={0} role="button" aria-label={`View ${row.classroom} ${row.subjectName} details`} onClick={()=>openDetail(row)} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();openDetail(row);}}}><td><b>{row.classroom}</b></td><td>{row.subjectName}</td><td>{row.teacherName}</td><td>{row.subtopicsTaught}</td><td>{row.topicsTaught}</td><td>{row.totalStudents}</td><td><span className="st-metric st-response">{row.responseRate}%</span></td><td><span className="st-metric st-understanding">{row.understandingRate}%</span></td><td><span className="st-metric st-didnt-understand">{row.didntUnderstandRate}%</span></td><td><span className="st-metric st-partial">{row.partialUnderstandingRate}%</span></td><td><span className="st-metric st-doubts-raised">{snapshot?.doubtsLoadFailed ? "Unavailable" : row.doubtsAsked}</span></td><td><span className="st-metric st-doubts-resolved">{snapshot?.doubtsLoadFailed ? "Unavailable" : row.doubtsResolved}</span></td><td><span className="st-metric st-active-doubts">{snapshot?.doubtsLoadFailed ? "Unavailable" : Math.max(0,row.doubtsAsked-row.doubtsResolved)}</span></td><td><span className="st-metric st-doubt">{snapshot?.doubtsLoadFailed ? "Unavailable" : `${row.doubtRate}%`}</span></td><td><span className="st-metric st-closure">{snapshot?.doubtsLoadFailed ? "Unavailable" : `${row.doubtClosureRate}%`}</span></td><td><span className="st-metric st-understanding">{row.classHealthPercentage}%</span></td></tr>)}<tr className="st-overview-average-row"><td><b>{group.label} Average</b></td><td>All subjects</td><td>—</td><td>{group.average.subtopics}</td><td>{group.average.topics}</td><td>{group.average.students}</td><td><span className="st-metric st-response">{group.average.response}%</span></td><td><span className="st-metric st-understanding">{group.average.understanding}%</span></td><td><span className="st-metric st-didnt-understand">{group.average.didnt}%</span></td><td><span className="st-metric st-partial">{group.average.partial}%</span></td><td><span className="st-metric st-doubts-raised">{snapshot?.doubtsLoadFailed ? "Unavailable" : group.average.raised}</span></td><td><span className="st-metric st-doubts-resolved">{snapshot?.doubtsLoadFailed ? "Unavailable" : group.average.resolved}</span></td><td><span className="st-metric st-active-doubts">{snapshot?.doubtsLoadFailed ? "Unavailable" : group.average.active}</span></td><td><span className="st-metric st-doubt">{snapshot?.doubtsLoadFailed ? "Unavailable" : `${group.average.doubt}%`}</span></td><td><span className="st-metric st-closure">{snapshot?.doubtsLoadFailed ? "Unavailable" : `${group.average.closure}%`}</span></td><td><span className="st-metric st-understanding">{group.average.health}%</span></td></tr></React.Fragment>)}</tbody></table></div>}
    {!loading && !error && rows.length===0 && <div className="st-overview-empty">No classroom reporting data matches these filters.</div>}
    {snapshot?.doubtsLoadFailed && <p className="st-overview-warning">Pending-doubt data could not be retrieved. Doubt counts, Doubt % and Doubt Closure % are unavailable, not zero.</p>}
    {(detail || detailLoading || detailError) && <SchoolOverviewTableRowDetailPopup detail={detail} loading={detailLoading} error={detailError} onClose={()=>{setDetail(null);setDetailError("");}}/>}
    <p className="st-overview-footnote">Response % is daily participation. Class Health % is the average subject-specific understanding score across feedback-bearing lectures. Doubt Closure % reflects resolved doubts against raised doubts. This view uses the School Overview data loader and canonical calculation; no sample values are substituted.</p>
  </section>;
}
