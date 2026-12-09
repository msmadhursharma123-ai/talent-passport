import React, { useEffect, useMemo, useRef, useState } from "react";
import { requireSchoolIdentity } from "../../../services/identityService";
import {
  loadScholarshipSchoolContext, searchScholarshipApplicants, loadScholarshipSchedule,
  saveScholarshipSchedule, previewScholarshipFee, saveScholarshipFeeReport, loadScholarshipFeeReports,
} from "../repository/ScholarshipRepository";
import { SCHOLARSHIP_CLASSES, SCHOLARSHIP_FEE_FIELDS } from "../types/ScholarshipContract";
import type { ScholarshipApplicant, ScholarshipFeeRow, ScholarshipPreview, ScholarshipSchedule } from "../types/ScholarshipContract";
import ScholarshipFeePresentation, { allocateMonthly } from "./ScholarshipFeePresentation";
import AdmissionTabHero from "../../admissionIntelligence/components/AdmissionTabHero";

const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
const FIELD_META=[
  ["one_time_registration_fee","One time registration fee"],["admission_fee","Admission fee"],["annual_tuition_fee","Annual Tuition fee"],
  ["caution_money","Caution money"],["annual_development_fee","Annual development fee"],["transport_fee","Transport fee"],
  ["meal_fee","Meal fee"],["books_uniform_fee","Books / uniform fee"],["specialized_activity_fee","Specialized activity fee"],
  ["coupon_benefit","Coupon benefit"]
] as const;
const emptyRows=():ScholarshipFeeRow[]=>SCHOLARSHIP_CLASSES.map(class_label=>({
  class_label,one_time_registration_fee:0,admission_fee:0,annual_tuition_fee:0,caution_money:0,
  annual_development_fee:0,transport_fee:0,meal_fee:0,books_uniform_fee:0,specialized_activity_fee:0,coupon_benefit:0
}));
const monthCount=(sm:number,sy:number,em:number,ey:number)=>(ey*12+em)-(sy*12+sm);
const roundCents=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
// Keep all fee arithmetic in integer paise so browser previews use the same
// half-up cent rounding as PostgreSQL numeric(...,2) calculations.
const toPaise=(value:unknown)=>{const n=Number(value);return Number.isFinite(n)?Math.round((n+Number.EPSILON)*100):0;};
const moneyPaise=(paise:number)=>money(paise/100);
const grossPaise=(row:ScholarshipFeeRow)=>SCHOLARSHIP_FEE_FIELDS.slice(0,9).reduce((sum,key)=>sum+toPaise(row[key]),0);
function createRequestUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  if (typeof crypto === "undefined" || typeof crypto.getRandomValues !== "function") {
    throw new Error("Secure browser randomness is unavailable. Update the browser before saving a Scholarship report.");
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6]=(bytes[6]&0x0f)|0x40; bytes[8]=(bytes[8]&0x3f)|0x80;
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
const money=(v:unknown)=>`₹${Number(v??0).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})}`;

type PendingFeeReportIntent = {
  key:string; applicantUuid:string; couponCode:string; scheduleUuid:string;
  scheduleVersion:number; benefitPaise:number; createdAt:string;
};
const PENDING_FEE_REPORT_STORAGE_KEY="talentPassport.scholarship.pendingFeeReports.v1";
function readPendingFeeReportIntents():PendingFeeReportIntent[] {
  try {
    const parse=(raw:string|null):PendingFeeReportIntent[]=>{
      if(!raw)return [];
      const parsed=JSON.parse(raw);
      if(!Array.isArray(parsed))throw new Error("Pending Scholarship retry data is malformed.");
      const valid=parsed.every((item:any)=>item && typeof item.key==="string" && typeof item.applicantUuid==="string" &&
        typeof item.couponCode==="string" && typeof item.scheduleUuid==="string" &&
        Number.isInteger(item.scheduleVersion) && Number.isInteger(item.benefitPaise));
      if(!valid)throw new Error("Pending Scholarship retry data is incomplete. Do not submit a new report until the original attempt is reconciled.");
      return parsed as PendingFeeReportIntent[];
    };
    const current=parse(window.localStorage.getItem(PENDING_FEE_REPORT_STORAGE_KEY));
    // V19 used sessionStorage with this same key. Import those unresolved request
    // identities before any later read can create a replacement idempotency key.
    const legacy=parse(window.sessionStorage.getItem(PENDING_FEE_REPORT_STORAGE_KEY));
    const merged:PendingFeeReportIntent[]=[];
    const sameIdentity=(a:PendingFeeReportIntent,b:PendingFeeReportIntent)=>
      a.key===b.key && a.applicantUuid===b.applicantUuid && a.couponCode===b.couponCode &&
      a.scheduleUuid===b.scheduleUuid && a.scheduleVersion===b.scheduleVersion &&
      a.benefitPaise===b.benefitPaise && a.createdAt===b.createdAt;
    for(const candidate of [...current,...legacy]){
      const existing=merged.find(item=>item.key===candidate.key);
      if(existing){
        if(!sameIdentity(existing,candidate))throw new Error("Conflicting Scholarship retry identities were found. Do not submit a new report until they are reconciled.");
      }else merged.push(candidate);
    }
    const legacyPresent=window.sessionStorage.getItem(PENDING_FEE_REPORT_STORAGE_KEY)!==null;
    if(legacyPresent){
      // Write the merged set first. Remove the old tab-scoped copy only after the
      // shared copy is durable, so a storage failure cannot destroy the old key.
      writePendingFeeReportIntents(merged);
      window.sessionStorage.removeItem(PENDING_FEE_REPORT_STORAGE_KEY);
    }else if(merged.length!==current.length){
      writePendingFeeReportIntents(merged);
    }
    return merged;
  } catch(error:any) {
    throw new Error(error?.message || "Browser shared browser storage is unavailable; the fee report cannot be saved safely.");
  }
}
function writePendingFeeReportIntents(items:PendingFeeReportIntent[]) {
  try { window.localStorage.setItem(PENDING_FEE_REPORT_STORAGE_KEY,JSON.stringify(items)); }
  catch { throw new Error("Unable to persist the Scholarship retry key across browser tabs. The report was not submitted; enable browser storage and retry."); }
}
function pendingIntentMatchesDiscussion(item:PendingFeeReportIntent,applicantUuid:string,couponCode:string) {
  // A pending request remains the same financial operation even if an administrator
  // revises the live fee schedule before the client can recover its response.
  return item.applicantUuid===applicantUuid && item.couponCode===couponCode.trim().toUpperCase();
}
async function withPendingFeeReportLock<T>(work:()=>T):Promise<T> {
  const locks=(navigator as any)?.locks;
  if(!locks || typeof locks.request!=="function") {
    throw new Error("This browser cannot safely coordinate Scholarship report retries across tabs. Update the browser before saving a fee report.");
  }
  return locks.request("talentPassport.scholarship.pendingFeeReports.v1",{mode:"exclusive"},work);
}
async function preparePendingFeeReportIntent(input:{applicantUuid:string;couponCode:string;scheduleUuid:string;scheduleVersion:number;benefitPaise:number}):Promise<PendingFeeReportIntent> {
  // Read/migrate, validate the complete pending set, and select/create the key
  // under one Web Lock. There is no unlocked gap between the conflict check
  // and key selection where another tab can introduce a legacy intent.
  return withPendingFeeReportLock(()=>{
    const items=readPendingFeeReportIntents();
    const matching=items.filter(item=>pendingIntentMatchesDiscussion(item,input.applicantUuid,input.couponCode));
    if(matching.length>1) {
      throw new Error("Multiple earlier fee-report attempts are unresolved for this applicant and coupon. Check Application History and reconcile the earlier attempts before continuing.");
    }
    if(matching.length===1) {
      if(matching[0].benefitPaise!==input.benefitPaise) {
        throw new Error("An earlier fee-report attempt for this applicant and coupon is still awaiting confirmation. Retry its original coupon benefit first; a new negotiation cannot be submitted until the earlier attempt is resolved.");
      }
      return matching[0];
    }
    const created:PendingFeeReportIntent={...input,couponCode:input.couponCode.trim().toUpperCase(),key:createRequestUuid(),createdAt:new Date().toISOString()};
    writePendingFeeReportIntents([...items,created]);
    return created;
  });
}
async function removePendingFeeReportIntentsForDiscussion(applicantUuid:string,couponCode:string):Promise<void> {
  // A successful server response proves the immutable applicant/coupon report
  // exists. Every older key for that pair is now redundant, including keys
  // left behind by legacy multi-tab sessions.
  return withPendingFeeReportLock(()=>{
    const items=readPendingFeeReportIntents();
    writePendingFeeReportIntents(items.filter(item=>!pendingIntentMatchesDiscussion(item,applicantUuid,couponCode)));
  });
}
async function pendingFeeReportIntentsForPreview(applicantUuid:string,couponCode:string) {
  return withPendingFeeReportLock(()=>readPendingFeeReportIntents().filter(item=>pendingIntentMatchesDiscussion(item,applicantUuid,couponCode)));
}

export default function ScholarshipWorkspace({onBusyChange}:{onBusyChange?:(busy:boolean)=>void}) {
  const identity=requireSchoolIdentity();
  const [schoolName,setSchoolName]=useState(identity.schoolName||"School");
  const [showEditor,setShowEditor]=useState(false);
  const [editMode,setEditMode]=useState(false);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  // Keep the host modal aware of Scholarship operations. The host must prevent
  // tab switches/close while a write is in flight, otherwise unmounting this
  // component can discard an idempotency key after a commit/response-loss race.
  const setOperationBusy=(next:boolean)=>{setBusy(next);onBusyChange?.(next);};
  useEffect(()=>()=>onBusyChange?.(false),[onBusyChange]);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [schedule,setSchedule]=useState<ScholarshipSchedule|null>(null);
  const [startMonth,setStartMonth]=useState(1);
  const [startYear,setStartYear]=useState(2026);
  const [endMonth,setEndMonth]=useState(2);
  const [endYear,setEndYear]=useState(2026);
  const [rows,setRows]=useState<ScholarshipFeeRow[]>(emptyRows);
  const [search,setSearch]=useState("");
  const [applicants,setApplicants]=useState<ScholarshipApplicant[]>([]);
  const [selectedUuid,setSelectedUuid]=useState("");
  const [coupon,setCoupon]=useState("");
  const [preview,setPreview]=useState<ScholarshipPreview|null>(null);
  const [benefit,setBenefit]=useState(0);
  const [savedReport,setSavedReport]=useState<any|null>(null);
  const [pendingIntentConflict,setPendingIntentConflict]=useState(false);
  const requestKeyRef=useRef<string|null>(null);
  const operationRef=useRef(0);
  const months=useMemo(()=>monthCount(startMonth,startYear,endMonth,endYear),[startMonth,startYear,endMonth,endYear]);

  useEffect(()=>{let active=true;Promise.all([loadScholarshipSchoolContext(),loadScholarshipSchedule()]).then(([school,saved])=>{
    if(!active)return;setSchoolName(school.schoolName);setSchedule(saved);
    if(saved){setStartMonth(saved.start_month);setStartYear(saved.start_year);setEndMonth(saved.end_month);setEndYear(saved.end_year);setRows(SCHOLARSHIP_CLASSES.map(c=>{const row=saved.rows.find(r=>r.class_label===c);if(!row)throw new Error(`Saved fee structure is missing class ${c}.`);return row;}));}
  }).catch(e=>{if(active)setError(e?.message??"Unable to load Scholarship workspace.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);

  useEffect(()=>{let active=true;const handle=window.setTimeout(()=>{searchScholarshipApplicants(search).then(result=>{if(active)setApplicants(result);}).catch(e=>{if(active)setError(e?.message??"Unable to search applicants.");});},220);return()=>{active=false;window.clearTimeout(handle);};},[search]);

  function updateRow(classLabel:string,key:keyof ScholarshipFeeRow,value:number){
    setRows(current=>current.map(row=>row.class_label===classLabel?{...row,[key]:value}:row));
  }
  async function saveSchedule(){
    if(busy)return;
    const submittedRows=rows.map(row=>({...row}));
    const submittedDuration={startMonth,startYear,endMonth,endYear};
    setOperationBusy(true);setError("");setNotice("");
    try{
      const result=await saveScholarshipSchedule({...submittedDuration,rows:submittedRows,expectedScheduleVersion:schedule?.schedule_version??null});
      // The RPC response confirms the exact snapshot/version committed. Adopt it
      // immediately so edits made before the request cannot remain on screen as
      // if they had been persisted. Inputs are also locked for the whole request.
      const committed:ScholarshipSchedule={
        schedule_uuid:result.schedule_uuid,
        schedule_version:result.schedule_version,
        start_month:submittedDuration.startMonth,start_year:submittedDuration.startYear,
        end_month:submittedDuration.endMonth,end_year:submittedDuration.endYear,
        total_months:result.total_months,rows:submittedRows
      };
      setSchedule(committed);setRows(submittedRows);setEditMode(false);
      // A non-pending preview belongs to the previous schedule and must not be
      // offered for saving after this revision. Preserve it only for an uncertain
      // report save whose idempotency key may already exist on the server.
      if(!requestKeyRef.current){setPreview(null);setSavedReport(null);setBenefit(0);}
      setNotice(`Fee structure saved · Version ${result.schedule_version} · ${result.total_months} months.`);
      // Refresh to observe a concurrent administrator's later commit. If the
      // read fails, retain the confirmed committed snapshot instead of reporting
      // a false save failure or reverting to unsaved local edits.
      try{
        const refreshed=await loadScholarshipSchedule();
        if(refreshed){setSchedule(refreshed);setRows(refreshed.rows.map(row=>({...row})));setStartMonth(refreshed.start_month);setStartYear(refreshed.start_year);setEndMonth(refreshed.end_month);setEndYear(refreshed.end_year);}
      }catch(refreshError:any){setNotice(`Fee structure saved · Version ${result.schedule_version} · ${result.total_months} months. Refresh unavailable; the confirmed saved values are shown.`);}
    }catch(e:any){
      const message=e?.message??"Unable to save the fee structure.";
      if(String(message).toLowerCase().includes("changed by another administrator")){
        try{
          const latest=await loadScholarshipSchedule();
          if(latest){
            setSchedule(latest);setRows(latest.rows.map(row=>({...row})));
            setStartMonth(latest.start_month);setStartYear(latest.start_year);
            setEndMonth(latest.end_month);setEndYear(latest.end_year);setEditMode(false);
          }
          setError("Another administrator changed the school fee structure. The latest saved version has been reloaded; review it before editing again.");
        }catch(refreshError:any){setError(`${message} The latest saved version could not be reloaded; close and reopen the Scholarship tab.`);}
      }else setError(message);
    }
    finally{setOperationBusy(false);}
  }
  async function proceed(){
    if(!selectedUuid){setError("Select a student profile first.");return;}
    if(!coupon.trim()){setError("Enter the scholarship coupon code.");return;}
    const operation=++operationRef.current;
    const applicantAtStart=selectedUuid;
    const couponAtStart=coupon.trim();
    setOperationBusy(true);setError("");setNotice("");setSavedReport(null);setPendingIntentConflict(false);
    try{
      const result=await previewScholarshipFee(applicantAtStart,couponAtStart);
      if(operationRef.current!==operation || selectedUuid!==applicantAtStart || coupon.trim()!==couponAtStart)return;
      const samePendingRequest=!!requestKeyRef.current && !!preview &&
        preview.applicant_uuid===result.applicant_uuid &&
        preview.coupon_uuid===result.coupon_uuid &&
        preview.schedule_uuid===result.schedule_uuid &&
        preview.schedule_version===result.schedule_version &&
        preview.coupon_code===result.coupon_code;
      if(requestKeyRef.current && !samePendingRequest)requestKeyRef.current=null;
      setPreview(result);
      // The database is authoritative. If a report already exists for this
      // applicant/coupon, reconcile and clear every stale browser retry key
      // before any local multiple-key guard can block access to the saved report.
      let savedReports:any[]=[];
      try{savedReports=await loadScholarshipFeeReports(result.applicant_uuid);}
      catch{
        // The save RPC remains authoritative if history is temporarily unavailable.
        // If multiple local keys exist, the atomic preparation guard still blocks
        // rather than guessing which unresolved financial operation was intended.
      }
      const existingReport=savedReports.find(report=>
        String(report.report_snapshot?.couponCode??"").trim().toUpperCase()===result.coupon_code.trim().toUpperCase()
      );
      if(existingReport){
        await removePendingFeeReportIntentsForDiscussion(result.applicant_uuid,result.coupon_code);
        setSavedReport(existingReport.report_snapshot);
        setNotice("A fee report for this applicant and coupon is already saved. The original immutable report is shown; no second report was created.");
        setPendingIntentConflict(false);
        return;
      }
      // Recover an uncertain fee-report request after a component unmount or page
      // reload. The key is reused only for the exact applicant/coupon/schedule/
      // version/benefit payload; changed negotiations receive a different key.
      if(!samePendingRequest)setBenefit(Number(result.coupon_benefit));
      const durablePending=await pendingFeeReportIntentsForPreview(result.applicant_uuid,result.coupon_code);
      if(durablePending.length===1){
        requestKeyRef.current=durablePending[0].key;
        setBenefit(durablePending[0].benefitPaise/100);
        setNotice("An earlier fee-report attempt is pending confirmation. The original coupon benefit and retry identity have been restored.");
      }else if(durablePending.length>1){
        // V19 could create distinct keys for the same discussion in separate tabs
        // or after schedule/benefit changes. Do not guess which identity is safe:
        // a second key could create a duplicate financial report.
        setPendingIntentConflict(true);
        setNotice("Multiple earlier fee-report attempts are still unresolved for this applicant and coupon. Saving is blocked to prevent duplicate reports. Reconcile the earlier attempts before continuing.");
      }
    }catch(e:any){
      if(operationRef.current===operation && selectedUuid===applicantAtStart && coupon.trim()===couponAtStart){
        // If a prior save may have committed but its response was lost, keep the
        // exact preview + benefit + request key so Save can safely retry that same
        // idempotency identity. A temporary preview failure must not turn the
        // next successful preview into a new report. Without a pending save key,
        // clear the stale preview as usual.
        if(!requestKeyRef.current)setPreview(null);
        setError(e?.message??"Unable to prepare the fee discussion.");
      }
    }finally{if(operationRef.current===operation)setOperationBusy(false);}
  }
  async function saveReport(){
    if(!preview||busy||pendingIntentConflict)return;
    const operation=operationRef.current;
    const applicantAtStart=preview.applicant_uuid;
    const couponAtStart=preview.coupon_code;
    const scheduleUuidAtStart=preview.schedule_uuid;
    const scheduleVersionAtStart=preview.schedule_version;
    const benefitAtStart=benefit;
    setOperationBusy(true);setError("");setNotice("");
    let pendingIntent:PendingFeeReportIntent|null=null;
    try{
      // Persist the exact request identity before contacting Supabase. If the
      // browser reloads or the response is lost after commit, the next session
      // can recover and retry this same idempotency key and financial payload.
      const requestedBenefitPaise=toPaise(benefitAtStart);
      pendingIntent=await preparePendingFeeReportIntent({
        applicantUuid:applicantAtStart,couponCode:couponAtStart,scheduleUuid:scheduleUuidAtStart,
        scheduleVersion:scheduleVersionAtStart,benefitPaise:requestedBenefitPaise
      });
      requestKeyRef.current=pendingIntent.key;
      // Retry the exact original schedule identity. If it already committed, SQL
      // returns its immutable snapshot before checking the current live schedule.
      // If it did not commit and the schedule changed, SQL rejects it safely.
      const result=await saveScholarshipFeeReport(applicantAtStart,couponAtStart,benefitAtStart,pendingIntent.key,pendingIntent.scheduleUuid,pendingIntent.scheduleVersion);
      const stillSameOperation=operationRef.current===operation && selectedUuid===applicantAtStart &&
        preview?.applicant_uuid===applicantAtStart && preview?.coupon_code===couponAtStart &&
        preview?.schedule_uuid===scheduleUuidAtStart && preview?.schedule_version===scheduleVersionAtStart && benefit===benefitAtStart;
      // The server has confirmed this idempotent request, so its durable retry
      // record can now be removed even if the visible workspace identity changed.
      await removePendingFeeReportIntentsForDiscussion(applicantAtStart,couponAtStart);
      if(requestKeyRef.current===pendingIntent.key)requestKeyRef.current=null;
      if(stillSameOperation){
        setSavedReport(result.report_snapshot);
        setNotice(result.already_saved
          ? "A fee report for this applicant and coupon was already saved. The original immutable report is shown; no second report was created."
          : "Scholarship fee report saved to this applicant's Application History.");
      }
    }catch(e:any){
      const message=String(e?.message??"Unable to save the fee discussion report.");
      // SQL checks for an already-committed idempotency key before validating the
      // live schedule. This exact conflict therefore proves no report exists for
      // this key; release only this stale intent so the user can refresh and retry.
      if(pendingIntent && message.includes("The school fee schedule changed after this preview.")){
        try{
          await withPendingFeeReportLock(()=>{
            const items=readPendingFeeReportIntents();
            writePendingFeeReportIntents(items.filter(item=>item.key!==pendingIntent!.key));
          });
          if(requestKeyRef.current===pendingIntent.key)requestKeyRef.current=null;
        }catch(cleanupError:any){
          setError(`${message} The old retry identity could not be cleared safely: ${cleanupError?.message??"browser storage error"}`);
          return;
        }
      }
      if(operationRef.current===operation)setError(message);
    }finally{setOperationBusy(false);}
  }
  const computedNetPaise=preview?toPaise(preview.gross_total)-toPaise(benefit):0;
  const computedMonthlyPaise=preview&&preview.total_months>0?Math.floor(computedNetPaise/preview.total_months+0.5):0;
  const selected=applicants.find(a=>a.applicant_uuid===selectedUuid);
  const years=[2026,2027,2028,2029];

  return <section className="scholarship-workspace">
    <AdmissionTabHero
      kicker="ADMISSIONS · FINANCIAL DISCUSSION"
      title={schoolName}
      accent="supports every opportunity."
      subtitle="Let’s discuss the monetary benefits and fees structure of your ward."
      action={<button type="button" className="scholarship-pencil" disabled={busy} onClick={()=>{if(!showEditor&&!schedule)setEditMode(true);setShowEditor(!showEditor);setError("");}} aria-expanded={showEditor} aria-label={showEditor?"Hide fee structure editor":"Show fee structure editor"} title={showEditor?"Hide fee structure editor":"Edit school fee structure"}>✎</button>}
    />
    {error&&<div className="admission-error" role="alert">{error}</div>}{notice&&<div className="scholarship-notice" role="status">{notice}</div>}
    {loading?<div className="admission-empty">Loading Scholarship workspace…</div>:<>
      {showEditor&&<section className="scholarship-editor">
        <div className="scholarship-editor-heading"><div><span className="admission-eyebrow">SCHOOL ADMIN SETTINGS</span><h3>Enter fees and discounts as per classes mentioned below</h3></div><button type="button" className="admission-secondary" disabled={busy} onClick={()=>setShowEditor(false)}>Hide editor</button></div>
        <div className="scholarship-duration"><strong>Choose duration</strong>
          <label>From month<select value={startMonth} disabled={busy||(!editMode&&!!schedule)} onChange={e=>setStartMonth(Number(e.target.value))}>{MONTHS.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></label>
          <label>Year<select value={startYear} disabled={busy||(!editMode&&!!schedule)} onChange={e=>setStartYear(Number(e.target.value))}>{years.map(y=><option key={y}>{y}</option>)}</select></label>
          <label>To month<select value={endMonth} disabled={busy||(!editMode&&!!schedule)} onChange={e=>setEndMonth(Number(e.target.value))}>{MONTHS.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></label>
          <label>Year<select value={endYear} disabled={busy||(!editMode&&!!schedule)} onChange={e=>setEndYear(Number(e.target.value))}>{years.map(y=><option key={y}>{y}</option>)}</select></label>
          <span className="scholarship-month-count">{months>0?`${months} months`:"Select an end date after the start date"}</span>
        </div>
        <div className="scholarship-class-fee-grid">{rows.map(row=>{const netPaise=grossPaise(row)-toPaise(row.coupon_benefit);const monthlyPaise=months>0?Math.floor(netPaise/months+0.5):0;const monthlyAmounts=allocateMonthly(FIELD_META.map(([key])=>({amount:key==="coupon_benefit"?-Number(row[key]??0):Number(row[key]??0)})),months,monthlyPaise/100);return <section className="scholarship-class-fee-card" key={row.class_label}><h4>Class {row.class_label}</h4><div className="scholarship-vertical-table-wrap"><table className="scholarship-vertical-table scholarship-editor-table"><thead><tr><th>Fee component</th><th>Amount</th><th>Monthly breakup</th></tr></thead><tbody>{FIELD_META.map(([key,label],index)=><tr key={key} className={key==="coupon_benefit"?"is-discount":""}><th scope="row">{label}</th><td><input aria-label={`${row.class_label} ${label}`} type="number" min="0" step="0.01" disabled={busy||!editMode} value={row[key]} onChange={e=>updateRow(row.class_label,key,roundCents(Math.max(0,Number(e.target.value)||0)))}/></td><td>{months>0?moneyPaise(toPaise(Math.abs(monthlyAmounts[index]??0))):"—"}</td></tr>)}<tr className="scholarship-fee-total"><th scope="row">Net payable total</th><td>{moneyPaise(netPaise)}</td><td>{months>0?moneyPaise(monthlyPaise):"—"}</td></tr></tbody></table></div></section>;})}</div>
        <div className="scholarship-editor-actions">{schedule&&!editMode?<button type="button" className="admission-secondary" disabled={busy} onClick={()=>setEditMode(true)}>Edit</button>:<button type="button" className="admission-primary" disabled={busy||months<=0||months>47} onClick={()=>void saveSchedule()}>{busy?"Saving…":"Save fee structure"}</button>}</div>
        {schedule&&<p className="scholarship-muted">Saved schedule version {schedule.schedule_version}. Saving a revised fee structure affects future discussions only; previously saved reports remain unchanged.</p>}
      </section>}
      {!schedule&&!showEditor&&<div className="scholarship-empty-config">The school fee structure has not been configured. Open the pencil icon to enter and save the class-wise fees before starting a discussion.</div>}
      <section className="scholarship-selection">
        <span className="admission-eyebrow">SELECT APPLICANT</span><h3>Choose student profile</h3>
        <div className="scholarship-select-grid"><label className="admission-field">Type student name<input disabled={busy} value={search} onChange={e=>{operationRef.current++;setSearch(e.target.value);setApplicants([]);setSelectedUuid("");setCoupon("");setPreview(null);setSavedReport(null);setPendingIntentConflict(false);requestKeyRef.current=null;}} placeholder="Search by student name…"/></label><label className="admission-field">Select student profile<select disabled={busy} value={selectedUuid} onChange={e=>{operationRef.current++;setSelectedUuid(e.target.value);setCoupon("");setPreview(null);setSavedReport(null);setPendingIntentConflict(false);requestKeyRef.current=null;}}><option value="">Choose a student</option>{applicants.map(a=><option key={a.applicant_uuid} value={a.applicant_uuid}>{a.student_name} · Class {a.admission_class} · {new Date(a.created_at).toLocaleDateString()}</option>)}</select></label></div>
        {selected&&<p className="scholarship-selected-student">Selected: <strong>{selected.student_name}</strong> · Class {selected.admission_class}</p>}
        <label className="admission-field scholarship-coupon-entry">Enter coupon<input disabled={busy} value={coupon} onChange={e=>{operationRef.current++;setCoupon(e.target.value.toUpperCase());setPreview(null);setSavedReport(null);setPendingIntentConflict(false);requestKeyRef.current=null;}} placeholder="Enter or paste the generated scholarship coupon" autoCapitalize="characters"/></label>
        <button type="button" className="admission-primary" disabled={busy||!schedule||!selectedUuid||!coupon.trim()} onClick={()=>void proceed()}>{busy?"Please wait…":"Proceed"}</button>
      </section>
      {preview&&<section className="scholarship-preview"><div className="scholarship-preview-heading"><div><span className="admission-eyebrow">SCHOLARSHIP FEE DISCUSSION</span><h3>{preview.student_name} · Class {preview.admission_class}</h3><p>Coupon: <strong>{preview.coupon_code}</strong> · Duration: {MONTHS[preview.start_month-1]} {preview.start_year} – {MONTHS[preview.end_month-1]} {preview.end_year} · {preview.total_months} months</p></div></div>
        <div className="scholarship-preview-fee-editor"><div className="scholarship-preview-benefit"><label className="scholarship-benefit-editor"><span>Coupon benefit</span><input disabled={busy} type="number" min="0" max={preview.gross_total} step="0.01" value={benefit} onChange={e=>{operationRef.current++;setBenefit(roundCents(Math.max(0,Math.min(Number(preview.gross_total),Number(e.target.value)||0))));setSavedReport(null);requestKeyRef.current=null;}}/></label></div><ScholarshipFeePresentation items={[...FIELD_META.slice(0,9).map(([key,label])=>({label,amount:Number((preview.fees as any)[key]??0),monthlyAmount:preview.total_months>0?Math.round(Number((preview.fees as any)[key]??0)*100/preview.total_months)/100:0})),{label:"Coupon benefit",amount:-Number(benefit||0),monthlyAmount:preview.total_months>0?-Math.round(Number(benefit||0)*100/preview.total_months)/100:0,tone:"discount" as const}]} total={computedNetPaise/100} monthlyTotal={computedMonthlyPaise/100} months={preview.total_months}/></div>
        {savedReport?<div className="scholarship-notice">Saved successfully. This fee report is now part of the applicant’s Application History.</div>:<div className="scholarship-editor-actions"><button type="button" className="admission-primary" disabled={busy||pendingIntentConflict||benefit<0||benefit>preview.gross_total} onClick={()=>void saveReport()}>{busy?"Saving report…":"Save and Proceed to Reports"}</button></div>}
      </section>}
    </>}
  </section>;
}
