import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { SchoolOverviewTableRowDetailSnapshot } from "../types/SchoolOverviewTableRowDetailModels";

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      className="school-overview-table-detail-close"
      onClick={onClose}
      aria-label="Close classroom detail popup"
    >
      ×
    </button>
  );
}

function SectionHead({ title, count }: { title: string; count?: string }) {
  return (
    <div className="school-overview-table-detail-section-head">
      <h4>{title}</h4>
      {count ? <span>{count}</span> : null}
    </div>
  );
}

function ParameterCard({
  title,
  value,
  detail,
}: {
  title: string;
  value: string;
  detail: string;
}) {
  return (
    <article className="school-overview-table-detail-parameter">
      <div>
        <span>{title}</span>
        <strong>{value}</strong>
      </div>
      <p>{detail}</p>
    </article>
  );
}

function TopicsSection({ detail }: { detail: SchoolOverviewTableRowDetailSnapshot }) {
  return (
    <section className="school-overview-table-detail-section">
      <SectionHead title="1. Total Topics Taught" count={`${detail.topics.length} lessons`} />
      <p className="school-overview-table-detail-help">
        Every published lesson is shown by date, with the teacher, topic and the subtopics or concepts recorded for that lesson.
      </p>
      {!detail.days.length ? (
        <div className="school-overview-table-detail-empty">No dates are available in the selected period.</div>
      ) : (
        <div className="school-overview-table-detail-day-list">
          {detail.days.map(day => (
            <article className="school-overview-table-detail-day" key={day.date}>
              <div className="school-overview-table-detail-day-head">
                <div><strong>{day.day}</strong><span>{day.date}</span></div>
                <b>{day.hasLessons ? `${day.topics.length} lesson${day.topics.length === 1 ? "" : "s"}` : "No lesson"}</b>
              </div>
              {day.topics.length ? (
                <div className="school-overview-table-detail-topic-list">
                  {day.topics.map(topic => (
                    <div className="school-overview-table-detail-topic" key={topic.logId}>
                      <div><strong>{topic.topic}</strong><span>{topic.teacherName}</span></div>
                      <p>{topic.subtopics.length ? `Subtopics / concepts: ${topic.subtopics.join(" · ")}` : "No subtopics or concepts were recorded."}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="school-overview-table-detail-help">No topic or lesson was recorded on this date.</p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function StudentsSection({ detail }: { detail: SchoolOverviewTableRowDetailSnapshot }) {
  return (
    <section className="school-overview-table-detail-section">
      <SectionHead title="2. Total Students" count={`${detail.tableRowTotalStudents} students`} />
      <p className="school-overview-table-detail-help">
        The selected table row shows <strong>{detail.tableRowTotalStudents}</strong> roster records. This detail view also reports the canonical unique-student roster used by learning calculations, so duplicate student records are never counted twice in the canonical metrics.
      </p>
      <div className="school-overview-table-detail-daily-block">
        <div className="school-overview-table-detail-subhead">Daily student count</div>
        <div className="school-overview-table-detail-daily-list">
          {detail.days.map(day => (
            <article className="school-overview-table-detail-daily-row" key={`students-${day.date}`}>
              <div className="school-overview-table-detail-daily-date"><strong>{day.day}</strong><span>{day.date}</span></div>
              <div className="school-overview-table-detail-daily-value"><b>{detail.tableRowTotalStudents} students</b><span>{day.hasLessons ? "Classroom roster for this row" : "Classroom roster; no lesson recorded on this date"}</span></div>
            </article>
          ))}
        </div>
      </div>
      {!detail.students.length ? (
        <div className="school-overview-table-detail-empty">No students were found for this classroom.</div>
      ) : (
        <div className="school-overview-table-detail-student-list">
          {detail.students.map(student => (
            <article className="school-overview-table-detail-student" key={student.studentUuid}>
              <div className="school-overview-table-detail-student-head">
                <div><strong>{student.studentName}</strong><span>{student.eligibleObservations} eligible observations · {student.responseObservations} responses</span></div>
                <b>{student.learningHealthPercentage}%</b>
              </div>
              <div className="school-overview-table-detail-student-grid">
                <span>Response <b>{student.responseRate}%</b></span>
                <span>Understanding <b>{student.understandingRate}%</b></span>
                <span>Partial <b>{student.partialRate}%</b></span>
                <span>Doubt <b>{student.doubtRate}%</b></span>
                <span>Doubt closure <b>{student.doubtClosureRate}%</b></span>
                <span>Doubts <b>{student.doubtsResolved}/{student.doubtsRaised}</b></span>
              </div>
              <div className="school-overview-table-detail-student-note">
                Complete {student.completeObservations} · Partial {student.partialObservations} · Did not understand {student.didntUnderstandObservations} · Absent {student.absentObservations} · Not responded {student.notRespondedObservations}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function ResponseSection({ detail }: { detail: SchoolOverviewTableRowDetailSnapshot }) {
  const value = detail.overall;
  return (
    <section className="school-overview-table-detail-section">
      <SectionHead title="3. Response %" />
      <ParameterCard
        title="Response %"
        value={`${value.responseRate}%`}
        detail={`${value.studentsResponded} of ${value.totalStudents} unique students submitted at least one valid learning response. ${value.responseObservations} valid responses across ${value.eligibleObservations} eligible observations; the Response % above is the canonical classroom response metric.`}
      />
      <DailyRows detail={detail} metric="response" />
    </section>
  );
}

function DailyRows({
  detail,
  metric,
}: {
  detail: SchoolOverviewTableRowDetailSnapshot;
  metric: "response" | "understanding" | "partial" | "doubt" | "closure" | "health";
}) {
  const title = metric === "response"
    ? "Daily response details"
    : metric === "understanding"
      ? "Daily understanding details"
      : metric === "partial"
        ? "Daily partial-understanding details"
        : metric === "doubt"
          ? "Daily doubt details"
          : metric === "closure"
            ? "Daily doubt-closure details"
            : "Daily class-health details";

  return (
    <div className="school-overview-table-detail-daily-block">
      <div className="school-overview-table-detail-subhead">{title}</div>
      {!detail.days.length ? (
        <div className="school-overview-table-detail-empty">No daily evidence was recorded in the selected period.</div>
      ) : (
        <div className="school-overview-table-detail-daily-list">
          {detail.days.map(day => {
            const value = day.metrics;
            const display = metric === "closure" && value.doubtsRaised > 0
              ? (detail.doubtsUnavailable ? "Unavailable" : `${value.doubtClosureRate}%`)
              : !day.hasLessons
                ? "No lesson"
                : metric === "response" ? `${value.responseRate}%`
                : metric === "understanding" ? `${value.understandingRate}%`
                : metric === "partial" ? `${value.partialRate}%`
                : metric === "doubt" ? `${value.doubtRate}%`
                : metric === "closure" ? (detail.doubtsUnavailable ? "Unavailable" : `${value.doubtClosureRate}%`)
                : `${value.classHealthPercentage}%`;
            const supporting = metric === "closure" && value.doubtsRaised > 0
              ? (detail.doubtsUnavailable ? "Doubt information unavailable" : `${value.doubtsResolved} resolved · ${value.doubtsUnresolved} unresolved · ${value.doubtsRaised} raised`)
              : !day.hasLessons
                ? "No lesson or classroom response activity was recorded on this date."
                : metric === "response"
              ? `${value.studentsResponded} of ${value.totalStudents} unique students responded at least once · ${value.responseObservations} valid responses · ${value.eligibleObservations} eligible observations · ${value.absentObservations} absent · ${value.notRespondedObservations} not responded`
              : metric === "understanding"
                ? `${value.completeObservations} complete of ${value.eligibleObservations} eligible observations`
                : metric === "partial"
                  ? `${value.partialObservations} partial of ${value.eligibleObservations} eligible observations`
                  : metric === "doubt"
                    ? `${value.partialObservations + value.didntUnderstandObservations} doubt signals of ${value.eligibleObservations} eligible observations`
                    : metric === "closure"
                      ? (detail.doubtsUnavailable ? "Doubt information unavailable" : `${value.doubtsResolved} resolved · ${value.doubtsUnresolved} unresolved · ${value.doubtsRaised} raised`)
                      : `${value.lectureCount} published lessons · average lesson health`;
            return (
              <article className="school-overview-table-detail-daily-row" key={`${metric}-${day.date}`}>
                <div className="school-overview-table-detail-daily-date"><strong>{day.day}</strong><span>{day.date}</span></div>
                <div className="school-overview-table-detail-daily-value"><b>{display}</b><span>{supporting}</span></div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MetricSection({
  number,
  title,
  detail,
  metric,
}: {
  number: string;
  title: string;
  detail: SchoolOverviewTableRowDetailSnapshot;
  metric: "understanding" | "partial" | "doubt" | "closure" | "health";
}) {
  const value = detail.overall;
  const overall = metric === "understanding" ? `${value.understandingRate}%` :
    metric === "partial" ? `${value.partialRate}%` :
      metric === "doubt" ? `${value.doubtRate}%` :
        metric === "closure" ? (detail.doubtsUnavailable ? "Unavailable" : `${value.doubtClosureRate}%`) :
          `${value.classHealthPercentage}%`;

  return (
    <section className="school-overview-table-detail-section">
      <SectionHead title={`${number}. ${title}`} />
      <div className="school-overview-table-detail-overall-banner">
        <div><span>Overall for {detail.period.startDate} → {detail.period.endDate}</span><strong>{overall}</strong></div>
        <p>{
          metric === "understanding" ? `${value.completeObservations} complete-understanding observations out of ${value.eligibleObservations} eligible observations.` :
          metric === "partial" ? `${value.partialObservations} partial-understanding observations out of ${value.eligibleObservations} eligible observations.` :
          metric === "doubt" ? `${value.partialObservations + value.didntUnderstandObservations} doubt signals out of ${value.eligibleObservations} eligible observations.` :
          metric === "closure" ? (detail.doubtsUnavailable ? "Doubt information is currently unavailable." : `${value.doubtsResolved} resolved doubts out of ${value.doubtsRaised} raised doubts.`) :
          `${value.classHealthPercentage}% is the average lesson health across ${value.lectureCount} published lessons.`
        }</p>
      </div>
      <DailyRows detail={detail} metric={metric} />
    </section>
  );
}

type DetailSectionKey =
  | "topics"
  | "students"
  | "response"
  | "understanding"
  | "partial"
  | "doubt"
  | "closure"
  | "health";

const DETAIL_SECTION_OPTIONS: Array<{ value: DetailSectionKey; label: string }> = [
  { value: "topics", label: "Topics Taught" },
  { value: "students", label: "Total Students" },
  { value: "response", label: "Response %" },
  { value: "understanding", label: "Understanding %" },
  { value: "partial", label: "Partial %" },
  { value: "doubt", label: "Doubt %" },
  { value: "closure", label: "Doubt Closure %" },
  { value: "health", label: "Class Health %" },
];

function ChapterBreakdown({ detail }: { detail: SchoolOverviewTableRowDetailSnapshot }) {
  return (
    <section className="school-overview-table-detail-section school-overview-chapter-section">
      <SectionHead title="Chapter-level learning breakdown" count={`${detail.chapters.length} chapters`} />
      <p className="school-overview-table-detail-help">
        Chapter results use the selected classroom, subject and period. Understanding is calculated through the existing Learning Canonical path; doubt counts use the existing Live-reconciled doubt evidence. Difficulty is ranked by understanding, while Recovery is ranked by total doubts raised across the chapters shown.
      </p>
      {!detail.doubtsUnavailable && detail.unassignedChapterDoubts > 0 && (
        <div className="school-overview-table-detail-help" role="status">
          {detail.unassignedChapterDoubts} doubt{detail.unassignedChapterDoubts === 1 ? " is" : "s are"} included in the subject total but cannot be assigned to a chapter because the matching Daily Log link is missing or outside this selected period. They are not silently attributed to another chapter.
        </div>
      )}
      {!detail.chapters.length ? (
        <div className="school-overview-table-detail-empty">No chapter-linked lessons were recorded in this period.</div>
      ) : (
        <div className="school-overview-chapter-table-scroll" role="region" aria-label="Chapter-level learning breakdown" tabIndex={0}>
          <table className="school-overview-chapter-table">
            <thead><tr><th>Chapter</th><th>Topics</th><th>Subtopics</th><th>Understanding</th><th>Difficulty</th><th>Doubts</th><th>Recovery</th></tr></thead>
            <tbody>
              {detail.chapters.map((chapter, index) => (
                <tr key={`${chapter.chapterName}-${index}`}>
                  <td><strong>{chapter.chapterName}</strong></td>
                  <td>{chapter.topicsTaught}</td>
                  <td>{chapter.subtopicsTaught}</td>
                  <td><span className="school-overview-chapter-understanding">{chapter.understandingRate}%</span></td>
                  <td><span className={`school-overview-chapter-difficulty is-${chapter.difficulty.toLowerCase()}`}>{chapter.difficulty}</span></td>
                  <td>{detail.doubtsUnavailable ? "Unavailable" : chapter.doubts}</td>
                  <td>{detail.doubtsUnavailable ? "Unavailable" : <span className={`school-overview-chapter-recovery is-${chapter.recovery.toLowerCase()}`}>{chapter.recovery}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function SelectedDetailSection({
  detail,
  section,
}: {
  detail: SchoolOverviewTableRowDetailSnapshot;
  section: DetailSectionKey;
}) {
  switch (section) {
    case "topics":
      return <TopicsSection detail={detail} />;
    case "students":
      return <StudentsSection detail={detail} />;
    case "response":
      return <ResponseSection detail={detail} />;
    case "understanding":
      return <MetricSection number="4" title="Understanding %" detail={detail} metric="understanding" />;
    case "partial":
      return <MetricSection number="5" title="Partial %" detail={detail} metric="partial" />;
    case "doubt":
      return <MetricSection number="6" title="Doubt %" detail={detail} metric="doubt" />;
    case "closure":
      return <MetricSection number="7" title="Doubt Closure %" detail={detail} metric="closure" />;
    case "health":
      return <MetricSection number="8" title="Class Health %" detail={detail} metric="health" />;
  }
}

export default function SchoolOverviewTableRowDetailPopup({
  detail,
  loading,
  error,
  onClose,
}: {
  detail: SchoolOverviewTableRowDetailSnapshot | null;
  loading: boolean;
  error: string;
  onClose: () => void;
}) {
  const [selectedSection, setSelectedSection] = useState<DetailSectionKey>("topics");
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedSection("topics");
  }, [detail?.assignmentUuid]);

  useEffect(() => {
    if (detail && !loading && !error) {
      bodyRef.current?.scrollTo({ top: 0, behavior: "auto" });
    }
  }, [selectedSection, detail, loading, error]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") onClose();
  }

  return (
    <div
      className="school-overview-table-detail-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Classroom detail"
      onKeyDown={onKeyDown}
      tabIndex={-1}
    >
      <div className="school-overview-table-detail-modal">
        <header className="school-overview-table-detail-head">
          <div>
            <div className="school-overview-table-detail-kicker">CLASSROOM EVIDENCE</div>
            <h3>{detail ? `${detail.classroom} · ${detail.subjectName}` : "Classroom detail"}</h3>
            <p>{detail ? `${detail.teacherName} · ${detail.period.startDate} → ${detail.period.endDate}` : "Preparing the selected classroom evidence…"}</p>
          </div>
          <CloseButton onClose={onClose} />
        </header>

        <div className="school-overview-table-detail-body" ref={bodyRef}>
          {loading ? (
            <div className="school-overview-table-detail-loading">Preparing the classroom evidence for the selected period…</div>
          ) : error ? (
            <div className="school-overview-table-detail-error">{error}</div>
          ) : detail ? (
            <>
              <section className="school-overview-table-detail-intro">
                <strong>Selected classroom row</strong>
                <span>{detail.classroom} · {detail.subjectName} · Teacher: {detail.teacherName}</span>
                <p>This view explains every number shown in the selected row. The first figure is the overall result for the selected period, followed by the day-by-day evidence. No technical database or system terminology is used here.</p>
              </section>

              <ChapterBreakdown detail={detail} />

              <div className="school-overview-table-detail-selector">
                <label htmlFor="school-overview-table-detail-section-select">View detail for</label>
                <select
                  id="school-overview-table-detail-section-select"
                  aria-label="Choose classroom detail section"
                  value={selectedSection}
                  onChange={event => setSelectedSection(event.target.value as DetailSectionKey)}
                >
                  {DETAIL_SECTION_OPTIONS.map(option => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <SelectedDetailSection detail={detail} section={selectedSection} />
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
