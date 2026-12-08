import React, { useEffect, useState } from "react";
import { loadScholarshipFeeReports } from "../repository/ScholarshipRepository";
import type { ScholarshipFeeReport } from "../types/ScholarshipContract";

const LABELS=["Class","One time registration fee","Admission fee","Annual Tuition fee","Caution money","Annual development fee","Transport fee","Meal fee","Books / uniform fee","Specialized activity fee","Coupon benefit","Total fees","Monthly breakup"];
const KEYS=["class","one_time_registration_fee","admission_fee","annual_tuition_fee","caution_money","annual_development_fee","transport_fee","meal_fee","books_uniform_fee","specialized_activity_fee","coupon_benefit","total_fees","monthly_breakup"];
const money=(v:unknown)=>`₹${Number(v??0).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})}`;

export default function ScholarshipFeeReportHistory({applicantUuid}:{applicantUuid:string}) {
  const [reports,setReports]=useState<ScholarshipFeeReport[]>([]);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [loadedApplicantUuid,setLoadedApplicantUuid]=useState("");
  useEffect(()=>{
    let active=true;
    setLoading(true);setReports([]);setError("");setLoadedApplicantUuid("");
    loadScholarshipFeeReports(applicantUuid).then(r=>{
      if(active){setReports(r);setLoadedApplicantUuid(applicantUuid);}
    }).catch(e=>{
      if(active){setError(e?.message??"Unable to load scholarship fee reports.");setLoadedApplicantUuid(applicantUuid);}
    }).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[applicantUuid]);
  // A prop change renders once before effects run; hide the prior applicant's snapshot in that interval.
  if(loadedApplicantUuid!==applicantUuid) return <section className="scholarship-saved-reports"><span className="admission-eyebrow">APPLICATION HISTORY</span><h2>Scholarship Fee Discussion Reports</h2><p className="scholarship-muted">Loading saved fee reports…</p></section>;
  return <section className="scholarship-saved-reports"><span className="admission-eyebrow">APPLICATION HISTORY</span><h2>Scholarship Fee Discussion Reports</h2>{loading&&<p className="scholarship-muted">Loading saved fee reports…</p>}{error&&<div className="admission-error">{error}</div>}{!loading&&reports.length===0&&!error&&<p className="scholarship-muted">No scholarship fee discussion has been saved for this applicant.</p>}{reports.map(report=>{const snap=report.report_snapshot;const values=(snap.columns??[]).map((c:any)=>c.value);return <article className="scholarship-saved-report" key={report.fee_report_uuid}><header><div><strong>{snap.studentName} · Class {snap.admissionClass}</strong><span>Coupon: {snap.couponCode} · Saved {new Date(report.created_at).toLocaleString()}</span></div><strong>{money(snap.netTotal)}</strong></header><p>Duration: {snap.duration?.startMonth}/{snap.duration?.startYear} – {snap.duration?.endMonth}/{snap.duration?.endYear} · {snap.duration?.totalMonths} months</p><div className="scholarship-table-scroll"><table className="scholarship-fee-table scholarship-report-table"><thead><tr>{LABELS.map(label=><th key={label}>{label}</th>)}</tr></thead><tbody><tr>{KEYS.map((key,i)=><td key={key}>{i===0?values[i]:money(values[i])}</td>)}</tr></tbody></table></div></article>;})}</section>;
}
