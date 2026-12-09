import React, { useEffect, useMemo, useRef, useState } from "react";
import { academicQuestions, groupForClass, SUBJECTS, sixGamesForGroup } from "../types/ChallengeContract";
import type { ApplicantChoice, ChallengeReport } from "../types/ChallengeContract";
import { beginModule, findChallengeApplicants, loadChallengeReports, saveDraft, startOrResume, submitModule } from "../repository/AdmissionChallengeRepository";
import "../styles/admissionChallenge.css";
import AdmissionTabHero from "../../admissionIntelligence/components/AdmissionTabHero";

type Module = "six" | "academic";

function hasValidServerExpiry(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const timestamp = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|([+-])(\d{2}):(\d{2}))$/.exec(timestamp);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1] || hour > 23 || minute > 59 || second > 59) return false;
  if (match[8]) {
    const offsetHour = Number(match[9]);
    const offsetMinute = Number(match[10]);
    if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) return false;
  }
  return Number.isFinite(Date.parse(timestamp));
}

function ChallengeQuestionVisual({ variant, label }: { variant: "six" | "academic"; label: string }) {
  return <div className={`acw-question-visual acw-question-visual-${variant}`} aria-hidden="true">
    <svg viewBox="0 0 320 112" role="presentation">
      <rect x="1" y="1" width="318" height="110" rx="14" fill="currentColor" opacity=".07"/>
      {variant === "six" ? <>
        <circle cx="58" cy="55" r="25" fill="#fbbf24"/><circle cx="58" cy="55" r="12" fill="#fff7ed"/>
        <path d="M102 76 L143 30 L184 76 Z" fill="#bfdbfe" stroke="#2563eb" strokeWidth="3"/>
        <rect x="215" y="30" width="70" height="50" rx="9" fill="#bbf7d0" stroke="#16a34a" strokeWidth="3"/>
        <path d="M228 55h44M250 40v30" stroke="#15803d" strokeWidth="3"/>
      </> : <>
        <rect x="28" y="24" width="78" height="64" rx="10" fill="#dbeafe" stroke="#2563eb" strokeWidth="2"/>
        <path d="M42 68l18-25 18 25" fill="none" stroke="#1d4ed8" strokeWidth="3"/>
        <circle cx="160" cy="56" r="30" fill="#fef3c7" stroke="#d97706" strokeWidth="3"/>
        <path d="M144 56h32M160 40v32" stroke="#b45309" strokeWidth="2"/>
        <rect x="216" y="25" width="76" height="62" rx="10" fill="#dcfce7" stroke="#16a34a" strokeWidth="2"/>
        <path d="M232 68q22-42 44 0" fill="none" stroke="#15803d" strokeWidth="3"/>
      </>}
    </svg><span>{label}</span>
  </div>;
}

type Props = { onReportsReady?: (reports: ChallengeReport[], applicant: ApplicantChoice, dnaSnapshot: any) => Promise<void> | void };
type RunState = { dna_report_snapshot: any; admission_class: string; run_uuid: string; applicant_uuid: string; dna_report_uuid: string; claimed_module: string | null; run_status: string; six_dimensions_status: string; academic_status: string; six_draft_response_map: Record<string,string>; academic_draft_response_map: Record<string,string>; academic_expires_at: string | null; senior_stream: string | null };

export default function AdmissionChallengeWorkspace({ onReportsReady }: Props) {
  const [search,setSearch]=useState(""); const [choices,setChoices]=useState<ApplicantChoice[]>([]); const [cursor,setCursor]=useState<{created_at:string;applicant_uuid:string;watermark:string}|null>(null); const [nextCursor,setNextCursor]=useState<{created_at:string;applicant_uuid:string;watermark:string}|null>(null); const [hasMore,setHasMore]=useState(false);
  const [applicant,setApplicant]=useState<ApplicantChoice|null>(null); const [pinnedDnaSnapshot,setPinnedDnaSnapshot]=useState<any>(null); const [run,setRun]=useState<RunState|null>(null); const [module,setModule]=useState<Module>("six"); const [locked,setLocked]=useState<Module|null>(null);
  const [stream,setStream]=useState(""); const [responses,setResponses]=useState<Record<string,string>>({}); const [expiresAt,setExpiresAt]=useState<string|null>(null); const [seconds,setSeconds]=useState(300);
  const [busy,setBusy]=useState(false); const [saving,setSaving]=useState(false); const [error,setError]=useState(""); const [completedNotice,setCompletedNotice]=useState(false); const [confirmSix,setConfirmSix]=useState(false); const [complete,setComplete]=useState(false); const [reportState,setReportState]=useState<ChallengeReport[]>([]); const [reportsGenerated,setReportsGenerated]=useState(false);
  const requestGeneration=useRef(0); const saveQueue=useRef<Promise<any>>(Promise.resolve()); const saveRevision=useRef(0); const timeoutFinalizationStarted=useRef(false); const [timeoutFinalizationFailed,setTimeoutFinalizationFailed]=useState(false);
  const group=applicant?groupForClass(applicant.admission_class):"1-3"; const questions=useMemo(()=>academicQuestions(group,stream),[group,stream]); const games=useMemo(()=>sixGamesForGroup(group),[group]);
  const runHasProgress=!!run&&(!!run.claimed_module||["submitted","timed_out"].includes(run.six_dimensions_status)||["submitted","timed_out"].includes(run.academic_status));

  useEffect(()=>{const id=++requestGeneration.current;let active=true;setError("");
    const delay=window.setTimeout(async()=>{try{const result=await findChallengeApplicants(search,cursor,id);if(!active||id!==requestGeneration.current)return;setChoices(old=>cursor===null?result.rows:[...old,...result.rows.filter(r=>!old.some(x=>x.applicant_uuid===r.applicant_uuid))]);setHasMore(result.hasMore);setNextCursor(result.nextCursor);}catch(e:any){if(active&&id===requestGeneration.current)setError(e?.message??"Applicant search failed.");}},220);
    return()=>{active=false;window.clearTimeout(delay);};
  },[search,cursor]);
  useEffect(()=>{if(!hasValidServerExpiry(expiresAt)||module!=="academic"||complete)return;const tick=()=>setSeconds(Math.max(0,Math.ceil((Date.parse(expiresAt)-Date.now())/1000)));tick();const id=window.setInterval(tick,250);return()=>window.clearInterval(id);},[expiresAt,module,complete]);
  useEffect(()=>{if(module==="academic"&&hasValidServerExpiry(expiresAt)&&seconds===0&&!complete&&!busy&&!timeoutFinalizationStarted.current){timeoutFinalizationStarted.current=true;void finish("academic",true);}},[seconds,expiresAt,module,complete,busy]);

  async function selectApplicant(value:ApplicantChoice){if(busy||saving||(runHasProgress&&!complete))return;timeoutFinalizationStarted.current=false;setTimeoutFinalizationFailed(false);saveRevision.current+=1;saveQueue.current=Promise.resolve();setApplicant(value);setPinnedDnaSnapshot(null);setRun(null);setLocked(null);setResponses({});setComplete(false);setReportsGenerated(false);setReportState([]);setStream("");setExpiresAt(null);setSeconds(300);setError("");setModule("six");}
  async function loadRun(selectedStream:string|null){if(!applicant)return;setBusy(true);setError("");timeoutFinalizationStarted.current=false;setTimeoutFinalizationFailed(false);try{const state=await startOrResume(applicant,selectedStream) as RunState;setApplicant(prev=>prev?{...prev,report_uuid:state.dna_report_uuid,admission_class:state.admission_class}:prev);setPinnedDnaSnapshot(state.dna_report_snapshot);setStream(state.senior_stream??"");setRun(state);setComplete(state.run_status==="completed");setReportsGenerated(false);if(state.claimed_module){const active:Module=state.claimed_module==="six_dimensions"?"six":"academic";setLocked(active);setModule(active);setResponses(active==="six"?state.six_draft_response_map??{}:state.academic_draft_response_map??{});if(active==="academic"){
        if(hasValidServerExpiry(state.academic_expires_at)){
          setExpiresAt(state.academic_expires_at);
          setSeconds(Math.max(0,Math.ceil((Date.parse(state.academic_expires_at)-Date.now())/1000)));
        }else{
          setExpiresAt(null);
          setError("The saved Academic Challenge timer is invalid. Reopen Academic Challenge to retrieve the server timer before answering.");
        }
      }}else if(["submitted","timed_out"].includes(state.six_dimensions_status)){setModule("academic");if(state.run_status==="open"&&!["submitted","timed_out"].includes(state.academic_status)){try{const opened=await beginModule(state.run_uuid,"academic");const expiry=opened?.expires_at??state.academic_expires_at??null;if(!hasValidServerExpiry(expiry))throw new Error("Academic Challenge did not return a valid server timer expiry. Please retry.");setLocked("academic");setRun({...state,claimed_module:"academic",academic_status:"in_progress",academic_expires_at:expiry});setExpiresAt(expiry);setSeconds(Math.max(0,Math.ceil((Date.parse(expiry)-Date.now())/1000)));}catch(beginError:any){setError(`Six Dimensions was already submitted, but Academic Challenge could not be started: ${beginError?.message??"Select Academic Challenge to retry."}`);}}}else if(["submitted","timed_out"].includes(state.academic_status))setModule("six");}catch(e:any){setError(e?.message??"Could not open this applicant's Challenge record.");}finally{setBusy(false);}}
  async function openModule(next:Module){if(!run||locked&&locked!==next||complete)return;setBusy(true);setError("");try{const opened=await beginModule(run.run_uuid,next);if(next==="academic"&&!hasValidServerExpiry(opened?.expires_at))throw new Error("Academic Challenge did not return a valid server timer expiry. Please retry.");setModule(next);setResponses(next==="six"?run.six_draft_response_map??{}:run.academic_draft_response_map??{});if(next==="academic"){setLocked("academic");setRun(prev=>prev?{...prev,claimed_module:"academic",academic_status:"in_progress",academic_expires_at:opened.expires_at}:prev);setExpiresAt(opened.expires_at);setSeconds(Math.max(0,Math.ceil((Date.parse(opened.expires_at)-Date.now())/1000)));}}catch(e:any){setError(e?.message??"Could not open challenge.");}finally{setBusy(false);}}
  function persistAnswer(next:Record<string,string>,target:Module){if(!run)return;const revision=++saveRevision.current;setSaving(true);setError("");saveQueue.current=saveQueue.current.catch(()=>undefined).then(async()=>{if(revision!==saveRevision.current)return {skipped:true};const saved=await saveDraft(run.run_uuid,target,next);if(revision!==saveRevision.current)return saved;const active:Module=target;setLocked(active);setModule(active);if(target==="academic"){
        if(hasValidServerExpiry(saved?.expires_at)){
          setExpiresAt(saved.expires_at);
          setSeconds(Math.max(0,Math.ceil((Date.parse(saved.expires_at)-Date.now())/1000)));
        }else{
          setExpiresAt(null);
          setError("The Academic answer was saved, but the server did not return a valid timer expiry. Reopen Academic Challenge to recover the timer before continuing.");
        }
      }setRun(prev=>prev?{...prev,claimed_module:target==="six"?"six_dimensions":"academic",six_dimensions_status:target==="six"?"in_progress":prev.six_dimensions_status,academic_status:target==="academic"?"in_progress":prev.academic_status,academic_expires_at:target==="academic"?saved?.expires_at??prev.academic_expires_at:prev.academic_expires_at}:prev);return saved;}).catch((e:any)=>{if(revision===saveRevision.current)setError(e?.message??"Answer could not be saved. Please retry.");throw e;}).finally(()=>{if(revision===saveRevision.current)setSaving(false);});return saveQueue.current;}
  function updateAnswer(target:Module,key:string,value:string){const next={...responses,[key]:value};setResponses(next);void persistAnswer(next,target).catch(()=>{});}
  async function finish(target:Module,timedOut=false){
    if(!run||busy||complete)return;
    if(target==="academic"&&!hasValidServerExpiry(expiresAt)){setError("Academic Challenge cannot be submitted until a valid server timer has started. Please reopen Academic Challenge and retry.");return;}
    const timeoutPath=timedOut||(target==="academic"&&hasValidServerExpiry(expiresAt)&&Date.now()>=Date.parse(expiresAt));
    if(timeoutPath)timeoutFinalizationStarted.current=true;
    setBusy(true);setError("");
    let pendingSaveError:unknown=null;
    try{
      if(timeoutPath){
        // Do not wait on a possibly stalled client promise. The submit RPC locks
        // the same run/session rows and finalizes only the server-persisted draft.
        // Invalidate queued-but-not-started envelopes and detach the queue so the
        // next module is not blocked by an obsolete request.
        saveRevision.current+=1;saveQueue.current=Promise.resolve();setSaving(false);
        pendingSaveError=new Error("Timeout finalization used the last server-persisted answer state.");
      }else{
        await saveQueue.current;
      }
      const result=await submitModule(run.run_uuid,target,responses);
      setExpiresAt(null);setTimeoutFinalizationFailed(false);
      setRun(prev=>prev?{...prev,claimed_module:null,run_status:result.run_status,...(target==="six"?{six_dimensions_status:"submitted"}:{academic_status:result.status})}:prev);
      setLocked(null);setResponses({});
      if(result.run_status!=="completed"){
        const next:Module=target==="six"?"academic":"six";
        if(next==="academic"){
          // Start the server timer at the same moment the UI automatically opens Academic.
          try {
            const opened=await beginModule(run.run_uuid,"academic");
            const expiry=opened?.expires_at??null;
            if(!hasValidServerExpiry(expiry)) throw new Error("Academic Challenge did not return a valid server timer expiry. Please reopen Academic Challenge to retry.");
            setModule("academic");
            setLocked("academic");
            setRun(prev=>prev?{...prev,claimed_module:"academic",academic_status:"in_progress",academic_expires_at:expiry}:prev);
            setExpiresAt(expiry);
            setSeconds(Math.max(0,Math.ceil((Date.parse(expiry)-Date.now())/1000)));
          } catch(beginError:any) {
            setModule("academic");
            setError(`Six Dimensions was saved, but Academic Challenge could not be started: ${beginError?.message??"Please select Academic Challenge to retry."}`);
          }
        } else setModule(next);
      }else{
        setComplete(true);setReportState([]);setReportsGenerated(false);
      }
      if(pendingSaveError) setError("The timer expired while a save was pending. The report was finalized using the last answer state successfully saved on the server.");
    }catch(e:any){
      if(timeoutPath)setTimeoutFinalizationFailed(true);
      setError(e?.message??(timeoutPath?"Timed-out submission could not be finalized. Retry finalization.":"Submission failed. Your saved answers remain available for retry."));
    }finally{setBusy(false);setConfirmSix(false);}
  }
  const allDone=complete;
  return <div className="acw-root">
    {completedNotice&&<div className="acw-completed-notice" role="alertdialog" aria-modal="true" aria-labelledby="acw-completed-title"><div><h3 id="acw-completed-title">Assessment already completed</h3><p>This student has already completed both assessments. View the saved reports from the Application History tab.</p><button type="button" className="acw-primary" onClick={()=>setCompletedNotice(false)}>Okay</button></div></div>}
    <AdmissionTabHero
      kicker="TALENT PASSPORT · ADMISSIONS INTELLIGENCE"
      title="Talent"
      accent="Discovery."
      subtitle="Six Dimensions and Academic Challenge · Explore strengths and learning through two independent challenges."
      badge="SEPARATE CHALLENGE RECORDS"
    />
    <div className="acw-picker"><label htmlFor="acw-search">Find a student profile with a saved DNA report</label><input id="acw-search" disabled={!!locked||busy||saving||(runHasProgress&&!complete)} value={search} onChange={e=>{setSearch(e.target.value);setCursor(null);setNextCursor(null);setChoices([]);setApplicant(null);setRun(null);setLocked(null);}} placeholder="Type student name to search…"/><select id="acw-student-select" className="acw-student-select" value={applicant?.applicant_uuid??""} disabled={busy||saving||(runHasProgress&&!complete)} onChange={e=>{const chosen=choices.find(c=>c.applicant_uuid===e.target.value);if(!chosen)return;if(chosen.assessment_completed){setCompletedNotice(true);return;}void selectApplicant(chosen);}}>
      <option value="">Select a student profile…</option>
      {choices.map(c=><option key={c.applicant_uuid} value={c.applicant_uuid}>{c.student_name} · Class {c.admission_class}{c.assessment_completed?" · Assessment already done":""}</option>)}
    </select>
    {choices.some(c=>c.assessment_completed)&&<p className="acw-picker-hint">Completed assessments cannot be opened again. View their saved reports in Application History.</p>}{hasMore&&<button type="button" className="acw-secondary" disabled={busy||saving||(runHasProgress&&!complete)} onClick={()=>setCursor(nextCursor)}>Load more students</button>}{applicant&&<div className="acw-selected">Selected: <b>{applicant.student_name}</b> · Class {applicant.admission_class} · Saved DNA report verified <button type="button" disabled={!!locked||busy||saving||(runHasProgress&&!complete)} onClick={()=>{setApplicant(null);setRun(null);setLocked(null);setComplete(false);}}>Change</button></div>}
      {applicant&&group==="11-12"&&!run&&<div className="acw-stream"><label htmlFor="acw-stream">Choose stream for a new run</label><select id="acw-stream" value={stream} onChange={e=>setStream(e.target.value)}><option value="">Select stream</option>{SUBJECTS[group].map(x=><option key={x}>{x}</option>)}</select><small>Existing incomplete runs restore their original class, stream and DNA report automatically.</small><button type="button" className="acw-primary" disabled={busy||saving} onClick={()=>void loadRun(stream||null)}>Load or resume challenges</button></div>}
      {applicant&&group!=="11-12"&&!run&&<button type="button" className="acw-primary" disabled={busy||saving} onClick={()=>void loadRun(null)}>Load challenges</button>}
    </div>
    {error&&<div className="acw-error" role="alert">{error}</div>}
    {!applicant?<div className="acw-empty">Search and select a student. Only students with a valid saved DNA report can start a Challenge.</div>:run&&<>
      <div className="acw-modules"><button type="button" className={module==="six"?"active":""} disabled={busy||saving||!!locked&&locked!=="six"||complete||["submitted","timed_out"].includes(run.six_dimensions_status)} onClick={()=>void openModule("six")}>01 · Six Dimensions <small>{run.six_dimensions_status}</small></button><button type="button" className={module==="academic"?"active":""} disabled={busy||saving||!!locked&&locked!=="academic"||complete||["submitted","timed_out"].includes(run.academic_status)} onClick={()=>void openModule("academic")}>02 · Academic Challenge <small>{run.academic_status}</small></button></div>
      {module==="six"&&<section className="acw-panel"><div className="acw-panel-top"><div><span className="acw-kicker">SIX GAME CHALLENGE</span><h3>Discover how you approach real-life situations</h3><p>There are no right or wrong personality answers. Choose the response that best reflects what you would do.</p></div><span className="acw-progress">{Object.keys(responses).filter(k=>games.some(g=>g.key===k)).length}/6 answered</span></div>
        {games.map((g,i)=><article className="acw-game" key={g.key}><div className="acw-game-head"><span>0{i+1}</span><div><small>{g.dimension.toUpperCase()}</small><h4>{g.title}</h4></div><b>{responses[g.key]?"Saved":"Pending"}</b></div><ChallengeQuestionVisual variant="six" label={`${g.dimension} · real-life scenario`}/><p>{g.scenario}</p><strong>{g.prompt}</strong><div className="acw-options">{g.options.map(o=><label key={o.id} className={responses[g.key]===o.id?"chosen":""}><input type="radio" name={g.key} value={o.id} checked={responses[g.key]===o.id} disabled={busy||saving||locked!=="six"&&run.claimed_module!==null} onChange={()=>updateAnswer("six",g.key,o.id)}/>{o.label}</label>)}</div></article>)}
        <button type="button" className="acw-primary" disabled={busy||saving||games.some(g=>!responses[g.key])||locked!=="six"} onClick={()=>setConfirmSix(true)}>Submit Six Dimensions</button>
        {confirmSix&&<div className="acw-confirm" role="dialog" aria-modal="true"><div><h3>Ready to continue?</h3><p>Submit Six Dimensions and move to Academic Challenge?</p><button type="button" className="acw-primary" disabled={busy} onClick={()=>void finish("six")}>Yes, submit and continue</button><button type="button" className="acw-secondary" onClick={()=>setConfirmSix(false)}>Review answers</button></div></div>}
      </section>}
      {module==="academic"&&<section className="acw-panel"><div className="acw-panel-top"><div><span className="acw-kicker">ACADEMIC CHALLENGE</span><h3>Five-minute learning sprint</h3><p>Answer the questions selected for Class {applicant.admission_class}{stream?` · ${stream}`:""}. The five-minute timer starts as soon as you open this challenge.</p></div><div className="acw-timer">{String(Math.floor(seconds/60)).padStart(2,"0")}:{String(seconds%60).padStart(2,"0")}</div></div>
        <div className="acw-subjects">{(SUBJECTS[group]??[]).map(s=><span key={s}>{s}</span>)}</div>
        {questions.map((q,i)=><article className="acw-question" key={q.id}><div><small>{q.subject} · {q.kind.replace("_"," ").toUpperCase()}</small><b>Question {i+1} of {questions.length}</b></div><ChallengeQuestionVisual variant="academic" label={`${q.subject} · visual learning cue`}/><p>{q.prompt}</p>{q.kind==="mcq"?<div className="acw-options">{q.options?.map(o=><label className={responses[q.id]===o?"chosen":""} key={o}><input type="radio" name={q.id} disabled={busy||saving||locked!=="academic"||!hasValidServerExpiry(expiresAt)} checked={responses[q.id]===o} onChange={()=>updateAnswer("academic",q.id,o)}/>{o}</label>)}</div>:q.kind==="true_false"?<div className="acw-options">{["True","False"].map(o=><label className={responses[q.id]===o.toLowerCase()?"chosen":""} key={o}><input type="radio" name={q.id} disabled={busy||saving||locked!=="academic"||!hasValidServerExpiry(expiresAt)} checked={responses[q.id]===o.toLowerCase()} onChange={()=>updateAnswer("academic",q.id,o.toLowerCase())}/>{o}</label>)}</div>:<input className="acw-answer" disabled={busy||locked!=="academic"||!hasValidServerExpiry(expiresAt)} value={responses[q.id]??""} onChange={e=>updateAnswer("academic",q.id,e.target.value)} placeholder="Type your answer"/>}</article>)}
        <button type="button" className="acw-primary" disabled={busy||saving||locked!=="academic"||!hasValidServerExpiry(expiresAt)||!Object.keys(responses).length} onClick={()=>void finish("academic")}>Complete Academic Challenge</button>{seconds===0&&timeoutFinalizationFailed&&<button type="button" className="acw-secondary" disabled={busy} onClick={()=>{timeoutFinalizationStarted.current=true;void finish("academic",true);}}>Retry timeout finalization</button>}
      </section>}
      {allDone&&<section className="acw-panel acw-report-ready"><span className="acw-kicker">CHALLENGES COMPLETE</span><h3>Both challenges have been submitted</h3><p>Generate the three-part report sequence: saved DNA → Six Dimensions → Academic Challenge.</p><button type="button" className="acw-primary" disabled={busy||saving||reportsGenerated} onClick={async()=>{setBusy(true);setError("");try{const reports=await loadChallengeReports(run!.run_uuid,applicant!.applicant_uuid,run!.dna_report_uuid);if(!reports.some(r=>r.module==="six")||!reports.some(r=>r.module==="academic"))throw new Error("Both separate Challenge reports must be saved before the combined report can open.");await onReportsReady?.(reports,applicant!,pinnedDnaSnapshot);setReportState(reports);setReportsGenerated(true);}catch(e:any){setError(e?.message??"Challenge reports could not be loaded.");}finally{setBusy(false);}}}>{reportsGenerated?"Reports generated":"Generate Six Dimensions and Academic Reports"}</button>{reportState.map(r=><article key={r.report_uuid}><b>{r.module==="six"?"Six Dimensions Report":"Academic Challenge Report"}</b><span>{new Date(r.created_at).toLocaleString()}</span></article>)}</section>}
    </>}
  </div>;
}
