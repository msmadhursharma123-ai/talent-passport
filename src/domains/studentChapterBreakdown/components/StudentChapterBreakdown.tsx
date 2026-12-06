import { useEffect, useState } from "react";
import { getStudentChapterBreakdown } from "../repository/StudentChapterBreakdownRepository";
import type {
  StudentChapterBreakdownFilters,
  StudentChapterBreakdownRow,
} from "../types/StudentChapterBreakdownModels";
import "./studentChapterBreakdown.css";

interface Props extends StudentChapterBreakdownFilters {
  filterKey: string;
  valid: boolean;
}

export default function StudentChapterBreakdown({ subjectName, startDate, endDateExclusive, filterKey, valid }: Props) {
  const [rows, setRows] = useState<StudentChapterBreakdownRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hasLoaded, setHasLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    if (!valid) {
      setRows([]);
      setError("");
      setLoading(false);
      setHasLoaded(false);
      return () => { active = false; };
    }

    setLoading(true);
    setRows([]);
    setHasLoaded(false);
    setError("");
    void getStudentChapterBreakdown({ subjectName, startDate, endDateExclusive })
      .then((snapshot) => {
        if (!active) return;
        setRows(snapshot.rows);
        setHasLoaded(true);
      })
      .catch((reason) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : "Chapter breakdown could not be loaded.");
        setHasLoaded(false);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [filterKey, subjectName, startDate, endDateExclusive, valid]);

  return (
    <section className="student-chapter-breakdown" aria-labelledby="student-chapter-breakdown-title">
      <div className="scb-heading">
        <div>
          <p className="scb-kicker">YOUR LEARNING JOURNEY</p>
          <h3 id="student-chapter-breakdown-title">Chapter Level Breakdown</h3>
          <p className="scb-description">See what you have learned chapter by chapter and track your understanding and doubts.</p>
        </div>
        <span className="scb-count">{rows.length} {rows.length === 1 ? "CHAPTER" : "CHAPTERS"}</span>
      </div>

      {loading && <div className="scb-state">Preparing your chapter data…</div>}
      {error && <div className="scb-error" role="alert">{error}</div>}
      {!loading && !error && hasLoaded && rows.length === 0 && (
        <div className="scb-empty">No chapter learning records were found for the selected subject and time period.</div>
      )}

      {!error && rows.length > 0 && (
        <>
          <div
            className="scb-table-wrap"
            role="region"
            aria-label="Chapter breakdown table. Scroll horizontally to view all columns."
            tabIndex={0}
          >
            <table className="scb-table">
              <thead>
                <tr>
                  <th>Class / Section</th>
                  <th>Subject</th>
                  <th>Classroom Scope</th>
                  <th>Chapter</th>
                  <th>Topics<br/>Taught</th>
                  <th>Subtopics<br/>Taught</th>
                  <th>Your<br/>Understanding</th>
                  <th>Doubts<br/>Asked</th>
                  <th>Doubts<br/>Resolved</th>
                  <th>Pending<br/>Doubts</th>
                  <th>Doubt<br/>Closure</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.rowKey}>
                    <td>{row.className} · {row.sectionName}</td>
                    <td>{row.subjectName}</td>
                    <td>{row.academicYearLabel}</td>
                    <th scope="row">{row.chapterName}</th>
                    <td>{row.topicsTaught}</td>
                    <td>{row.subtopicsTaught}</td>
                    <td>
                      {row.understandingRate === null ? "—" : (
                        <span className="scb-understanding">
                          <span className="scb-meter"><i style={{ width: `${Math.max(0, Math.min(100, row.understandingRate))}%` }} /></span>
                          <b>{row.understandingRate}%</b>
                        </span>
                      )}
                    </td>
                    <td>{row.doubtsRaised}</td>
                    <td className="scb-resolved">{row.doubtsResolved}</td>
                    <td className="scb-pending">{row.activeDoubts}</td>
                    <td>{row.doubtClosureRate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
