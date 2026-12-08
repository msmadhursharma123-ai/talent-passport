import React, { useEffect, useMemo, useRef, useState } from "react";
import { academicQuestions, groupForClass, SUBJECTS, sixGamesForGroup } from "../types/ChallengeContract";
import type { ApplicantChoice, ChallengeReport } from "../types/ChallengeContract";
import { beginModule, findChallengeApplicants, loadChallengeReports, saveDraft, startOrResume, submitModule } from "../repository/AdmissionChallengeRepository";
import "../styles/admissionChallenge.css";

type Module = "six" | "academic";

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
  const [busy,setBusy]=useState(false); const [saving,setSaving]=useState(false); const [error,setError]=useState(""); const [confirmSix,setConfirmSix]=useState(false); const [complete,setComplete]=useState(false); const [reportState,setReportState]=useState<ChallengeReport[]>([]); const [reportsGenerated,setReportsGenerated]=useState(false);
  const requestGeneration=useRef(0); const saveQueue=useRef<Promise<any>>(Promise.resolve()); const saveRevision=useRef(0); const timeoutFinalizationStarted=useRef(false); const [timeoutFinalizationFailed,setTimeoutFinalizationFailed]=useState(false);
  const group=applicant?groupForClass(applicant.admission_class):"1-3"; const questions=useMemo(()=>academicQuestions(group,stream),[group,stream]); const games=useMemo(()=>sixGamesForGroup(group),[group]);
  const runHasProgress=!!run&&(!!run.claimed_module||["submitted","timed_out"].includes(run.six_dimensions_status)||["submitted","timed_out"].includes(run.academic_status));

  useEffect(()=>{const id=++requestGeneration.current;let active=true;setError("");
    const delay=window.setTimeout(async()=>{try{const result=await findChallengeApplicants(search,cursor,id);if(!active||id!==requestGeneration.current)return;setChoices(old=>cursor===null?result.rows:[...old,...result.rows.filter(r=>!old.some(x=>x.applicant_uuid===r.applicant_uuid))]);setHasMore(result.hasMore);setNextCursor(result.nextCursor);}catch(e:any){if(active&&id===requestGeneration.current)setError(e?.message??"Applicant search failed.");}},220);
    return()=>{active=false;window.clearTimeout(delay);};
  },[search,cursor]);
  useEffect(()=>{if(!expiresAt||module!=="academic"||complete)return;const tick=()=>setSeconds(Math.max(0,Math.ceil((new Date(expiresAt).getTime()-Date.now())/1000)));tick();const id=window.setInterval(tick,250);return()=>window.clearInterval(id);},[expiresAt,module,complete]);
  useEffect(()=>{if(module==="academic"&&expiresAt&&seconds===0&&!complete&&!busy&&!timeoutFinalizationStarted.current){timeoutFinalizationStarted.current=true;void finish("academic",true);}},[seconds,expiresAt,module,complete,busy]);

  async function selectApplicant(value:ApplicantChoice){if(busy||saving||(runHasProgress&&!complete))return;timeoutFinalizationStarted.current=false;setTimeoutFinalizationFailed(false);saveRevision.current+=1;saveQueue.current=Promise.resolve();setApplicant(value);setPinnedDnaSnapshot(null);setRun(null);setLocked(null);setResponses({});setComplete(false);setReportsGenerated(false);setReportState([]);setStream("");setExpiresAt(null);setSeconds(300);setError("");setModule("six");}
  async function loadRun(selectedStream:string|null){if(!applicant)return;setBusy(true);setError("");timeoutFinalizationStarted.current=false;setTimeoutFinalizationFailed(false);try{const state=await startOrResume(applicant,selectedStream) as RunState;setApplicant(prev=>prev?{...prev,report_uuid:state.dna_report_uuid,admission_class:state.admission_class}:prev);setPinnedDnaSnapshot(state.dna_report_snapshot);setStream(state.senior_stream??"");setRun(state);setComplete(state.run_status==="completed");setReportsGenerated(false);if(state.claimed_module){const active:Module=state.claimed_module==="six_dimensions"?"six":"academic";setLocked(active);setModule(active);setResponses(active==="six"?state.six_draft_response_map??{}:state.academic_draft_response_map??{});if(active==="academic"&&state.academic_expires_at){setExpiresAt(state.academic_expires_at);setSeconds(Math.max(0,Math.ceil((new Date(state.academic_expires_at).getTime()-Date.now())/1000)));}}else if(["submitted","timed_out"].includes(state.six_dimensions_status))setModule("academic");else if(["submitted","timed_out"].includes(state.academic_status))setModule("six");}catch(e:any){setError(e?.message??"Could not open this applicant's Challenge record.");}finally{setBusy(false);}}
  async function openModule(next:Module){if(!run||locked&&locked!==next||complete)return;setBusy(true);setError("");try{await beginModule(run.run_uuid,next);setModule(next);setResponses(next==="six"?run.six_draft_response_map??{}:run.academic_draft_response_map??{});}catch(e:any){setError(e?.message??"Could not open challenge.");}finally{setBusy(false);}}
  function persistAnswer(next:Record<string,string>,target:Module){if(!run)return;const revision=++saveRevision.current;setSaving(true);setError("");saveQueue.current=saveQueue.current.catch(()=>undefined).then(async()=>{if(revision!==saveRevision.current)return {skipped:true};const saved=await saveDraft(run.run_uuid,target,next);if(revision!==saveRevision.current)return saved;const active:Module=target;setLocked(active);setModule(active);if(target==="academic"&&saved?.expires_at){setExpiresAt(saved.expires_at);setSeconds(Math.max(0,Math.ceil((new Date(saved.expires_at).getTime()-Date.now())/1000)));}setRun(prev=>prev?{...prev,claimed_module:target==="six"?"six_dimensions":"academic",six_dimensions_status:target==="six"?"in_progress":prev.six_dimensions_status,academic_status:target==="academic"?"in_progress":prev.academic_status,academic_expires_at:target==="academic"?saved?.expires_at??prev.academic_expires_at:prev.academic_expires_at}:prev);return saved;}).catch((e:any)=>{if(revision===saveRevision.current)setError(e?.message??"Answer could not be saved. Please retry.");throw e;}).finally(()=>{if(revision===saveRevision.current)setSaving(false);});return saveQueue.current;}
  function updateAnswer(target:Module,key:string,value:string){const next={...responses,[key]:value};setResponses(next);void persistAnswer(next,target).catch(()=>{});}
  async function finish(target:Module,timedOut=false){
    if(!run||busy||complete)return;
    const timeoutPath=timedOut||(target==="academic"&&!!expiresAt&&Date.now()>=new Date(expiresAt).getTime());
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
        const next:Module=target==="six"?"academic":"six";setModule(next);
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
    <div className="acw-heading"><div><span className="acw-kicker">TALENT PASSPORT · ADMISSIONS INTELLIGENCE</span><h2>Talent Discovery</h2><p>Six Dimensions and Academic Challenge · Explore strengths and learning through two independent challenges.</p></div><span className="acw-pill">SEPARATE CHALLENGE RECORDS</span></div>
    <div className="acw-picker"><label htmlFor="acw-search">Choose student with a saved DNA report</label><input id="acw-search" disabled={!!locked||busy||saving||(runHasProgress&&!complete)} value={search} onChange={e=>{setSearch(e.target.value);setCursor(null);setNextCursor(null);setChoices([]);setApplicant(null);setRun(null);setLocked(null);}} placeholder="Type student name to search…"/><div className="acw-results">{choices.map(c=><button type="button" key={c.applicant_uuid} className={applicant?.applicant_uuid===c.applicant_uuid?"selected":""} disabled={busy||saving||(runHasProgress&&!complete)} onClick={()=>void selectApplicant(c)}><strong>{c.student_name}</strong><span>Class {c.admission_class} · Age {c.age} · {new Date(c.created_at).toLocaleDateString()}</span></button>)}</div>{hasMore&&<button type="button" className="acw-secondary" disabled={busy||saving||(runHasProgress&&!complete)} onClick={()=>setCursor(nextCursor)}>Load more students</button>}{applicant&&<div className="acw-selected">Selected: <b>{applicant.student_name}</b> · Class {applicant.admission_class} · Saved DNA report verified <button type="button" disabled={!!locked||busy||saving||(runHasProgress&&!complete)} onClick={()=>{setApplicant(null);setRun(null);setLocked(null);setComplete(false);}}>Change</button></div>}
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
      {module==="academic"&&<section className="acw-panel"><div className="acw-panel-top"><div><span className="acw-kicker">ACADEMIC CHALLENGE</span><h3>Five-minute learning sprint</h3><p>Answer the questions selected for Class {applicant.admission_class}{stream?` · ${stream}`:""}. The timer starts after your first answer is saved.</p></div><div className="acw-timer">{String(Math.floor(seconds/60)).padStart(2,"0")}:{String(seconds%60).padStart(2,"0")}</div></div>
        <div className="acw-subjects">{(SUBJECTS[group]??[]).map(s=><span key={s}>{s}</span>)}</div>
        {questions.map((q,i)=><article className="acw-question" key={q.id}><div><small>{q.subject} · {q.kind.replace("_"," ").toUpperCase()}</small><b>Question {i+1} of {questions.length}</b></div><ChallengeQuestionVisual variant="academic" label={`${q.subject} · visual learning cue`}/><p>{q.prompt}</p>{q.kind==="mcq"?<div className="acw-options">{q.options?.map(o=><label className={responses[q.id]===o?"chosen":""} key={o}><input type="radio" name={q.id} disabled={busy||saving||locked!=="academic"&&run.claimed_module!==null} checked={responses[q.id]===o} onChange={()=>updateAnswer("academic",q.id,o)}/>{o}</label>)}</div>:q.kind==="true_false"?<div className="acw-options">{["True","False"].map(o=><label className={responses[q.id]===o.toLowerCase()?"chosen":""} key={o}><input type="radio" name={q.id} disabled={busy||saving||locked!=="academic"&&run.claimed_module!==null} checked={responses[q.id]===o.toLowerCase()} onChange={()=>updateAnswer("academic",q.id,o.toLowerCase())}/>{o}</label>)}</div>:<input className="acw-answer" disabled={busy||locked!=="academic"&&run.claimed_module!==null} value={responses[q.id]??""} onChange={e=>updateAnswer("academic",q.id,e.target.value)} placeholder="Type your answer"/>}</article>)}
        <button type="button" className="acw-primary" disabled={busy||saving||locked!=="academic"||!Object.keys(responses).length} onClick={()=>void finish("academic")}>Complete Academic Challenge</button>{seconds===0&&timeoutFinalizationFailed&&<button type="button" className="acw-secondary" disabled={busy} onClick={()=>{timeoutFinalizationStarted.current=true;void finish("academic",true);}}>Retry timeout finalization</button>}
      </section>}
      {allDone&&<section className="acw-panel acw-report-ready"><span className="acw-kicker">CHALLENGES COMPLETE</span><h3>Both challenges have been submitted</h3><p>Generate the three-part report sequence: saved DNA → Six Dimensions → Academic Challenge.</p><button type="button" className="acw-primary" disabled={busy||saving||reportsGenerated} onClick={async()=>{setBusy(true);setError("");try{const reports=await loadChallengeReports(run!.run_uuid,applicant!.applicant_uuid,run!.dna_report_uuid);if(!reports.some(r=>r.module==="six")||!reports.some(r=>r.module==="academic"))throw new Error("Both separate Challenge reports must be saved before the combined report can open.");await onReportsReady?.(reports,applicant!,pinnedDnaSnapshot);setReportState(reports);setReportsGenerated(true);}catch(e:any){setError(e?.message??"Challenge reports could not be loaded.");}finally{setBusy(false);}}}>{reportsGenerated?"Reports generated":"Generate Six Dimensions and Academic Reports"}</button>{reportState.map(r=><article key={r.report_uuid}><b>{r.module==="six"?"Six Dimensions Report":"Academic Challenge Report"}</b><span>{new Date(r.created_at).toLocaleString()}</span></article>)}</section>}
    </>}
  </div>;
}
