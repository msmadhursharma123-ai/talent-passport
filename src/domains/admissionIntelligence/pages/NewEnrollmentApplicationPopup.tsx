import React, { useEffect, useRef, useState } from "react";
import "../styles/admissionIntelligence.css";
import ApplicantProfileForm from "../components/ApplicantProfileForm";
import AdmissionQuestionnaireWizard from "../components/AdmissionQuestionnaireWizard";
import ApplicantDNAReport from "../components/ApplicantDNAReport";
import ApplicationHistory from "../components/ApplicationHistory";
import SchoolParentsTeacherMeetingPage from "../../parentTeacherMeeting/pages/SchoolParentsTeacherMeetingPage";
import { buildApplicantDNAReport } from "../engines/ApplicantDNAEngine";
import { createAdmissionApplication } from "../repository/AdmissionApplicationRepository";
import type { AdmissionApplicantInput, AdmissionAnswers, AdmissionHistoryRow, AdmissionReportSnapshot } from "../models/AdmissionModels";
import AdmissionChallengeWorkspace from "../../admissionChallenge/components/AdmissionChallengeWorkspace";
import { loadLatestChallengeHistoryReports } from "../../admissionChallenge/repository/AdmissionChallengeRepository";
import type { ChallengeReport } from "../../admissionChallenge/types/ChallengeContract";
import ChallengeReportSection from "../../admissionChallenge/components/ChallengeReportSection";
import ScholarshipWorkspace from "../../admissionScholarship/components/ScholarshipWorkspace";
import ScholarshipCouponPanel from "../../admissionScholarship/components/ScholarshipCouponPanel";
import ScholarshipFeeReportHistory from "../../admissionScholarship/components/ScholarshipFeeReportHistory";
import "../../admissionScholarship/styles/scholarship.css";
import StudentTrackingTab from "../studentTracking/StudentTrackingTab";
import GeneralEnquiryTab from "../generalEnquiry/components/GeneralEnquiryTab";
import { downloadAdmissionReportPdf } from "../services/AdmissionReportPdfService";

type Tab = "general-enquiry" | "dna" | "challenge" | "scholarship" | "student-tracking" | "ptm" | "history";
type DNAStage = "profile" | "questionnaire" | "report";

function createSubmissionKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0"));
    return `${hex.slice(0,4).join("")}-${hex.slice(4,6).join("")}-${hex.slice(6,8).join("")}-${hex.slice(8,10).join("")}-${hex.slice(10,16).join("")}`;
  }
  throw new Error("This browser does not provide secure random identifiers. Update the browser before submitting.");
}

export default function NewEnrollmentApplicationPopup({ onClose, onLogout, schoolName }: { onClose: () => void; onLogout: () => void; schoolName: string }) {
  const [tab,setTab] = useState<Tab>("dna");
  const [stage,setStage] = useState<DNAStage>("profile");
  const [applicant,setApplicant] = useState<AdmissionApplicantInput | null>(null);
  const [answers,setAnswers] = useState<AdmissionAnswers>({});
  const [report,setReport] = useState<AdmissionReportSnapshot | null>(null);
  const [historyReport,setHistoryReport] = useState<{row:AdmissionHistoryRow;report:AdmissionReportSnapshot;challenges:ChallengeReport[]}|null>(null);
  const [challengeReportViewer,setChallengeReportViewer] = useState<{applicant:{applicant_uuid:string;student_name:string;admission_class:string};dna:AdmissionReportSnapshot;challenges:ChallengeReport[]}|null>(null);
  const [busy,setBusy] = useState(false);
  const [scholarshipBusy,setScholarshipBusy] = useState(false);
  const [historyPdfBusy,setHistoryPdfBusy] = useState(false);
  const [saveError,setSaveError] = useState("");
  const [refreshToken,setRefreshToken] = useState(0);
  const pendingSubmission = useRef<{ payloadKey: string; key: string; report: AdmissionReportSnapshot } | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const historyReportDialogRef = useRef<HTMLDivElement | null>(null);
  const historyReturnFocusRef = useRef<HTMLElement | null>(null);
  const hadHistoryReportRef = useRef(false);
  const historyReportRequestRef = useRef(0);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (historyReport) { if (historyPdfBusy) return; historyReportRequestRef.current += 1; setHistoryReport(null); return; }
        if (challengeReportViewer) { setChallengeReportViewer(null); return; }
        if (!busy && !scholarshipBusy) { historyReportRequestRef.current += 1; onClose(); }
        return;
      }
      if (event.key !== "Tab") return;
      const scope = historyReport || challengeReportViewer ? historyReportDialogRef.current : dialogRef.current;
      if (!scope) return;
      const focusable = Array.from(scope.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      )).filter(element => element.offsetParent !== null);
      if (!focusable.length) { event.preventDefault(); scope.focus(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, busy, scholarshipBusy, historyReport, challengeReportViewer, historyPdfBusy]);

  useEffect(() => {
    if (historyReport || challengeReportViewer) {
      hadHistoryReportRef.current = true;
      const firstControl = historyReportDialogRef.current?.querySelector<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      );
      (firstControl ?? historyReportDialogRef.current)?.focus();
    } else if (hadHistoryReportRef.current) {
      hadHistoryReportRef.current = false;
      historyReturnFocusRef.current?.focus();
      historyReturnFocusRef.current = null;
    }
  }, [historyReport, challengeReportViewer]);

  async function completeQuestionnaire(answers: AdmissionAnswers) {
    if (!applicant || busy) return;
    setBusy(true); setSaveError("");
    try {
      const payloadKey = JSON.stringify({ applicant, answers, schoolName });
      if (!pendingSubmission.current || pendingSubmission.current.payloadKey !== payloadKey) {
        pendingSubmission.current = {
          payloadKey,
          key: createSubmissionKey(),
          report: buildApplicantDNAReport(answers, applicant.parentSelections),
        };
      }
      const pending = pendingSubmission.current;
      await createAdmissionApplication(applicant,answers,pending.report,pending.key);
      setReport(pending.report);
      setStage("report");
      setRefreshToken(value=>value+1);
      pendingSubmission.current = null;
    } catch (error:any) {
      setSaveError(error?.message ?? "The application could not be saved. Your answers remain on this screen; please retry.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadSavedHistoryReportPdf() {
    if (!historyReport || historyPdfBusy) return;
    const content = historyReportDialogRef.current?.querySelector<HTMLElement>(".admission-report-modal-content");
    if (!content) {
      window.alert("The saved report is not ready to download. Please close and reopen it, then try again.");
      return;
    }
    setHistoryPdfBusy(true);
    try {
      await downloadAdmissionReportPdf(content, historyReport.row.student_name);
    } catch (error: any) {
      console.error("ADMISSION REPORT PDF FAILED", error);
      window.alert(error?.message || "Unable to generate the applicant report PDF. Please try again.");
    } finally {
      setHistoryPdfBusy(false);
    }
  }

  function resetNewApplicant() {
    setApplicant(null); setAnswers({}); setReport(null); setStage("profile"); setSaveError(""); pendingSubmission.current = null;
  }

  return <div className="admission-modal-backdrop" role="presentation">
    <div ref={dialogRef} className="admission-modal" role="dialog" aria-modal="true" aria-labelledby="admission-modal-title" tabIndex={-1}>
      <header className="admission-modal-header">
        <div><span className="admission-eyebrow">SCHOOL ADMIN PORTAL</span><h1 id="admission-modal-title">New Enrollment Application</h1><p>Understand the child through a preliminary Talent Passport-style report.</p></div>
        <button type="button" className="admission-icon-button" onClick={()=>{historyReportRequestRef.current += 1;onClose();}} aria-label="Close New Enrollment Application" disabled={busy || scholarshipBusy || historyPdfBusy}>×</button>
      </header>
      <nav className={`admission-tabs ${tab === "student-tracking" ? "admission-tabs--student-tracking" : ""}`} aria-label="Enrollment application sections">
        <button type="button" className={tab==="general-enquiry"?"is-active":""} aria-selected={tab==="general-enquiry"} disabled={busy || scholarshipBusy || historyPdfBusy} onClick={()=>{historyReportRequestRef.current += 1;setTab("general-enquiry");setHistoryReport(null);}}>General Enquiry</button>
        <button type="button" className={tab==="dna"?"is-active":""} aria-selected={tab==="dna"} disabled={busy || scholarshipBusy || historyPdfBusy} onClick={()=>{historyReportRequestRef.current += 1;setTab("dna");setHistoryReport(null);}}>New User DNA</button>
        <button type="button" className={tab==="challenge"?"is-active":""} aria-selected={tab==="challenge"} disabled={busy || scholarshipBusy || historyPdfBusy} onClick={()=>{historyReportRequestRef.current += 1;setTab("challenge");setHistoryReport(null);}}>Student Analysis</button>
        <button type="button" className={tab==="student-tracking"?"is-active":""} aria-selected={tab==="student-tracking"} disabled={busy || scholarshipBusy || historyPdfBusy} onClick={()=>{historyReportRequestRef.current += 1;setTab("student-tracking");setHistoryReport(null);}}>School Tracking</button>
        <button type="button" className={tab==="ptm"?"is-active":""} aria-selected={tab==="ptm"} disabled={busy || scholarshipBusy || historyPdfBusy} onClick={()=>{historyReportRequestRef.current += 1;setTab("ptm");setHistoryReport(null);}}>Parent Teacher Meeting</button>
                <button type="button" className={tab==="scholarship"?"is-active":""} aria-selected={tab==="scholarship"} disabled={busy || scholarshipBusy || historyPdfBusy} onClick={()=>{historyReportRequestRef.current += 1;setTab("scholarship");setHistoryReport(null);}}>Benefits </button>
        <button type="button" className={tab==="history"?"is-active":""} aria-selected={tab==="history"} disabled={busy || scholarshipBusy || historyPdfBusy} onClick={()=>{historyReportRequestRef.current += 1;setTab("history");setHistoryReport(null);}}>Application History</button>
      </nav>
      <main className="admission-modal-content">
        {tab==="general-enquiry" && <GeneralEnquiryTab schoolName={schoolName} />}
        <section hidden={tab!=="dna"}>
          {stage==="profile" && <ApplicantProfileForm initialValue={applicant} onSubmit={value=>{setApplicant(value);setStage("questionnaire");setSaveError("");}} busy={busy}/>}
          {stage==="questionnaire" && applicant && <>
            <div className="admission-flow-toolbar"><span>{applicant.studentName} · Class {applicant.admissionClass}</span></div>
            {saveError && <div className="admission-error" role="alert">{saveError}</div>}
            <AdmissionQuestionnaireWizard
              initialAnswers={answers}
              onAnswersChange={setAnswers}
              onBack={()=>setStage("profile")}
              onComplete={completeQuestionnaire}
              busy={busy}
            />
          </>}
          {stage==="report" && report && applicant && <>
            <div className="admission-flow-toolbar"><button type="button" className="admission-text-button" onClick={resetNewApplicant}>＋ New applicant</button><span>Saved report · Application History</span></div>
            <ApplicantDNAReport report={report} studentName={applicant.studentName} admissionClass={applicant.admissionClass} schoolName={schoolName} language={applicant.parentSelections?.language === "hi" ? "hi" : "en"}/>
          </>}
        </section>
        {tab==="challenge" && <AdmissionChallengeWorkspace onReportsReady={async(challenges,selected,dnaSnapshot)=>{if(!dnaSnapshot)throw new Error("The pinned DNA snapshot for this Challenge run is unavailable.");setChallengeReportViewer({applicant:{applicant_uuid:selected.applicant_uuid,student_name:selected.student_name,admission_class:selected.admission_class},dna:dnaSnapshot as AdmissionReportSnapshot,challenges});}} />}
        {tab==="scholarship" && <ScholarshipWorkspace onBusyChange={setScholarshipBusy} />}
        {tab==="student-tracking" && <StudentTrackingTab onLogout={onLogout} schoolName={schoolName} />}
        {tab==="ptm" && <SchoolParentsTeacherMeetingPage />}
        <ApplicationHistory
          visible={tab==="history" && !historyReport}
          refreshToken={refreshToken}
          onViewReport={(row,saved,trigger)=>{
            historyReturnFocusRef.current = trigger;
            const requestId = ++historyReportRequestRef.current;
            void loadLatestChallengeHistoryReports(row.applicant_uuid).then(challenges=>{
              if (requestId === historyReportRequestRef.current) setHistoryReport({row,report:saved,challenges});
            }).catch(()=>{
              if (requestId === historyReportRequestRef.current) setHistoryReport({row,report:saved,challenges:[]});
            });
          }}
        />
        {tab==="history" && historyReport && <div className="admission-report-modal-backdrop" role="presentation">
          <div
            ref={historyReportDialogRef}
            className="admission-report-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="admission-saved-report-title"
            tabIndex={-1}
          >
            <header className="admission-report-modal-header">
              <div>
                <span className="admission-eyebrow">SAVED APPLICANT REPORT</span>
                <h2 id="admission-saved-report-title">{historyReport.row.student_name} · Class {historyReport.row.admission_class}</h2>
              </div>
              <button
                type="button"
                className="admission-icon-button"
                aria-label="Close saved DNA report and return to Application History"
                onClick={()=>{historyReportRequestRef.current += 1;setHistoryReport(null);}}
                disabled={historyPdfBusy}
              >×</button>
            </header>
            <div className="admission-report-modal-content">
              <ApplicantDNAReport report={historyReport.report} studentName={historyReport.row.student_name} admissionClass={historyReport.row.admission_class} schoolName={schoolName}/>
              {historyReport.challenges.map(challenge=><ChallengeReportSection key={challenge.report_uuid} report={challenge} dnaSnapshot={challenge.dna_snapshot} title={challenge.module==="six"?"Six Dimensions Challenge Report":"Academic Challenge Report"}/>)}
              <ScholarshipCouponPanel key={historyReport.row.applicant_uuid} applicantUuid={historyReport.row.applicant_uuid} exportBusy={historyPdfBusy}/><ScholarshipFeeReportHistory key={historyReport.row.applicant_uuid} applicantUuid={historyReport.row.applicant_uuid}/>
            </div>
            <footer className="admission-report-modal-footer">
              <div className="flex items-center gap-2">
                <button type="button" className="admission-primary" onClick={()=>void downloadSavedHistoryReportPdf()} disabled={historyPdfBusy}>
                  {historyPdfBusy ? "Preparing PDF…" : "Download PDF"}
                </button>
                <button type="button" className="admission-secondary" onClick={()=>{historyReportRequestRef.current += 1;setHistoryReport(null);}} disabled={historyPdfBusy}>Close Report</button>
              </div>
            </footer>
          </div>
        </div>}
      </main>
      {challengeReportViewer && <div className="admission-report-modal-backdrop" role="presentation"><div ref={historyReportDialogRef} className="admission-report-modal" role="dialog" aria-modal="true" aria-labelledby="admission-combined-challenge-title" tabIndex={-1}><header className="admission-report-modal-header"><div><span className="admission-eyebrow">COMBINED TALENT DISCOVERY REPORT</span><h2 id="admission-combined-challenge-title">{challengeReportViewer.applicant.student_name} · Class {challengeReportViewer.applicant.admission_class}</h2></div><button type="button" className="admission-icon-button" aria-label="Close combined reports" onClick={()=>setChallengeReportViewer(null)}>×</button></header><div className="admission-report-modal-content"><section><h2>01 · New User DNA Report</h2><ApplicantDNAReport report={challengeReportViewer.dna} studentName={challengeReportViewer.applicant.student_name} admissionClass={challengeReportViewer.applicant.admission_class} schoolName={schoolName}/></section>{challengeReportViewer.challenges.filter(r=>r.module==="six").map(r=><ChallengeReportSection key={r.report_uuid} report={r} dnaSnapshot={challengeReportViewer.dna} title="02 · Six Dimensions Challenge Report"/>)}{challengeReportViewer.challenges.filter(r=>r.module==="academic").map(r=><ChallengeReportSection key={r.report_uuid} report={r} dnaSnapshot={challengeReportViewer.dna} title="03 · Academic Challenge Report"/>)}<ScholarshipCouponPanel key={challengeReportViewer.applicant.applicant_uuid} applicantUuid={challengeReportViewer.applicant.applicant_uuid}/><ScholarshipFeeReportHistory key={challengeReportViewer.applicant.applicant_uuid} applicantUuid={challengeReportViewer.applicant.applicant_uuid}/></div><footer className="admission-report-modal-footer"><button type="button" className="admission-secondary" onClick={()=>setChallengeReportViewer(null)}>Close Reports</button></footer></div></div>}
      <footer className="admission-modal-footer"><span>Applicant records are separate from enrolled-student Talent Passports.</span><button type="button" className="admission-secondary" onClick={()=>{historyReportRequestRef.current += 1;onClose();}} disabled={busy || scholarshipBusy || historyPdfBusy}>Close</button></footer>
    </div>
  </div>;
}
