import React from "react";
import type { ChallengeReport } from "../types/ChallengeContract";
import { academicQuestions, sixGamesForGroup } from "../types/ChallengeContract";

const DIMENSIONS = ["Leadership", "Collaboration", "Creativity", "Critical Thinking", "Confidence", "Communication"];

function numericDimensionScores(snapshot: any, dnaSnapshot?: any): {
  dna: Array<{ name: string; score: number }>;
  challenge: Array<{ name: string; score: number }>;
  combined: Array<{ name: string; score: number }>;
} {
  const normalized = dnaSnapshot?.metrics?.normalizedScores;
  const challenge = snapshot?.dimensionScores;
  const dnaKeys: Record<string, string> = {
    Leadership: "Leadership", Collaboration: "Collaboration", Creativity: "Creativity",
    "Critical Thinking": "CriticalThinking", Confidence: "Confidence", Communication: "Communication",
  };
  const challengeKeys: Record<string, string> = {
    Leadership: "leadership", Collaboration: "collaboration", Creativity: "creativity",
    "Critical Thinking": "critical-thinking", Confidence: "confidence", Communication: "communication",
  };
  const valid = (raw: unknown): number | null => {
    if (typeof raw !== "number" && !(typeof raw === "string" && raw.trim() !== "")) return null;
    const score = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(score) && score >= 0 && score <= 100 ? score : null;
  };
  const dna = DIMENSIONS.flatMap(name => {
    const score = valid(normalized?.[dnaKeys[name]]);
    return score === null ? [] : [{ name, score }];
  });
  const challengeScores = DIMENSIONS.flatMap(name => {
    const score = valid(challenge?.[challengeKeys[name]]);
    return score === null ? [] : [{ name, score }];
  });
  const combined = DIMENSIONS.flatMap(name => {
    const d = dna.find(item => item.name === name)?.score;
    const c = challengeScores.find(item => item.name === name)?.score;
    return d === undefined || c === undefined ? [] : [{ name, score: Math.round((d + c) / 2) }];
  });
  return { dna, challenge: challengeScores, combined };
}

function QuestionIllustration({ subject }: { subject: string }) {
  const s = subject.toLowerCase();
  const math = s.includes("math"), science = ["science","physics","biology","chemistry"].some(x=>s.includes(x));
  const language = ["english","hindi","sanskrit"].some(x=>s.includes(x));
  return <div className="acw-question-illustration" aria-hidden="true">
    {math ? <svg viewBox="0 0 220 100"><path d="M25 78 L75 18 L125 78 Z" fill="#dbeafe" stroke="#2563eb" strokeWidth="3"/><circle cx="166" cy="48" r="27" fill="#fef3c7" stroke="#d97706" strokeWidth="3"/><text x="166" y="54" textAnchor="middle" fontSize="15" fill="#92400e">π</text></svg>
    : science ? <svg viewBox="0 0 220 100"><circle cx="55" cy="48" r="22" fill="#fbbf24"/><g stroke="#d97706" strokeWidth="3">{[0,45,90,135,180,225,270,315].map(a=><line key={a} x1={55+Math.cos(a*Math.PI/180)*29} y1={48+Math.sin(a*Math.PI/180)*29} x2={55+Math.cos(a*Math.PI/180)*39} y2={48+Math.sin(a*Math.PI/180)*39}/>)}</g><ellipse cx="151" cy="48" rx="39" ry="15" fill="none" stroke="#2563eb" strokeWidth="2"/><circle cx="151" cy="48" r="13" fill="#60a5fa"/></svg>
    : language ? <svg viewBox="0 0 220 100"><rect x="45" y="12" width="130" height="76" rx="12" fill="#ede9fe" stroke="#7c3aed" strokeWidth="2"/><text x="110" y="67" textAnchor="middle" fontSize="48" fontWeight="700" fill="#5b21b6">{s.includes("hindi")||s.includes("sanskrit")?"अ":"Aa"}</text></svg>
    : <svg viewBox="0 0 220 100"><rect x="48" y="12" width="124" height="76" rx="12" fill="#dcfce7" stroke="#16a34a" strokeWidth="2"/><path d="M75 66 Q110 18 145 66" fill="none" stroke="#15803d" strokeWidth="5"/><circle cx="110" cy="35" r="9" fill="#f59e0b"/></svg>}
  </div>;
}

function SixDimensionRadar({ series }: { series: Array<{ label: string; scores: Array<{ name: string; score: number }>; className: string }> }) {
  const center = 120, radius = 78;
  const complete = series.filter(item => item.scores.length === 6);
  const pointsFor = (scores: Array<{name:string;score:number}>) => scores.map((item,index) => {
    const angle=(-Math.PI/2)+(index*Math.PI*2/6), distance=radius*item.score/100;
    return { ...item, x:center+Math.cos(angle)*distance, y:center+Math.sin(angle)*distance,
      ax:center+Math.cos(angle)*radius, ay:center+Math.sin(angle)*radius };
  });
  const axes = pointsFor(DIMENSIONS.map(name=>({name,score:0})));
  return <div className="acw-radar-wrap">
    <svg viewBox="0 0 240 240" role="img" aria-label={`Combined DNA and Six Dimensions radar: ${complete.map(s=>s.label).join(", ")}`}>
      {[0.25,0.5,0.75,1].map(scale=><polygon key={scale} points={axes.map(p=>`${center+(p.ax-center)*scale},${center+(p.ay-center)*scale}`).join(" ")} className="acw-radar-grid"/>)}
      {axes.map(p=><line key={p.name} x1={center} y1={center} x2={p.ax} y2={p.ay} className="acw-radar-axis"/>)}
      {complete.map(item=>{const pts=pointsFor(item.scores);return <g key={item.label}><polygon points={pts.map(p=>`${p.x},${p.y}`).join(" ")} className={`acw-radar-series ${item.className}`}/>{pts.map(p=><circle key={p.name} cx={p.x} cy={p.y} r="3.5" className={`acw-radar-dot ${item.className}`}/>)}</g>;})}
      {axes.map(p=><text key={p.name} x={center+(p.ax-center)*1.05} y={center+(p.ay-center)*1.05} textAnchor="middle" className="acw-radar-label">{p.name}</text>)}
    </svg>
    <div className="acw-radar-values">{complete.map(item=><span key={item.label}><i className={`acw-radar-legend ${item.className}`}/>{item.label}</span>)}</div>
    {complete.map(item=><section className="acw-radar-score-group" key={`${item.label}-scores`}>
      <h4 className={`acw-radar-score-heading ${item.className}`}>{item.label} Scores</h4>
      <div className="acw-radar-values">{item.scores.map(s=><span key={s.name}>{s.name}: <b>{s.score}/100</b></span>)}</div>
    </section>)}
  </div>;
}

export default function ChallengeReportSection({ report, title, dnaSnapshot }: { report: ChallengeReport; title: string; dnaSnapshot?: any }) {
  const snapshot = report.report_snapshot ?? {};
  if (report.module === "six") {
    const observations = snapshot.dimensionObservations ?? {};
    const feedback = snapshot.learningFeedbackByActivity ?? {};
    const responses = snapshot.responses ?? {};
    const games = sixGamesForGroup(snapshot.classGroup ?? "6-8");
    const scores = numericDimensionScores(snapshot, dnaSnapshot);
    const answeredCount = DIMENSIONS.filter(name => Boolean(responses[name.toLowerCase().replace(/ /g, "-")])).length;
    const constructive = Number(snapshot.constructiveCount ?? 0);
    const developing = Number(snapshot.developingCount ?? 0);
    const practice = Number(snapshot.practiceCount ?? 0);
    const isRubricReport = snapshot.schemaVersion === "six-dimensions-report-v2";
    const scorePercent = Number(snapshot.scorePercent ?? 0);
    const hasChallengeScores = scores.challenge.length === 6;
    const combinedScores = scores.combined;
    return <section className="acw-report-section">
      <div className="acw-report-hero">
        <p className="acw-report-eyebrow">Talent Passport · Six Dimensions</p>
        <h2>{title}</h2>
        <p>Six capability areas explored through real-life situations. The score is a transparent practice indicator from the selected responses, not a pass/fail personality test.</p>
        <div className="acw-report-stats">
          <div className="acw-report-stat"><span>Questions</span><strong>6</strong></div>
          <div className="acw-report-stat"><span>Answered</span><strong>{answeredCount}/6</strong></div>
          <div className="acw-report-stat"><span>{isRubricReport ? "Constructive" : "Assessment style"}</span><strong>{isRubricReport ? constructive : "Reflective"}</strong></div>
          <div className="acw-report-stat"><span>{isRubricReport ? "Practice indicator" : "Report version"}</span><strong>{isRubricReport ? `${scorePercent}%` : report.report_version}</strong></div>
        </div>
        <div className="acw-report-summary">{isRubricReport ? <><span>Developing: {developing}</span><span>Needs practice: {practice}</span><span>Unanswered: {6-answeredCount}</span></> : <span>Legacy qualitative report · no numeric Challenge score was stored</span>}<span>Report version: {report.report_version}</span></div>
        <p className="acw-report-provenance">Linked DNA report: {report.dna_report_uuid}</p>
      </div>
      <div className="acw-report-grid acw-six-dimension-grid">
        {DIMENSIONS.map(dimension => {
          const key=dimension.toLowerCase().replace(/ /g,"-");
          const game=games.find(item=>item.key===key);
          const selected=game?.options.find(option=>option.id===responses[key]);
          const suggested=game?.options.find(option=>option.id==="a");
          const score=scores.challenge.find(item=>item.name===dimension)?.score;
          const dnaScore=scores.dna.find(item=>item.name===dimension)?.score;
          return <article className={`acw-report-pillar acw-six-dimension-card acw-pillar-${key}`} key={dimension}>
            <div className="acw-six-dimension-card__content">
              <h3 className="acw-six-dimension-card__title">{dimension}</h3>
              <p className="acw-pillar-response"><b>Your response:</b> {selected?.label ?? "No response recorded"}</p>
              <p className="acw-pillar-feedback">{observations[dimension] ?? feedback[key] ?? selected?.feedback ?? "Use this situation as a starting point for a supportive conversation."}</p>
              {selected?.id!=="a" && selected && <div className="acw-suggested-response"><b>A constructive approach to practise</b><p>{suggested?.label}</p><small>{suggested?.feedback}</small></div>}
            </div>
            {(score!==undefined || dnaScore!==undefined) && <div className="acw-six-dimension-score">
              {score!==undefined && <div className="acw-six-dimension-score__challenge">
                <div className="acw-six-dimension-score__heading"><span>Challenge indicator</span><strong>{score}<small>/100</small></strong></div>
                <div className="acw-score-bar" role="img" aria-label={`${dimension} Six Dimensions challenge indicator ${score} out of 100`}><span style={{width:`${score}%`}}/></div>
              </div>}
              {dnaScore!==undefined && <div className="acw-six-dimension-score__dna"><span>DNA indicator</span><strong>{dnaScore}/100</strong></div>}
            </div>}
          </article>;
        })}
      </div>
      {hasChallengeScores && <section className="acw-report-graph-card" aria-label="DNA and Six Dimensions combined capability graph">
        <div><span className="acw-report-eyebrow">COMBINED NUMERIC PROFILE</span><h3>DNA + Six Dimensions Profile</h3>
          <p>Challenge scores are calculated from this assessment’s own answers (A = 100, B = 60, C = 20). The combined indicator is the equal-weight average of the linked DNA dimension score and the corresponding Challenge score. This is a learning indicator, not a diagnosis.</p>
        </div>
        <SixDimensionRadar series={[
          {label:"DNA",scores:scores.dna,className:"dna"},
          {label:"Six Dimensions",scores:scores.challenge,className:"challenge"},
          {label:"Combined",scores:combinedScores,className:"combined"},
        ]}/>
      </section>}
      {!hasChallengeScores && <p className="acw-report-note">This saved report predates the V23 scoring rubric. Its original responses and observations are preserved; no historical score has been invented.</p>}
      <p className="acw-report-note">{snapshot.interpretation ?? "Use these observations as conversation starters. They do not establish fixed traits or rank a student's potential."}</p>
    </section>;
  }

  const items = Array.isArray(snapshot.reviewItems) ? snapshot.reviewItems : [];
  const questionBank = academicQuestions(snapshot.classGroup ?? "1-3", snapshot.stream ?? undefined);
  const questionMap = new Map(questionBank.map(question => [question.id, question.prompt]));
  const questionById = new Map(questionBank.map(question => [question.id, question]));
  const total = Number(snapshot.questionCount ?? items.length);
  const correct = Number(snapshot.correctCount ?? 0);
  const unanswered = Number(snapshot.unansweredCount ?? 0);
  const incorrect = Math.max(0, total - correct - unanswered);
  return <section className="acw-report-section">
    <div className="acw-report-hero">
      <p className="acw-report-eyebrow">Talent Passport · Academic Challenge</p>
      <h2>{title}</h2>
      <p>Question-wise learning review, including the submitted response, correct answer and explanation where available.</p>
      <div className="acw-report-stats">
        <div className="acw-report-stat"><span>Questions</span><strong>{total}</strong></div>
        <div className="acw-report-stat"><span>Correct</span><strong>{correct}</strong></div>
        <div className="acw-report-stat"><span>Needs review</span><strong>{incorrect}</strong></div>
        <div className="acw-report-stat"><span>Score</span><strong>{Number(snapshot.scorePercent ?? 0)}%</strong></div>
      </div>
      <div className="acw-report-summary"><span>Unanswered: {unanswered}</span><span>Accuracy: {total ? Math.round(correct / total * 100) : 0}%</span><span>Report version: {report.report_version}</span></div>
      <p className="acw-report-provenance">Linked DNA report: {report.dna_report_uuid}</p>
    </div>
    <div className="acw-report-grid">
      {items.map((item: any, index: number) => {
        const question = questionById.get(item.questionCode);
        return <article className="acw-report-item" key={item.questionCode ?? index}>
          <div className="acw-report-item-heading"><h3>{index + 1}. {item.subject ?? question?.subject ?? "Question"}</h3><span className={item.isCorrect ? "is-correct" : "needs-review"}>{item.isCorrect ? "Correct" : item.isUnanswered ? "Not answered" : "Review"}</span></div>
          <QuestionIllustration subject={item.subject ?? question?.subject ?? "General"}/>
          <p>{item.prompt ?? questionMap.get(item.questionCode) ?? "Question text is not included in this saved report."}</p>
          <p><b>Student's answer:</b> <span className="acw-submitted-answer">{item.submittedAnswer || "Not answered"}</span></p>
          {!item.isCorrect && <p><b>Correct answer:</b> <span className="acw-submitted-answer">{item.correctAnswer ?? "Correct answer was not stored in this report version."}</span></p>}
          <p><b>Explanation:</b> {item.explanation ?? "Review this concept with the student."}</p>
        </article>;
      })}
    </div>
    <p className="acw-report-note">The report supports learning and discussion. It is not intended to label the student.</p>
  </section>;
}
