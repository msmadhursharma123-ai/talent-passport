import React from "react";
import "./admissionTabHero.css";

type AdmissionTabHeroProps = {
  kicker: string;
  title: string;
  accent: string;
  subtitle: string;
  action?: React.ReactNode;
  badge?: React.ReactNode;
};

export default function AdmissionTabHero({ kicker, title, accent, subtitle, action, badge }: AdmissionTabHeroProps) {
  return (
    <header className={`admission-tab-hero${action ? " admission-tab-hero--has-action" : ""}`}>
      <div className="admission-tab-hero-glow admission-tab-hero-glow--warm" />
      <div className="admission-tab-hero-glow admission-tab-hero-glow--green" />
      <div className="admission-tab-hero-copy">
        <div className="admission-tab-hero-kicker-row"><span className="admission-tab-hero-kicker"><i />{kicker}</span>{badge ? <span className="admission-tab-hero-badge">{badge}</span> : null}</div>
        <h2>{title} <em>{accent}</em></h2>
        <p>{subtitle}</p>
      </div>
      <div className="admission-tab-hero-visual" aria-hidden="true">
        <span className="admission-tab-hero-orbit admission-tab-hero-orbit--outer" />
        <span className="admission-tab-hero-orbit admission-tab-hero-orbit--inner" />
        <span className="admission-tab-hero-orbit-dot admission-tab-hero-orbit-dot--red" />
        <span className="admission-tab-hero-orbit-dot admission-tab-hero-orbit-dot--green" />
        <div className="admission-tab-hero-core"><span>TP</span><b>Student<br />insight</b><small>EVERY LEARNER MATTERS</small></div>
        <div className="admission-tab-hero-float admission-tab-hero-float--top"><span>✓</span><div><b>Student profile</b><small>Individual view</small></div></div>
        <div className="admission-tab-hero-float admission-tab-hero-float--bottom"><span>↗</span><div><b>Growth insight</b><small>Thoughtful follow-up</small></div></div>
      </div>
      {action ? <div className="admission-tab-hero-action">{action}</div> : null}
    </header>
  );
}
