import React from "react";
import type { AdmissionReportSnapshot } from "../models/AdmissionModels";

const statusLabel: Record<string,string> = {
  available: "Preliminary",
  "not-measured": "Not yet measured",
  "not-configured": "Not configured",
  withheld: "Withheld",
};

export default function ApplicantDNAReport({
  report, studentName, admissionClass, onClose,
}: {
  report: AdmissionReportSnapshot;
  studentName: string;
  admissionClass: string;
  onClose?: () => void;
}) {
  const core = ["Leadership","Collaboration","Creativity","CriticalThinking","Confidence","Communication"];
  const extra = ["Resilience","Entrepreneurship"];
  const growthDetails = report.sections.find(section => section.id === 4)?.details ?? [];
  const sectionCard = "rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4 sm:rounded-[20px] lg:p-5";
  const eyebrow = "text-[10px] font-black uppercase tracking-[0.2em] text-orange-500 sm:text-xs";
  const heading = "mt-2 text-lg font-black text-[#07142D] sm:text-xl";
  const body = "mt-1 text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs sm:leading-5";
  return (
    <div className="mx-auto max-w-[1200px] space-y-3 text-[#07142D]">
      <section className="relative overflow-hidden rounded-[18px] border border-slate-200 bg-gradient-to-br from-white via-white to-[#F7F9FF] shadow-sm sm:rounded-[20px] lg:rounded-[22px]">
        <div className="pointer-events-none absolute -right-20 -top-28 h-[300px] w-[300px] rounded-full bg-orange-50/80" />
        <div className="pointer-events-none absolute right-[17%] -top-24 hidden h-[170px] w-[170px] rounded-full bg-orange-50/40 sm:block" />
        <div className="pointer-events-none absolute -bottom-36 right-[13%] h-[250px] w-[250px] rounded-full bg-indigo-50/70" />
        <div className="relative z-10 px-3.5 py-3.5 sm:px-5 sm:py-4 lg:px-6 lg:py-5">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0 max-w-3xl">
              <p className={eyebrow}>New User DNA · Preliminary Applicant Profile</p>
              <h1 className="mt-3 text-[24px] font-black leading-[1.08] tracking-tight text-[#07142D] sm:text-[28px] lg:text-[34px]">{studentName || "Applicant"}'s Talent Discovery</h1>
              <p className="mt-3 text-sm font-bold text-slate-500">Class {admissionClass}</p>
              <p className={body}>This is a {report.evidenceLabel.toLowerCase()}, not an enrolled-student evidence-verified Talent Passport.</p>
            </div>
            <div className="w-full rounded-2xl bg-orange-500 p-4 text-white shadow-sm sm:w-auto sm:min-w-[220px] lg:min-w-[235px]">
              <div className="flex items-center justify-between gap-5 sm:block sm:text-center">
                <div><p className="text-[10px] font-black uppercase tracking-[0.16em] text-orange-100">Preliminary Talent DNA</p><div className="mt-2 flex items-end gap-1 sm:justify-center"><span className="text-3xl font-black leading-none sm:text-4xl">{report.metrics.dnaIndex}</span><span className="pb-1 text-xs font-bold text-orange-100">/100</span></div></div>
                <div className="rounded-xl bg-white/15 px-3 py-2 text-right sm:mt-3 sm:text-center"><p className="text-[9px] font-black uppercase tracking-wider text-orange-100">Profile type</p><p className="mt-1 text-sm font-black">{report.evidenceLabel.replace(" preliminary profile", "")}</p></div>
              </div>
            </div>
          </div>
          <div className="mt-3.5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-blue-100 bg-blue-50/70 p-3.5 sm:p-4"><p className="text-[9px] font-black uppercase tracking-wider text-blue-700 sm:text-[10px]">Response Consistency</p><p className="mt-2 text-2xl font-black text-[#07142D] sm:text-3xl">{report.metrics.reliability}%</p><p className="mt-1 text-[10px] font-semibold text-blue-600">Questionnaire consistency indicator</p></div>
            <div className="rounded-2xl border border-purple-100 bg-purple-50/70 p-3.5 sm:p-4"><p className="text-[9px] font-black uppercase tracking-wider text-purple-700 sm:text-[10px]">Participation Signal</p><p className="mt-2 text-2xl font-black text-[#07142D] sm:text-3xl">{report.metrics.participationIndex}%</p><p className="mt-1 text-[10px] font-semibold text-purple-600">Respondent-reported participation category</p></div>
            <div className="rounded-2xl border border-green-100 bg-green-50/70 p-3.5 sm:p-4"><p className="text-[9px] font-black uppercase tracking-wider text-green-700 sm:text-[10px]">Strongest Signal</p><p className="mt-2 break-words text-base font-black leading-5 text-[#07142D] sm:text-lg">{report.metrics.strengths[0] || "—"}</p><p className="mt-1 text-[10px] font-semibold text-green-600">Highest questionnaire-derived dimension</p></div>
            <div className="rounded-2xl border border-orange-100 bg-orange-50/70 p-3.5 sm:p-4"><p className="text-[9px] font-black uppercase tracking-wider text-orange-700 sm:text-[10px]">Evidence Status</p><p className="mt-2 text-base font-black text-[#07142D] sm:text-lg">Preliminary</p><p className="mt-1 text-[10px] font-semibold text-orange-600">Requires validation after enrolment</p></div>
          </div>
        </div>
      </section>

      <section className={sectionCard}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className={eyebrow}>Talent DNA Intelligence</p><h2 className={heading}>Current Talent DNA Signals</h2><p className={body}>The six core capabilities are highlighted below. The same eight-dimension questionnaire scoring contract is retained internally.</p></div><div className="w-fit rounded-full bg-slate-100 px-4 py-2 text-[10px] font-black uppercase tracking-wider text-slate-600">6 Core Dimensions</div></div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {core.map((name,index)=>{const value=report.metrics.normalizedScores[name]??0;const colors=["#2563EB","#16A34A","#D97706","#7C3AED","#EA580C","#0D9488"];return <article key={name} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 sm:p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-black text-[#07142D]">{name==="CriticalThinking"?"Critical Thinking":name}</p><p className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Respondent-reported DNA signal</p></div><span className="text-xl font-black text-[#07142D]">{value}</span></div><div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-200"><div style={{width:`${value}%`,background:colors[index]}} className="h-full rounded-full"/></div><div className="mt-2 flex items-center justify-between text-[10px] font-bold text-slate-400"><span>0</span><span>100</span></div></article>;})}
        </div>
        <div className="mt-4 rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5"><p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Additional original scoring dimensions</p><div className="mt-2 grid gap-2 sm:grid-cols-2">{extra.map(name=><div key={name} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2"><span className="text-sm font-bold text-slate-600">{name}</span><strong className="text-lg font-black text-[#07142D]">{report.metrics.normalizedScores[name]??0}/100</strong></div>)}</div></div>
      </section>

      <div className="grid gap-2.5 lg:grid-cols-2 lg:gap-3">
        <section className={sectionCard}><p className="text-[10px] font-black uppercase tracking-[0.2em] text-green-600">Strength Intelligence</p><h2 className={heading}>Top Strength Signals</h2><p className={body}>Highest questionnaire-derived signals. They are starting points for counselling, not verified strengths.</p><div className="mt-3 space-y-2.5">{report.metrics.strengths.map((name,index)=><div key={name} className="flex items-center justify-between gap-4 rounded-2xl border border-green-100 bg-green-50/60 p-3.5"><div className="flex min-w-0 items-center gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-sm font-black text-green-700 shadow-sm">{index+1}</div><p className="truncate text-sm font-black text-[#07142D]">{name}</p></div><strong className="text-xl font-black text-green-700">{report.metrics.normalizedScores[name]}/100</strong></div>)}</div></section>
        <section className={sectionCard}><p className="text-[10px] font-black uppercase tracking-[0.2em] text-orange-500">Growth Intelligence</p><h2 className={heading}>Parent-Identified Development Areas</h2><p className={body}>Areas the parent selected for future development. These are priorities, not diagnosed weaknesses.</p><div className="mt-3 space-y-2.5">{growthDetails.map((detail,index)=><div key={index} className="rounded-2xl border border-orange-100 bg-orange-50/60 p-3.5 text-sm font-bold text-[#07142D]">{detail}</div>)}</div></section>
      </div>

      <section className={sectionCard}>
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-600">Talent Passport Intelligence · 15 Sections</p>
        <h2 className={heading}>Applicant Growth & Counselling Intelligence</h2>
        <p className={body}>Each section has its own evidence status. Unmeasured or unsupported comparisons are explicitly withheld rather than estimated.</p>
        <div className="mt-3 grid gap-2.5 lg:grid-cols-2 lg:gap-3">
          {report.sections.map(section=><article key={section.id} className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4 sm:rounded-[20px]">
            <div className="flex items-center justify-between gap-3"><p className="text-[10px] font-black uppercase tracking-[0.18em] text-orange-500">{String(section.id).padStart(2,"0")} / 15</p><span className="rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-black text-slate-600">{statusLabel[section.status]}</span></div>
            <h3 className="mt-2 text-base font-black text-[#07142D]">{section.title}</h3>
            <p className={body}>{section.summary}</p>
            {section.details.length>0&&<ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">{section.details.map((detail,index)=><li key={index} className="flex gap-2 text-[11px] font-medium leading-5 text-slate-600"><span className="text-orange-500">•</span><span>{detail}</span></li>)}</ul>}
          </article>)}
        </div>
      </section>
      <footer className="flex flex-col gap-2 px-1 py-3 text-[10px] font-medium text-slate-400 sm:flex-row sm:items-center sm:justify-between"><span>Questionnaire {report.questionnaireVersion} · Calculation {report.scoringEngineVersion} · Report {report.schemaVersion}</span>{onClose&&<button type="button" onClick={onClose} className="w-fit rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-black text-slate-600">Close Report</button>}</footer>
    </div>
  );
}
