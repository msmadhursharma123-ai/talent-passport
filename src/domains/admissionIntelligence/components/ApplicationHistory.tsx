import React, { useEffect, useMemo, useState } from "react";
import type { AdmissionHistoryRow, AdmissionReportSnapshot } from "../models/AdmissionModels";
import { loadAdmissionHistory } from "../repository/AdmissionApplicationRepository";
import AdmissionTabHero from "./AdmissionTabHero";

type Period = "30" | "60" | "90" | "custom";
const PAGE_SIZE = 25;
const CLASSES = ["1st","2nd","3rd","4th","5th","6th","7th","8th","9th","10th","11th","12th"];

function localDateRange(period: Period, customStart: string, customEnd: string): { createdAfter?: string; createdBeforeExclusive?: string } {
  if (period === "custom") {
    const result: { createdAfter?: string; createdBeforeExclusive?: string } = {};
    if (customStart) result.createdAfter = new Date(`${customStart}T00:00:00`).toISOString();
    if (customEnd) {
      const end = new Date(`${customEnd}T00:00:00`);
      end.setDate(end.getDate() + 1);
      result.createdBeforeExclusive = end.toISOString();
    }
    return result;
  }
  return { createdAfter: new Date(Date.now() - Number(period) * 86400000).toISOString() };
}

export default function ApplicationHistory({
  visible, refreshToken, onViewReport,
}: {
  visible: boolean;
  refreshToken: number;
  onViewReport: (row: AdmissionHistoryRow, report: AdmissionReportSnapshot, trigger: HTMLButtonElement) => void;
}) {
  const [rows,setRows] = useState<AdmissionHistoryRow[]>([]);
  const [total,setTotal] = useState(0);
  const [search,setSearch] = useState("");
  const [debouncedSearch,setDebouncedSearch] = useState("");
  const [classFilter,setClassFilter] = useState("ALL");
  const [period,setPeriod] = useState<Period>("30");
  const [customStart,setCustomStart] = useState("");
  const [customEnd,setCustomEnd] = useState("");
  const [page,setPage] = useState(0);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState("");

  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(handle);
  }, [search]);

  const dateRange = useMemo(() => localDateRange(period, customStart, customEnd), [period,customStart,customEnd]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoading(true); setError("");
    loadAdmissionHistory({
      offset: page * PAGE_SIZE,
      limit: PAGE_SIZE,
      search: debouncedSearch,
      admissionClass: classFilter,
      ...dateRange,
    }).then(result => {
      if (active) { setRows(result.rows); setTotal(result.total); }
    }).catch(e => { if(active) setError(e?.message ?? "Unable to load application history."); })
      .finally(() => { if(active) setLoading(false); });
    return () => { active = false; };
  },[visible,refreshToken,page,debouncedSearch,classFilter,dateRange]);

  const firstRow = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const lastRow = Math.min(total, (page + 1) * PAGE_SIZE);

  return <section className="admission-history" hidden={!visible}>
    <AdmissionTabHero
      kicker="ADMISSIONS WORKSPACE"
      title="Application"
      accent="History."
      subtitle="Search enquiries and reopen their original saved DNA report."
    />
    <div className="admission-history-filters">
      <label className="admission-field">Search student name<input value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}} placeholder="Search by student name…" /></label>
      <label className="admission-field">Admission class<select value={classFilter} onChange={e=>{setClassFilter(e.target.value);setPage(0);}}><option value="ALL">All classes</option>{CLASSES.map(c=><option key={c}>{c}</option>)}</select></label>
      <label className="admission-field">Time period<select value={period} onChange={e=>{setPeriod(e.target.value as Period);setPage(0);}}><option value="30">Last 30 days</option><option value="60">Last 60 days</option><option value="90">Last 90 days</option><option value="custom">Custom dates</option></select></label>
      {period==="custom" && <><label className="admission-field">From<input type="date" value={customStart} onChange={e=>{setCustomStart(e.target.value);setPage(0);}} /></label><label className="admission-field">To<input type="date" min={customStart || undefined} value={customEnd} onChange={e=>{setCustomEnd(e.target.value);setPage(0);}} /></label></>}
    </div>
    {error && <div className="admission-error" role="alert">{error}</div>}
    {loading ? <div className="admission-empty">Loading applications…</div> : rows.length===0 ? <div className="admission-empty">No applications match the selected filters.</div> : <>
      <div className="admission-history-table-wrap"><table className="admission-history-table"><thead><tr><th>Date</th><th>Student</th><th>Age</th><th>Gender</th><th>Class</th><th>Last school</th><th>Father name</th><th>Father contact</th><th>Father occupation</th><th>Mother name</th><th>Mother contact</th><th>Mother occupation</th><th>Action</th></tr></thead><tbody>{rows.map(row=><tr key={row.applicant_uuid}><td>{new Date(row.created_at).toLocaleDateString()}</td><td><strong>{row.student_name}</strong></td><td>{row.age}</td><td>{row.gender}</td><td>{row.admission_class}</td><td>{row.last_school_name || "—"}</td><td>{row.guardians?.find(g=>g.relationship==="Father")?.guardian_name || "—"}</td><td>{row.guardians?.find(g=>g.relationship==="Father")?.contact_number || "—"}</td><td>{row.guardians?.find(g=>g.relationship==="Father")?.occupation || "—"}</td><td>{row.guardians?.find(g=>g.relationship==="Mother")?.guardian_name || "—"}</td><td>{row.guardians?.find(g=>g.relationship==="Mother")?.contact_number || "—"}</td><td>{row.guardians?.find(g=>g.relationship==="Mother")?.occupation || "—"}</td><td><button type="button" className="admission-link-button" disabled={!row.latest_report} onClick={event=>row.latest_report && onViewReport(row,row.latest_report,event.currentTarget)}>View DNA Report</button></td></tr>)}</tbody></table></div>
      <div className="admission-history-cards">{rows.map(row=><article className="admission-history-card" key={row.applicant_uuid}><div><strong>{row.student_name}</strong><span>Class {row.admission_class} · Age {row.age} · {row.gender}</span></div><p>{new Date(row.created_at).toLocaleDateString()} · Father: {row.guardians?.find(g=>g.relationship==="Father")?.guardian_name || "—"} · {row.guardians?.find(g=>g.relationship==="Father")?.contact_number || "—"} · {row.guardians?.find(g=>g.relationship==="Father")?.occupation || "—"}<br/>Mother: {row.guardians?.find(g=>g.relationship==="Mother")?.guardian_name || "—"} · {row.guardians?.find(g=>g.relationship==="Mother")?.contact_number || "—"} · {row.guardians?.find(g=>g.relationship==="Mother")?.occupation || "—"}</p><button type="button" className="admission-link-button" disabled={!row.latest_report} onClick={event=>row.latest_report && onViewReport(row,row.latest_report,event.currentTarget)}>View DNA Report</button></article>)}</div>
    </>}
    <div className="admission-history-pagination"><span>Showing {firstRow}–{lastRow} of {total}</span><div><button type="button" className="admission-secondary" disabled={page===0 || loading} onClick={()=>setPage(value=>Math.max(0,value-1))}>Previous</button><button type="button" className="admission-secondary" disabled={(page+1)*PAGE_SIZE>=total || loading} onClick={()=>setPage(value=>value+1)}>Next</button></div></div>
  </section>;
}
