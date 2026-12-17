import React, { useState } from "react";

type TrackingItem = { id: string; title: string; summary: string; detail: string; tag: string };

const conventionalItems: TrackingItem[] = [
  { id: "syllabus", title: "Syllabus completion", summary: "What portion of the planned syllabus has been covered?", detail: "A useful measure of curriculum coverage, but completion alone cannot confirm whether students understood the lesson or can apply the concept.", tag: "Coverage" },
  { id: "homework", title: "Daily homework checking", summary: "Was assigned practice completed and reviewed?", detail: "Homework review can show practice and completion. It does not, by itself, reveal every student's understanding or whether a doubt remains unresolved.", tag: "Practice" },
  { id: "revision", title: "Revision activity", summary: "Were revision sessions and recap activities conducted?", detail: "Revision records show that reinforcement was planned or delivered. Student-level learning evidence is needed to understand its impact.", tag: "Reinforcement" },
  { id: "exams", title: "Unit tests and exam marks", summary: "How did students perform in periodic assessments?", detail: "Assessment results are important outcome measures, but they may reveal a learning gap only after the teaching and assessment cycle has progressed.", tag: "Assessment" },
];

const talentItems: TrackingItem[] = [
  { id: "health", title: "Class Health %", summary: "A consolidated view of lesson health across published lessons.", detail: "The School Overview defines Class Health % from the average lesson-health evidence for the selected classroom and period. It helps school leaders review the overall health of classroom learning activity.", tag: "Classroom signal" },
  { id: "doubt", title: "Doubt %", summary: "How much doubt signal is present in student feedback?", detail: "The School Overview calculates the doubt signal from partial-understanding and did-not-understand observations against eligible observations. It helps identify where students are signalling difficulty.", tag: "Learning gap" },
  { id: "closure", title: "Doubt Closure %", summary: "How effectively are raised doubts being resolved?", detail: "The School Overview compares resolved doubts with doubts raised in the selected classroom and period. When doubt information is unavailable, the metric must remain unavailable rather than being presented as zero.", tag: "Follow-through" },
  { id: "understanding", title: "Student Understanding %", summary: "How many eligible learning observations show complete understanding?", detail: "The School Overview uses complete-understanding observations against eligible observations. It gives school leaders a direct learning signal rather than relying only on syllabus or assessment completion.", tag: "Learning outcome" },
];

function ExpandableColumn({ side, title, subtitle, items, expanded, onToggle }: {
  side: "conventional" | "talent";
  title: string;
  subtitle: string;
  items: TrackingItem[];
  expanded: string | null;
  onToggle: (id: string) => void;
}) {
  return (
    <section className={`st-teacher-track-column st-teacher-track-column--${side}`} aria-label={title}>
      <header className="st-teacher-track-column-head">
        <span className="st-teacher-track-overline">{side === "talent" ? "TALENT PASSPORT APPROACH" : "COMMON SCHOOL MONITORING"}</span>
        <h4>{title}</h4>
        <p>{subtitle}</p>
      </header>
      <div className="st-teacher-track-items">
        {items.map((item, index) => {
          const isOpen = expanded === item.id;
          const panelId = `st-teacher-track-detail-${item.id}`;
          return (
            <article className={`st-teacher-track-item${isOpen ? " is-expanded" : ""}`} key={item.id}>
              <button type="button" className="st-teacher-track-trigger" aria-expanded={isOpen} aria-controls={panelId} onClick={() => onToggle(item.id)}>
                <span className="st-teacher-track-index">{String(index + 1).padStart(2, "0")}</span>
                <span className="st-teacher-track-trigger-copy"><small>{item.tag}</small><strong>{item.title}</strong><span>{item.summary}</span></span>
                <span className="st-teacher-track-toggle" aria-hidden="true">{isOpen ? "−" : "+"}</span>
              </button>
              <div className="st-teacher-track-expand" id={panelId} aria-hidden={!isOpen}>
                <div className="st-teacher-track-expand-inner"><p>{item.detail}</p></div>
              </div>
            </article>
          );
        })}
      </div>
      <div className="st-teacher-track-column-foot">{side === "talent" ? "Daily classroom evidence · School Overview metric definitions" : "Activity and coverage indicators"}</div>
    </section>
  );
}

export default function StudentTrackingTeacherTrackingShowcase() {
  const [expanded, setExpanded] = useState<string | null>("health");
  const toggle = (id: string) => setExpanded(current => current === id ? null : id);
  return (
    <section className="st-teacher-track-section" aria-labelledby="st-teacher-track-title">
      <div className="st-teacher-track-intro">
        <span className="st-eyebrow">HOW WE TRACK OUR TEACHERS</span>
        <h2 id="st-teacher-track-title">We look beyond what gets completed. <em>We look at what students understand.</em></h2>
        <p>We don't evaluate teaching through syllabus completion, homework checking, revision or test marks alone. We also examine daily classroom learning signals and whether student doubts are being closed.</p>
      </div>
      <div className="st-teacher-track-stage">
        <div className="st-teacher-track-stage-label"><span>EXPLORE THE DIFFERENCE</span><span>Tap any item to expand its explanation</span></div>
        <div className="st-teacher-track-columns">
          <ExpandableColumn side="conventional" title="Conventional monitoring" subtitle="Tracks teaching activities and assessment checkpoints." items={conventionalItems} expanded={expanded} onToggle={toggle}/>
          <div className="st-teacher-track-bridge" aria-hidden="true"><span>THE<br/>SHIFT</span><i>→</i></div>
          <ExpandableColumn side="talent" title="Our approach" subtitle="Tracks classroom health and evidence of student understanding." items={talentItems} expanded={expanded} onToggle={toggle}/>
        </div>
      </div>
      <p className="st-teacher-track-note">The four measures on the right use the same metric meanings as School Admin Portal → School Overview. This counselling showcase explains the measures; it does not display live school or teacher records.</p>
    </section>
  );
}
