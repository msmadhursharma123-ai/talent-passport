import "./schoolIntelligence.css";
import {
  calculateUnweightedAveragePercentage,
  calculateUnweightedAveragePercentageFromSum,
} from "../../learningAnalytics/canonical/LearningAnalyticsCanonicalService";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  loadSchoolIntelligenceWithDetailRaw,
  refreshSchoolIntelligenceDomains,
} from "../viewmodels/SchoolIntelligenceViewModel";
import type {
  SchoolClassroomHealthRow,
  SchoolIntelligenceSnapshot,
} from "../types/SchoolIntelligenceModels";
import SchoolPostManagerPage from "./SchoolPostManagerPage";
import SchoolTeacherAccessManager from "./SchoolTeacherAccessManager";
import SchoolStudentAccessManager from "./SchoolStudentAccessManager";
import SchoolMorningBrief from "../components/SchoolMorningBrief";
import SchoolOverviewCardDetailPopup from "../components/SchoolOverviewCardDetailPopup";
import SchoolOverviewTableRowDetailPopup from "../components/SchoolOverviewTableRowDetailPopup";
import { buildSchoolOverviewTableRowDetail } from "../analytics/SchoolOverviewTableRowDetailEngine";
import { getSupabaseClient } from "../../../supabaseClient";
import { getSchoolOverviewCardDetailRawData } from "../repository/SchoolOverviewCardDetailRepository";
import { buildSchoolOverviewCardDetail } from "../analytics/SchoolOverviewCardDetailEngine";
import type { SchoolOverviewCardDetailSnapshot, SchoolOverviewCardKey } from "../types/SchoolOverviewCardDetailModels";
import type { SchoolOverviewTableRowDetailSnapshot } from "../types/SchoolOverviewTableRowDetailModels";
import type { SchoolIntelligenceRawData, SchoolIntelligenceRefreshDomain } from "../repository/SchoolIntelligenceRepository";
import SchoolWeeklyMeetingInsights from "../components/weeklyMeetingInsights/SchoolWeeklyMeetingInsights";
import SchoolAnalyticsLoadingPopup from "../components/SchoolAnalyticsLoadingPopup";
import TrackRecordModal from "../../trackRecord/TrackRecordModal";
import NewEnrollmentApplicationPopup from "../../admissionIntelligence/pages/NewEnrollmentApplicationPopup";
import SchoolInsightsPage from "../../portalInsights/components/SchoolInsightsPage";
import SchoolReferralRequestsModal from "../../schoolReferrals/components/SchoolReferralRequestsModal";

type RangeValue = "30" | "60" | "90" | "custom";
type SortKey =
  | "responseRate"
  | "understandingRate"
  | "partialUnderstandingRate"
  | "doubtRate"
  | "doubtClosureRate";
type SortDirection = "asc" | "desc";

const metricColors = {
  response: "#2563EB",
  understanding: "#16A34A",
  partial: "#D97706",
  doubt: "#DC2626",
  closure: "#7C3AED",
};

function classroomKey(row: SchoolClassroomHealthRow) {
  // Encode the class and section as a tuple. A delimiter-based key can collide
  // when either source value itself contains that delimiter.
  return JSON.stringify([String(row.className ?? ""), String(row.sectionName ?? "")]);
}

function classroomLabel(row: SchoolClassroomHealthRow) {
  return `Class ${row.className} · Section ${row.sectionName}`;
}

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

export default function SchoolOverviewPage({ onLogout, active = true }: { onLogout: () => void; active?: boolean }) {
  const [showPostManager, setShowPostManager] = useState(false);
  const [showTeacherAccessManager, setShowTeacherAccessManager] = useState(false);
  const [showStudentAccessManager, setShowStudentAccessManager] = useState(false);
  const [showTrackRecord, setShowTrackRecord] = useState(false);
  const [showNewEnrollmentApplication, setShowNewEnrollmentApplication] = useState(false);
  const [showSchoolReferralRequests, setShowSchoolReferralRequests] = useState(false);
  const [data, setData] = useState<SchoolIntelligenceSnapshot | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const [range, setRange] = useState<RangeValue>("30");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [subject, setSubject] = useState("ALL");
  const [teacher, setTeacher] = useState("ALL");

  const [sortKey, setSortKey] = useState<SortKey>("doubtClosureRate");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");

  const [selectedPeriod, setSelectedPeriod] = useState<{ startDate: string; endDate: string } | null>(null);
  const [detailCard, setDetailCard] = useState<SchoolOverviewCardKey | null>(null);
  const [detailSnapshot, setDetailSnapshot] = useState<SchoolOverviewCardDetailSnapshot | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  const [tableDetailAssignmentUuid, setTableDetailAssignmentUuid] = useState<string | null>(null);
  const [tableDetailSnapshot, setTableDetailSnapshot] = useState<SchoolOverviewTableRowDetailSnapshot | null>(null);
  const [tableDetailRaw, setTableDetailRaw] = useState<SchoolIntelligenceRawData | null>(null);
  const [tableDetailLoading, setTableDetailLoading] = useState(false);
  const [tableDetailError, setTableDetailError] = useState("");
  const tableDetailRequestRef = useRef(0);
  const tableDetailAssignmentUuidRef = useRef<string | null>(null);
  const refreshRequestRef = useRef(0);
  const consumedLiveRefreshTickRef = useRef(0);
  const wasPageActiveRef = useRef(active);
  const [liveRefreshRequest, setLiveRefreshRequest] = useState<{ tick: number; domains: SchoolIntelligenceRefreshDomain[] }>({ tick: 0, domains: [] });

  const [classMenuOpen, setClassMenuOpen] = useState(false);
  const classMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function closeMenu(event: MouseEvent) {
      if (
        classMenuRef.current &&
        !classMenuRef.current.contains(event.target as Node)
      ) {
        setClassMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", closeMenu);
    return () => document.removeEventListener("mousedown", closeMenu);
  }, []);

  useEffect(() => {
    // Invalidate the row-detail popup immediately on every period-input change,
    // including temporarily incomplete/invalid custom-date states. This prevents
    // an old snapshot from remaining visible while the date controls are being
    // edited or while a new period is not yet valid enough to load.
    tableDetailRequestRef.current += 1;
    // Clear the active period immediately. This prevents a live event from
    // refreshing with the previous period while the next range is loading or
    // while custom dates are incomplete/invalid.
    setSelectedPeriod(null);
    // Invalidate any in-flight live refresh before a new date-range load starts.
    // Otherwise an older refresh can publish a snapshot for the previous period.
    refreshRequestRef.current += 1;
    tableDetailAssignmentUuidRef.current = null;
    setTableDetailAssignmentUuid(null);
    setTableDetailSnapshot(null);
    setTableDetailRaw(null);
    setTableDetailError("");
    setTableDetailLoading(false);

    if (range === "custom" && (!customStart || !customEnd)) return;
    if (range === "custom" && customStart > customEnd) return;

    let cancelled = false;

    async function load() {
      setLoading(true);
      setError("");

      try {
        let snapshot: SchoolIntelligenceSnapshot;

        if (range === "custom") {
          const loaded = await loadSchoolIntelligenceWithDetailRaw(
            undefined,
            customStart,
            customEnd
          );
          snapshot = loaded.snapshot;
          if (!cancelled) setTableDetailRaw(loaded.detailRaw);
        } else {
          const loaded = await loadSchoolIntelligenceWithDetailRaw(
            Number(range) as 30 | 60 | 90
          );
          snapshot = loaded.snapshot;
          if (!cancelled) setTableDetailRaw(loaded.detailRaw);
        }

        if (!cancelled) {
          setData(snapshot);
          const resolvedStart = range === "custom" ? customStart : (() => {
            const end = new Date();
            const start = new Date();
            start.setDate(end.getDate() - (Number(range) - 1));
            return isoDate(start);
          })();
          const resolvedEnd = range === "custom" ? customEnd : isoDate(new Date());
          setSelectedPeriod({ startDate: resolvedStart, endDate: resolvedEnd });
          setDetailCard(null);
          setDetailSnapshot(null);
          setDetailError("");
        }
      } catch (e: any) {
        if (!cancelled) {
          setError(
            e?.message ??
              "Unable to load school intelligence."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
      tableDetailRequestRef.current += 1;
    };
  }, [range, customStart, customEnd]);

  // Keep School Overview eventually fresh while preserving the page's paired
  // snapshot/raw-evidence contract. Realtime is the fast path; bounded polling
  // is the fallback for disabled publications, dropped events and reconnects.
  useEffect(() => {
    if (!active) {
      wasPageActiveRef.current = false;
      return;
    }
    const returningToPage = !wasPageActiveRef.current;
    wasPageActiveRef.current = true;
    const schoolUuid = data?.schoolUuid;
    if (!schoolUuid) return;
    if (returningToPage) setLiveRefreshRequest(current => ({ tick: current.tick + 1, domains: Array.from(new Set([...current.domains, "structure", "logs", "doubts"])) }));
    const supabase = getSupabaseClient() as any;
    let subscriptionActive = true;
    let debounce: number | undefined;
    let pendingDomains = new Set<SchoolIntelligenceRefreshDomain>();
    const requestRefresh = (domain: SchoolIntelligenceRefreshDomain) => {
      pendingDomains.add(domain);
      if (debounce !== undefined) window.clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        if (!subscriptionActive) return;
        const domains = Array.from(pendingDomains);
        pendingDomains.clear();
        setLiveRefreshRequest(current => ({ tick: current.tick + 1, domains: Array.from(new Set([...current.domains, ...domains])) }));
      }, 1200);
    };
    const channel = supabase?.channel?.(`school-overview-live-${schoolUuid}`);
    if (channel?.on) {
      channel
        .on("postgres_changes", { event: "*", schema: "public", table: "student_daily_feedback", filter: `school_uuid=eq.${schoolUuid}` }, () => requestRefresh("feedback"))
        // These tables are assignment-scoped in the repository query. Their
        // payload is intentionally ignored; the normal RLS-scoped loader
        // fetches authoritative rows for the authenticated school.
        .on("postgres_changes", { event: "*", schema: "public", table: "teacher_daily_logs" }, () => requestRefresh("logs"))
        .on("postgres_changes", { event: "*", schema: "public", table: "pending_teacher_doubts" }, () => requestRefresh("doubts"))
        .on("postgres_changes", { event: "*", schema: "public", table: "teachers_master", filter: `school_uuid=eq.${schoolUuid}` }, () => requestRefresh("structure"))
        .on("postgres_changes", { event: "*", schema: "public", table: "teacher_classroom_assignments", filter: `school_uuid=eq.${schoolUuid}` }, () => requestRefresh("structure"))
        .on("postgres_changes", { event: "*", schema: "public", table: "students_master", filter: `school_uuid=eq.${schoolUuid}` }, () => requestRefresh("structure"))
        .subscribe();
    }
    const poll = window.setInterval(() => {
      // Poll mutable evidence and lightweight school structure metadata. This
      // catches missed Realtime events for assignment transfers/enrolments.
      requestRefresh("structure");
      requestRefresh("logs");
      requestRefresh("doubts");
    }, 30000);
    return () => {
      subscriptionActive = false;
      if (debounce !== undefined) window.clearTimeout(debounce);
      window.clearInterval(poll);
      if (channel && supabase?.removeChannel) void supabase.removeChannel(channel);
    };
  }, [active, data?.schoolUuid]);

  // Realtime and fallback polling refresh only the invalidated evidence
  // domains. The ViewModel commits a rebuilt snapshot with the exact raw
  // evidence used to calculate it; request generations suppress stale results.
  useEffect(() => {
    if (!active || loading || liveRefreshRequest.tick === 0 || liveRefreshRequest.tick <= consumedLiveRefreshTickRef.current || !selectedPeriod || !tableDetailRaw) return;
    const consumedTick = liveRefreshRequest.tick;
    consumedLiveRefreshTickRef.current = consumedTick;
    const requestedDomains = liveRefreshRequest.domains;
    let cancelled = false;
    const requestId = ++refreshRequestRef.current;
    const baseRaw = tableDetailRaw;
    const domains: SchoolIntelligenceRefreshDomain[] = requestedDomains.length ? requestedDomains : ["structure", "logs", "doubts"];
    const reload = async () => {
      try {
        const loaded = await refreshSchoolIntelligenceDomains(
          baseRaw,
          domains,
          selectedPeriod.startDate,
          selectedPeriod.endDate,
        );
        if (cancelled || requestId !== refreshRequestRef.current) return;
        setData(loaded.snapshot);
        setTableDetailRaw(loaded.detailRaw);
        // Consume only after the paired snapshot/evidence generation commits.
        // If a newer event arrived in flight, its tick and unioned domains stay queued.
        setLiveRefreshRequest(current => current.tick === consumedTick ? { ...current, domains: [] } : current);
        const currentAssignmentUuid = tableDetailAssignmentUuidRef.current;
        if (currentAssignmentUuid) {
          const rowTotal = loaded.snapshot.classrooms.find(
            row => row.assignmentUuid === currentAssignmentUuid,
          )?.totalStudents ?? 0;
          const next = buildSchoolOverviewTableRowDetail(
            loaded.detailRaw, currentAssignmentUuid, selectedPeriod, rowTotal,
          );
          if (!cancelled && requestId === refreshRequestRef.current &&
              tableDetailAssignmentUuidRef.current === currentAssignmentUuid) setTableDetailSnapshot(next);
        }
      } catch (refreshError) {
        console.warn("School Overview targeted live refresh failed; retaining last known-good paired snapshot.", refreshError);
      }
    };
    void reload();
    return () => { cancelled = true; };
  }, [active, liveRefreshRequest, selectedPeriod, loading, tableDetailRaw]);

  const classOptions = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, string>();

    data.classrooms.forEach(row => {
      map.set(classroomKey(row), classroomLabel(row));
    });

    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { numeric: true })
      );
  }, [data]);

  const subjectOptions = useMemo(
    () =>
      Array.from(
        new Set(
          (data?.classrooms ?? [])
            .map(row => row.subjectName)
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b)),
    [data]
  );

  const teacherOptions = useMemo(
    () =>
      Array.from(
        new Map(
          (data?.classrooms ?? []).map(row => [
            row.teacherUuid,
            row.teacherName,
          ])
        ).entries()
      )
        .map(([uuid, name]) => ({ uuid, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data]
  );

  const visibleRows = useMemo(() => {
    const rows = (data?.classrooms ?? [])
      .filter(row => {
        const classMatch =
          selectedClasses.length === 0 ||
          selectedClasses.includes(classroomKey(row));
        const subjectMatch =
          subject === "ALL" || row.subjectName === subject;
        const teacherMatch =
          teacher === "ALL" || row.teacherUuid === teacher;

        return classMatch && subjectMatch && teacherMatch;
      })
      .map(row => ({
        ...row,
        classHealthPercentage: calculateUnweightedAveragePercentageFromSum(
          row.healthPercentageSum,
          row.healthLectureCount,
        ),
      }));

    return [...rows].sort((a, b) => {
      const difference = a[sortKey] - b[sortKey];
      return sortDirection === "asc" ? difference : -difference;
    });
  }, [
    data,
    selectedClasses,
    subject,
    teacher,
    sortKey,
    sortDirection,
  ]);

  const showClassAverages =
    selectedClasses.length > 0 &&
    subject === "ALL" &&
    teacher === "ALL";

  const groupedVisibleRows = useMemo(() => {
    if (!showClassAverages) return [];

    return selectedClasses.flatMap(classKey => {
      const rows = visibleRows.filter(row => classroomKey(row) === classKey);
      if (rows.length === 0) return [];

      const average = (values: number[]) =>
        calculateUnweightedAveragePercentage(values);

      return [{
        key: classKey,
        label: classOptions.find(option => option.value === classKey)?.label ?? rows[0].classroom,
        rows,
        // This row is explicitly an average of the visible subject rows.
        // Keep each subject equally weighted; do not re-weight by lectures or
        // student observations here because the subject-level rows are already
        // the authoritative metrics displayed immediately above.
        averageTopics: average(rows.map(row => row.topicsTaught)),
        averageSubtopics: average(rows.map(row => row.subtopicsTaught)),
        totalStudents: rows[0].totalStudents,
        averageClassHealthPercentage: average(
          rows.map(row => row.classHealthPercentage),
        ),
        averageResponseRate: average(
          rows.map(row => row.responseRate),
        ),
        averageUnderstandingRate: average(
          rows.map(row => row.understandingRate),
        ),
        averagePartialUnderstandingRate: average(
          rows.map(row => row.partialUnderstandingRate),
        ),
        averageDidntUnderstandRate: average(
          rows.map(row => row.didntUnderstandRate),
        ),
        averageDoubtRate: average(
          rows.map(row => row.doubtRate),
        ),
        averageDoubtClosureRate: average(
          rows.map(row => row.doubtClosureRate),
        ),
      }];
    });
  }, [showClassAverages, selectedClasses, visibleRows, classOptions]);

  function toggleClass(value: string) {
    setSelectedClasses(current =>
      current.includes(value)
        ? current.filter(item => item !== value)
        : [...current, value]
    );
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDirection(current => (current === "desc" ? "asc" : "desc"));
      return;
    }

    setSortKey(key);
    setSortDirection("desc");
  }

  function sortArrow(key: SortKey) {
    if (sortKey !== key) return "↕";
    return sortDirection === "desc" ? "↓" : "↑";
  }

  function invalidateTableRowDetail() {
    tableDetailRequestRef.current += 1;
    tableDetailAssignmentUuidRef.current = null;
    setTableDetailAssignmentUuid(null);
    setTableDetailSnapshot(null);
    setTableDetailRaw(null);
    setTableDetailError("");
    setTableDetailLoading(false);
  }

  async function openTableRowDetail(assignmentUuid: string, tableRowTotalStudents: number) {
    if (!selectedPeriod) return;
    const requestId = ++tableDetailRequestRef.current;
    tableDetailAssignmentUuidRef.current = assignmentUuid;
    setTableDetailAssignmentUuid(assignmentUuid);
    setTableDetailSnapshot(null);
    setTableDetailError("");
    setTableDetailLoading(true);
    try {
      // V15 deliberately does not perform a second database read here. The
      // School Overview table and this popup receive the exact same raw
      // evidence object from the page load that produced the displayed table
      // snapshot. A different page's refresh cannot silently replace it.
      const raw = tableDetailRaw;
      if (!raw) {
        throw new Error(
          "The classroom evidence snapshot is no longer available. Please refresh School Overview and try again."
        );
      }
      const snapshot = buildSchoolOverviewTableRowDetail(
        raw,
        assignmentUuid,
        selectedPeriod,
        tableRowTotalStudents,
      );
      if (requestId !== tableDetailRequestRef.current) return;
      setTableDetailSnapshot(snapshot);
      setTableDetailError("");
      setTableDetailLoading(false);
    } catch (error: any) {
      if (requestId !== tableDetailRequestRef.current) return;
      setTableDetailError(
        error?.message ?? "Unable to prepare this classroom detail.",
      );
      setTableDetailLoading(false);
    }
  }

  async function openCardDetail(card: SchoolOverviewCardKey) {
    if (!selectedPeriod) return;
    setDetailCard(card);
    setDetailSnapshot(null);
    setDetailError("");
    setDetailLoading(true);
    try {
      const raw = await getSchoolOverviewCardDetailRawData(
        selectedPeriod.startDate,
        selectedPeriod.endDate,
      );
      setDetailSnapshot(
        buildSchoolOverviewCardDetail(
          raw,
          selectedPeriod.startDate,
          selectedPeriod.endDate,
        ),
      );
    } catch (error: any) {
      setDetailError(error?.message ?? "Unable to prepare this card detail.");
    } finally {
      setDetailLoading(false);
    }
  }

  if (error) {
    return (
      <div className="school-page">
        <div className="school-section school-empty">{error}</div>
      </div>
    );
  }

  if (!data && loading) {
    return (
      <div className="school-page">
        <SchoolAnalyticsLoadingPopup active={loading} page="overview" />
        <div className="school-section school-empty">
          Loading school intelligence…
        </div>
      </div>
    );
  }

  if (!data) return null;

  const cards: Array<{ key: SchoolOverviewCardKey; label: string; value: string | number; note: string; tone: string }> = [
    { key: "understanding", label: "Understanding", value: `${data.stats.understandingRate}%`, note: "Completely understood", tone: "orange" },
    { key: "activeDoubts", label: "Active Doubts", value: data.doubtsLoadFailed ? "Unavailable" : data.stats.activeDoubts, note: data.doubtsLoadFailed ? "Pending-doubt data failed to load" : "Current learning gaps", tone: "blue" },
    { key: "doubtClosure", label: "Doubt Closure Rate", value: data.doubtsLoadFailed ? "Unavailable" : `${data.stats.doubtResolutionRate}%`, note: data.doubtsLoadFailed ? "Pending-doubt data failed to load" : `Resolved ${data.stats.resolvedDoubts} of ${data.stats.doubtsAsked} doubts`, tone: "green" },
    { key: "responses", label: "Responses", value: data.stats.responses, note: "Student feedback records", tone: "purple" },
    { key: "topicsTaught", label: "Topics Taught", value: data.stats.topicsTaught, note: "Published lecture logs", tone: "orange" },
    { key: "activeTeachers", label: "Active Teachers", value: data.stats.activeTeachers, note: "Teaching workforce", tone: "blue" },
    { key: "classesReporting", label: "Classes Reporting", value: data.stats.classesReporting, note: "Class / section coverage", tone: "green" },
    { key: "students", label: "Students", value: data.stats.totalStudents, note: "Students in this school", tone: "purple" },
  ];

  const selectedClassText =
    selectedClasses.length === 0
      ? "All Classes"
      : selectedClasses.length === 1
      ? classOptions.find(option => option.value === selectedClasses[0])?.label ??
        "1 Class"
      : `${selectedClasses.length} Classes Selected`;

  return (
    <main className="school-page">
      {data.doubtsLoadFailed && <div role="status" aria-live="polite" style={{margin:"0 0 12px",padding:"12px 14px",border:"1px solid #f0c36d",borderRadius:10,background:"#fff8e8",color:"#744b00",fontSize:14,lineHeight:1.45}}><strong>Partial data warning:</strong> School and classroom intelligence loaded, but pending-doubt data could not be retrieved. Active Doubts, Doubt Closure Rate, and doubt-derived classroom metrics are unavailable—not zero. Refresh and retry.</div>}
      <style>{`
/* =========================================================
   CONTENT ABOVE DECORATIVE CARD BACKGROUNDS
   Keep headings/body text above decorative circles/gradients.
   ========================================================= */
.school-hero,
.school-section,
.school-card {
  isolation: isolate;
}
.school-hero > *,
.school-section-head > *,
.school-card > * {
  position: relative;
  z-index: 2;
}
.school-hero::before,
.school-hero::after,
.school-section::before,
.school-section::after,
.school-card::before,
.school-card::after {
  pointer-events: none;
  z-index: 0 !important;
}

        .so-filter-shell {
          margin: 18px 0 16px;
          padding: 16px;
          border: 1px solid #E2E8F0;
          border-radius: 18px;
          background: linear-gradient(135deg, #FFFFFF 0%, #F8FAFC 100%);
          box-shadow: 0 8px 24px rgba(15, 23, 42, 0.04);
        }
        .so-filter-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
        }
        .so-filter-field { min-width: 0; position: relative; }
        .so-filter-label {
          display: block;
          margin: 0 0 6px;
          color: #64748B;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: .08em;
          text-transform: uppercase;
        }
        .so-select, .so-multi-button, .so-date {
          width: 100%;
          min-height: 42px;
          box-sizing: border-box;
          border: 1px solid #D8E0EA;
          border-radius: 12px;
          background: #FFFFFF;
          color: #0F172A;
          padding: 0 12px;
          font-size: 12px;
          font-weight: 700;
          outline: none;
        }
        .so-multi-button {
          display: flex;
          align-items: center;
          justify-content: space-between;
          cursor: pointer;
          text-align: left;
        }
        .so-multi-menu {
          position: absolute;
          z-index: 30;
          top: calc(100% + 7px);
          left: 0;
          width: min(330px, 90vw);
          max-height: 300px;
          overflow: auto;
          border: 1px solid #E2E8F0;
          border-radius: 14px;
          background: #FFFFFF;
          padding: 8px;
          box-shadow: 0 18px 45px rgba(15, 23, 42, .16);
        }
        .so-multi-top {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          padding: 5px 6px 8px;
          border-bottom: 1px solid #EEF2F7;
          margin-bottom: 4px;
        }
        .so-link-button {
          border: 0;
          background: transparent;
          color: #2563EB;
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
        }
        .so-check-row {
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 8px 7px;
          border-radius: 9px;
          color: #334155;
          font-size: 12px;
          font-weight: 650;
          cursor: pointer;
        }
        .so-check-row:hover { background: #F8FAFC; }
        .so-check-row input { accent-color: #2563EB; }
        .so-custom-dates {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          margin-top: 9px;
        }
        .so-filter-summary {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-top: 12px;
          color: #64748B;
          font-size: 11px;
          font-weight: 650;
        }
        .so-clear {
          border: 1px solid #E2E8F0;
          border-radius: 10px;
          background: #FFFFFF;
          color: #334155;
          padding: 7px 10px;
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
        }
        .so-sort-button {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          border: 0;
          background: transparent;
          color: inherit;
          padding: 0;
          font: inherit;
          font-weight: 800;
          cursor: pointer;
          white-space: nowrap;
        }
        .so-sort-arrow {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 18px;
          height: 18px;
          border-radius: 6px;
          background: rgba(255,255,255,.12);
          font-size: 12px;
        }
        .so-metric {
          font-weight: 850;
          font-variant-numeric: tabular-nums;
        }
        .so-response { color: ${metricColors.response}; }
        .so-understanding { color: ${metricColors.understanding}; }
        .so-partial { color: ${metricColors.partial}; }
        .so-doubt { color: ${metricColors.doubt}; }
         .so-closure { color: ${metricColors.closure}; }
        .so-class-average-row td {
          background: #F8FAFC;
          border-top: 2px solid #CBD5E1;
          border-bottom: 2px solid #E2E8F0;
          font-weight: 850;
        }
        .so-class-average-label {
          color: #0F172A;
          font-weight: 900;
        }
        .so-class-average-note {
          display: block;
          margin-top: 2px;
          color: #64748B;
          font-size: 10px;
          font-weight: 700;
        }
        .so-class-spacer-row td {
          height: 14px;
          padding: 0 !important;
          border: 0 !important;
          background: transparent !important;
        }
        .so-table-status {
          margin-top: 12px;
          color: #64748B;
          font-size: 11px;
          font-weight: 700;
        }

        /* =========================================================
           RESPONSIVE SAFETY LAYER
           Keep the page itself inside the viewport. The data table
           is the only intentional horizontal-scroll surface.
           ========================================================= */
        .school-page,
        .school-page * {
          box-sizing: border-box;
        }
        .school-page {
          width: 100% !important;
          max-width: 100vw !important;
          min-width: 0 !important;
          overflow-x: hidden !important;
        }
        .school-stack,
        .school-hero,
        .school-section,
        .school-section-head,
        .school-section-head > div,
        .school-metric-grid,
        .school-card,
        .so-filter-shell {
          width: 100% !important;
          max-width: 100% !important;
          min-width: 0 !important;
        }
        .school-hero,
        .school-section {
          overflow: hidden !important;
        }
        .school-title,
        .school-copy,
        .school-section-title,
        .school-section-copy,
        .school-card-label,
        .school-card-value,
        .school-card-note {
          max-width: 100% !important;
          min-width: 0 !important;
          overflow-wrap: anywhere !important;
          word-break: normal !important;
        }
        .school-section-head {
          min-width: 0 !important;
        }
        .school-section-head > div {
          min-width: 0 !important;
        }
        .school-section-head .school-pill {
          flex-shrink: 1 !important;
          max-width: 100% !important;
          white-space: normal !important;
        }
        .school-table-scroll-hint {
          display: none;
          margin: 0 0 7px;
          color: #64748B;
          font-size: 9px;
          line-height: 1.35;
          font-weight: 750;
          letter-spacing: .01em;
        }
        .school-table-wrap {
          width: 100% !important;
          max-width: 100% !important;
          min-width: 0 !important;
          overflow-x: auto !important;
          overflow-y: hidden !important;
          -webkit-overflow-scrolling: touch !important;
          overscroll-behavior-x: contain;
          touch-action: pan-x pan-y;
          scrollbar-width: thin;
        }
        .school-table-wrap .school-table {
          margin: 0 !important;
        }

        @media (max-width: 1024px) {
          .school-page {
            padding-left: 0 !important;
            padding-right: 0 !important;
          }
          .school-stack {
            overflow-x: hidden !important;
          }
          .school-hero,
          .school-section {
            margin-left: 0 !important;
            margin-right: 0 !important;
          }
          .school-section-head {
            flex-wrap: wrap !important;
            gap: 10px !important;
          }
          .school-section-head > div {
            flex: 1 1 100% !important;
          }
          .school-section-head .school-pill {
            flex: 0 1 auto !important;
          }
          .school-table-scroll-hint {
            display: block !important;
          }
        }

        @media (max-width: 620px) {
          .school-page {
            padding: 0 !important;
          }
          .school-stack {
            gap: 0 !important;
          }
          .school-hero,
          .school-section {
            width: 100% !important;
            max-width: 100% !important;
            margin-left: 0 !important;
            margin-right: 0 !important;
            overflow: hidden !important;
          }
          .school-title,
          .school-section-title {
            white-space: normal !important;
            line-height: 1.12 !important;
          }
          .school-copy,
          .school-section-copy {
            white-space: normal !important;
            line-height: 1.45 !important;
          }
          .school-card {
            min-width: 0 !important;
            width: 100% !important;
          }
          .so-filter-shell {
            overflow: visible !important;
          }
          .school-table-wrap {
            border-radius: 12px;
            max-width: 100% !important;
          }
          .school-table-wrap .school-table {
            width: max-content !important;
            min-width: 1120px !important;
            max-width: none !important;
          }
        }
        @media (max-width: 1050px) {
          .so-filter-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
        @media (max-width: 620px) {
          .so-filter-grid { grid-template-columns: 1fr; }
          .so-custom-dates { grid-template-columns: 1fr; }
          .so-filter-summary { align-items: flex-start; flex-direction: column; }
        }
      `}</style>

      <div className="school-stack">
        <section className="school-hero">
          <p className="school-eyebrow">
            Accredited School Learning Intelligence
          </p>
          <h1 className="school-title">{data.schoolName}</h1>
          <p className="school-copy">
            Your institution-wide academic command centre across teachers,
            classrooms and student learning signals.
          </p>

          <div
            style={{
              marginTop: 16,
              display: "flex",
              justifyContent: "flex-start",
            }}
          >
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => setShowPostManager(true)}
                style={{
                  border: "1px solid #FDBA74",
                  borderRadius: 12,
                  background: "linear-gradient(135deg,#FFF7ED,#FFFFFF)",
                  color: "#EA580C",
                  padding: "10px 14px",
                  fontSize: 11,
                  fontWeight: 900,
                  cursor: "pointer",
                  boxShadow: "0 6px 16px rgba(249,115,22,.08)",
                }}
              >
                + Add Post
              </button>
              <button
                type="button"
                onClick={() => setShowTeacherAccessManager(true)}
                style={{
                  border: "1px solid #BFDBFE",
                  borderRadius: 12,
                  background: "linear-gradient(135deg,#EFF6FF,#FFFFFF)",
                  color: "#1D4ED8",
                  padding: "10px 14px",
                  fontSize: 11,
                  fontWeight: 900,
                  cursor: "pointer",
                  boxShadow: "0 6px 16px rgba(37,99,235,.08)",
                }}
              >
                + Manage Teachers
              </button>
              <button
                type="button"
                onClick={() => setShowTrackRecord(true)}
                style={{
                  border: "1px solid #BFDBFE",
                  borderRadius: 12,
                  background: "linear-gradient(135deg,#EFF6FF,#FFFFFF)",
                  color: "#1D4ED8",
                  padding: "10px 14px",
                  fontSize: 11,
                  fontWeight: 900,
                  cursor: "pointer",
                  boxShadow: "0 6px 16px rgba(37,99,235,.08)",
                }}
              >
                Track Record
              </button>
              <button
                type="button"
                onClick={() => setShowStudentAccessManager(true)}
                style={{
                  border: "1px solid #C7D2FE",
                  borderRadius: 12,
                  background: "linear-gradient(135deg,#EEF2FF,#FFFFFF)",
                  color: "#4338CA",
                  padding: "10px 14px",
                  fontSize: 11,
                  fontWeight: 900,
                  cursor: "pointer",
                  boxShadow: "0 6px 16px rgba(67,56,202,.08)",
                }}
              >
                + Create Students
              </button>
              <button
                type="button"
                onClick={() => setShowSchoolReferralRequests(true)}
                style={{
                  border: "1px solid #C7D2FE",
                  borderRadius: 12,
                  background: "linear-gradient(135deg,#EEF2FF,#FFFFFF)",
                  color: "#143B73",
                  padding: "10px 14px",
                  fontSize: 11,
                  fontWeight: 900,
                  cursor: "pointer",
                  boxShadow: "0 6px 16px rgba(20,59,115,.08)",
                }}
              >
                References Request
              </button>
              <button
                type="button"
                onClick={() => setShowNewEnrollmentApplication(true)}
                style={{
                  border: "1px solid #C7D2FE",
                  borderRadius: 12,
                  background: "linear-gradient(135deg,#EEF2FF,#FFFFFF)",
                  color: "#4338CA",
                  padding: "10px 14px",
                  fontSize: 11,
                  fontWeight: 900,
                  cursor: "pointer",
                  boxShadow: "0 6px 16px rgba(67,56,202,.08)",
                }}
              >
                + New Enrollment Application
              </button>
            </div>
          </div>
        </section>

        <section className="school-section">
          <div className="school-section-head">
            <div>
              <p className="school-eyebrow">School Intelligence</p>
              <h2 className="school-section-title">
                Learning Intelligence Summary
              </h2>
              <p className="school-section-copy">
                Live aggregation from teacher daily logs and student feedback.
              </p>
            </div>
            <span className="school-pill">School Learning Ledger</span>
          </div>

          <div className="school-metric-grid">
            {cards.map(card => (
              <article
                key={card.key}
                className={`school-card ${card.tone}`}
                role="button"
                tabIndex={0}
                aria-label={`View ${card.label} detail`}
                onClick={() => void openCardDetail(card.key)}
                onKeyDown={event => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    void openCardDetail(card.key);
                  }
                }}
                style={{ cursor: "pointer" }}
              >
                <div className="school-card-label">{card.label}</div>
                <div className="school-card-value">{card.value}</div>
                <div className="school-card-note">{card.note}</div>
              </article>
            ))}
          </div>
        </section>

        <section className="school-section">
          <div className="school-section-head">
            <div>
              <p className="school-eyebrow">Classroom Evidence</p>
              <h2 className="school-section-title">
                Class & Section Diagnostic Health
              </h2>
              <p className="school-section-copy">
                Compare classroom response, understanding, partial
                understanding and unresolved doubt signals.
              </p>
            </div>
            <span className="school-pill">
              {visibleRows.length} of {data.classrooms.length} Classrooms
            </span>
          </div>

          <div className="so-filter-shell">
            <div className="so-filter-grid">
              <div className="so-filter-field" ref={classMenuRef}>
                <label className="so-filter-label">Class / Section</label>
                <button
                  type="button"
                  className="so-multi-button"
                  onClick={() => setClassMenuOpen(open => !open)}
                >
                  <span>{selectedClassText}</span>
                  <span>{classMenuOpen ? "▲" : "▼"}</span>
                </button>

                {classMenuOpen && (
                  <div className="so-multi-menu">
                    <div className="so-multi-top">
                      <button
                        type="button"
                        className="so-link-button"
                        onClick={() =>
                          setSelectedClasses(
                            classOptions.map(option => option.value)
                          )
                        }
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        className="so-link-button"
                        onClick={() => setSelectedClasses([])}
                      >
                        Clear
                      </button>
                    </div>

                    {classOptions.map(option => (
                      <label className="so-check-row" key={option.value}>
                        <input
                          type="checkbox"
                          checked={selectedClasses.includes(option.value)}
                          onChange={() => toggleClass(option.value)}
                        />
                        <span>{option.label}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="so-filter-field">
                <label className="so-filter-label">Subject</label>
                <select
                  className="so-select"
                  value={subject}
                  onChange={event => setSubject(event.target.value)}
                >
                  <option value="ALL">All Subjects</option>
                  {subjectOptions.map(item => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>

              <div className="so-filter-field">
                <label className="so-filter-label">Teacher</label>
                <select
                  className="so-select"
                  value={teacher}
                  onChange={event => setTeacher(event.target.value)}
                >
                  <option value="ALL">All Teachers</option>
                  {teacherOptions.map(item => (
                    <option key={item.uuid} value={item.uuid}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="so-filter-field">
                <label className="so-filter-label">Timeline</label>
                <select
                  className="so-select"
                  value={range}
                  onChange={event => {
                    invalidateTableRowDetail();
                    setRange(event.target.value as RangeValue);
                  }}
                >
                  <option value="30">Last 30 Days</option>
                  <option value="60">Last 60 Days</option>
                  <option value="90">Last 90 Days</option>
                  <option value="custom">Custom</option>
                </select>

                {range === "custom" && (
                  <div className="so-custom-dates">
                    <input
                      className="so-date"
                      type="date"
                      aria-label="Custom start date"
                      value={customStart}
                      onChange={event => {
                        invalidateTableRowDetail();
                        setCustomStart(event.target.value);
                      }}
                    />
                    <input
                      className="so-date"
                      type="date"
                      aria-label="Custom end date"
                      value={customEnd}
                      onChange={event => {
                        invalidateTableRowDetail();
                        setCustomEnd(event.target.value);
                      }}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="so-filter-summary">
              <span>
                {loading
                  ? "Refreshing classroom evidence…"
                  : `${visibleRows.length} classroom rows match the current filters.`}
              </span>

              <button
                type="button"
                className="so-clear"
                onClick={() => {
                  setSelectedClasses([]);
                  setSubject("ALL");
                  setTeacher("ALL");
                }}
              >
                Clear classroom filters
              </button>
            </div>
          </div>

          <div className="school-table-scroll-hint" aria-hidden="true">
            Swipe left or right to see the data.
          </div>

          <div className="school-table-wrap">
            <table className="school-table">
              <thead>
                <tr>
                  <th>Classroom</th>
                  <th>Subject</th>
                  <th>Teacher</th>
                  <th>Subtopics</th>
                  <th>Topics</th>
                  <th>Students</th>
                  <th>
                    <button
                      className="so-sort-button"
                      onClick={() => toggleSort("responseRate")}
                    >
                      Response %
                      <span className="so-sort-arrow">
                        {sortArrow("responseRate")}
                      </span>
                    </button>
                  </th>
                  <th>
                    <button
                      className="so-sort-button"
                      onClick={() => toggleSort("understandingRate")}
                    >
                      Understanding %
                      <span className="so-sort-arrow">
                        {sortArrow("understandingRate")}
                      </span>
                    </button>
                  </th>
                  <th>Didn't Understand %</th>
                  <th>
                    <button
                      className="so-sort-button"
                      onClick={() => toggleSort("partialUnderstandingRate")}
                    >
                      Partial %
                      <span className="so-sort-arrow">
                        {sortArrow("partialUnderstandingRate")}
                      </span>
                    </button>
                  </th>
                  <th>Doubts Raised</th>
                  <th>Doubts Resolved</th>
                  <th>Active Doubts</th>
                  <th>
                    <button
                      className="so-sort-button"
                      onClick={() => toggleSort("doubtRate")}
                    >
                      Doubt %
                      <span className="so-sort-arrow">
                        {sortArrow("doubtRate")}
                      </span>
                    </button>
                  </th>
                  <th>
                     <button
                       className="so-sort-button"
                       onClick={() => toggleSort("doubtClosureRate")}
                     >
                       Doubt Closure %
                       <span className="so-sort-arrow">
                         {sortArrow("doubtClosureRate")}
                       </span>
                     </button>
                   </th>
                   <th>
                     <span className="so-sort-button">
                       Class Health %
                     </span>
                   </th>
                </tr>
              </thead>

              <tbody>
                {showClassAverages
                  ? groupedVisibleRows.map((group, groupIndex) => (
                      <Fragment key={group.key}>
                        {group.rows.map(row => (
                          <tr
                            key={row.assignmentUuid}
                            className="so-table-detail-row"
                            role="button"
                            tabIndex={0}
                            aria-label={`View ${row.classroom} ${row.subjectName} detail`}
                            onClick={() => void openTableRowDetail(row.assignmentUuid, row.totalStudents)}
                            onKeyDown={event => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                void openTableRowDetail(row.assignmentUuid, row.totalStudents);
                              }
                            }}
                          >
                            <td><b>{row.classroom}</b></td>
                            <td>{row.subjectName}</td>
                            <td>{row.teacherName}</td>
                            <td>{row.subtopicsTaught}</td>
                            <td>{row.topicsTaught}</td>
                            <td>{row.totalStudents}</td>
                            <td><span className="so-metric so-response">{row.responseRate}%</span></td>
                                                        <td><span className="so-metric so-understanding">{row.understandingRate}%</span></td>
                            <td><span className="so-metric so-didnt-understand">{row.didntUnderstandRate}%</span></td>
                            <td><span className="so-metric so-partial">{row.partialUnderstandingRate}%</span></td>
                            <td><span className="so-metric so-doubts-raised">{data.doubtsLoadFailed ? "Unavailable" : row.doubtsAsked}</span></td>
                            <td><span className="so-metric so-doubts-resolved">{data.doubtsLoadFailed ? "Unavailable" : row.doubtsResolved}</span></td>
                            <td><span className="so-metric so-active-doubts">{data.doubtsLoadFailed ? "Unavailable" : Math.max(0, row.doubtsAsked - row.doubtsResolved)}</span></td>
                            <td><span className="so-metric so-doubt">{data.doubtsLoadFailed ? "Unavailable" : `${row.doubtRate}%`}</span></td>
                            <td><span className="so-metric so-closure">{data.doubtsLoadFailed ? "Unavailable" : `${row.doubtClosureRate}%`}</span></td>
                            <td><span className="so-metric so-understanding">{row.classHealthPercentage}%</span></td>
                          </tr>
                        ))}

                        <tr className="so-class-average-row">
                          <td>
                            <span className="so-class-average-label">{group.label} Average</span>
                            <span className="so-class-average-note">
                              Overall average across {group.rows.length} subject{group.rows.length === 1 ? "" : "s"}
                            </span>
                          </td>
                          <td>All Subjects</td>
                          <td>—</td>
                          <td>{group.averageSubtopics}</td>
                          <td>{group.averageTopics}</td>
                          <td>{group.totalStudents}</td>
                          <td><span className="so-metric so-response">{group.averageResponseRate}%</span></td>
                          <td><span className="so-metric so-understanding">{group.averageUnderstandingRate}%</span></td>
                          <td><span className="so-metric so-didnt-understand">{group.averageDidntUnderstandRate}%</span></td>
                          <td><span className="so-metric so-partial">{group.averagePartialUnderstandingRate}%</span></td>
                          <td><span className="so-metric so-doubts-raised">{data.doubtsLoadFailed ? "Unavailable" : Math.round(group.rows.reduce((sum, row) => sum + row.doubtsAsked, 0) / group.rows.length)}</span></td>
                          <td><span className="so-metric so-doubts-resolved">{data.doubtsLoadFailed ? "Unavailable" : Math.round(group.rows.reduce((sum, row) => sum + row.doubtsResolved, 0) / group.rows.length)}</span></td>
                          <td><span className="so-metric so-active-doubts">{data.doubtsLoadFailed ? "Unavailable" : Math.round(group.rows.reduce((sum, row) => sum + Math.max(0, row.doubtsAsked - row.doubtsResolved), 0) / group.rows.length)}</span></td>
                          <td><span className="so-doubt">{data.doubtsLoadFailed ? "Unavailable" : `${group.averageDoubtRate}%`}</span></td>
                           <td><span className="so-metric so-closure">{data.doubtsLoadFailed ? "Unavailable" : `${group.averageDoubtClosureRate}%`}</span></td>
                           <td><span className="so-metric so-understanding">{group.averageClassHealthPercentage}%</span></td>
                        </tr>

                        {groupIndex < groupedVisibleRows.length - 1 && (
                          <tr className="so-class-spacer-row" aria-hidden="true">
                            <td colSpan={16} />
                          </tr>
                        )}
                      </Fragment>
                    ))
                  : visibleRows.map(row => (
                      <tr
                        key={row.assignmentUuid}
                        className="so-table-detail-row"
                        role="button"
                        tabIndex={0}
                        aria-label={`View ${row.classroom} ${row.subjectName} detail`}
                        onClick={() => void openTableRowDetail(row.assignmentUuid, row.totalStudents)}
                        onKeyDown={event => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            void openTableRowDetail(row.assignmentUuid, row.totalStudents);
                          }
                        }}
                      >
                        <td><b>{row.classroom}</b></td>
                        <td>{row.subjectName}</td>
                        <td>{row.teacherName}</td>
                        <td>{row.subtopicsTaught}</td>
                        <td>{row.topicsTaught}</td>
                        <td>{row.totalStudents}</td>
                            <td><span className="so-metric so-response">{row.responseRate}%</span></td>
                                                    <td><span className="so-metric so-understanding">{row.understandingRate}%</span></td>
                        <td><span className="so-metric so-didnt-understand">{row.didntUnderstandRate}%</span></td>
                        <td><span className="so-metric so-partial">{row.partialUnderstandingRate}%</span></td>
                        <td><span className="so-metric so-doubts-raised">{data.doubtsLoadFailed ? "Unavailable" : row.doubtsAsked}</span></td>
                        <td><span className="so-metric so-doubts-resolved">{data.doubtsLoadFailed ? "Unavailable" : row.doubtsResolved}</span></td>
                        <td><span className="so-metric so-active-doubts">{data.doubtsLoadFailed ? "Unavailable" : Math.max(0, row.doubtsAsked - row.doubtsResolved)}</span></td>
                        <td><span className="so-metric so-doubt">{data.doubtsLoadFailed ? "Unavailable" : `${row.doubtRate}%`}</span></td>
                        <td><span className="so-metric so-closure">{data.doubtsLoadFailed ? "Unavailable" : `${row.doubtClosureRate}%`}</span></td>
                            <td><span className="so-metric so-understanding">{row.classHealthPercentage}%</span></td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>

          {!loading && visibleRows.length === 0 && (
            <div className="school-empty">
              No classroom reporting data matches these filters.
            </div>
          )}

          <div className="so-table-status">
            Response % is the average daily participation rate for the
            class/section in the selected period. Class Health % is the average
            subject-specific understanding score across feedback-bearing lectures
            for that class, section, and subject in the selected period. A resolved pending doubt moves its earlier
            Partial / Didn't Understand signal into Understanding; an unresolved
            or Not Discussed signal keeps its original category.
          </div>
        </section>
      </div>

      {detailCard && (
        <SchoolOverviewCardDetailPopup
          card={detailCard}
          value={cards.find(card => card.key === detailCard)?.value ?? ""}
          detail={detailSnapshot}
          loading={detailLoading}
          error={detailError}
          onClose={() => {
            setDetailCard(null);
            setDetailSnapshot(null);
            setDetailError("");
          }}
        />
      )}

      {tableDetailAssignmentUuid && (
        <SchoolOverviewTableRowDetailPopup
          detail={tableDetailSnapshot}
          loading={tableDetailLoading}
          error={tableDetailError}
          onClose={() => {
            tableDetailRequestRef.current += 1;
            tableDetailAssignmentUuidRef.current = null;
            setTableDetailAssignmentUuid(null);
            setTableDetailSnapshot(null);
            setTableDetailError("");
          }}
        />
      )}

      <SchoolMorningBrief />

      <SchoolWeeklyMeetingInsights />

      {selectedPeriod && !loading && !error ? <SchoolInsightsPage filters={{
        startDate: selectedPeriod.startDate,
        endDate: selectedPeriod.endDate,
        classKeys: selectedClasses,
        subjectName: subject,
        teacherUuid: teacher,
      }} /> : null}

      {showPostManager && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="School posts"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            width: "100%",
            height: "100dvh",
            overflowY: "auto",
            overflowX: "hidden",
            WebkitOverflowScrolling: "touch",
            background: "#F5F6FA",
          }}
        >
          <SchoolPostManagerPage onBack={() => setShowPostManager(false)} />
        </div>
      )}

      {showTeacherAccessManager && (
        <SchoolTeacherAccessManager onClose={() => setShowTeacherAccessManager(false)} />
      )}

      {showStudentAccessManager && (
        <SchoolStudentAccessManager onClose={() => setShowStudentAccessManager(false)} />
      )}

      {showTrackRecord && (
        <TrackRecordModal audience="school" onClose={() => setShowTrackRecord(false)} />
      )}

      {showNewEnrollmentApplication && (
        <NewEnrollmentApplicationPopup onClose={() => setShowNewEnrollmentApplication(false)} onLogout={onLogout} schoolName={data?.schoolName ?? ""} />
      )}

      {showSchoolReferralRequests && (
        <SchoolReferralRequestsModal onClose={() => setShowSchoolReferralRequests(false)} />
      )}
    </main>
  );
}