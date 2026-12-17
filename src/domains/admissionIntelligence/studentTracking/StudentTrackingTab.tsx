import React, { useEffect, useMemo, useRef, useState } from "react";
import { traditionalJourney, talentPassportJourney } from "./data/studentTrackingJourney";
import { studentPortalScreenshots } from "./data/studentPortalScreenshots";
import type { JourneyCheckpoint } from "./types/studentTracking.types";
import Loop1InteractiveDemo from "./components/Loop1InteractiveDemo";
import StudentTrackingLearningIntelligenceView from "./components/StudentTrackingLearningIntelligenceView";
import StudentTrackingProgressTrackerView from "./components/StudentTrackingProgressTrackerView";
import StudentTrackingTeacherTrackingShowcase from "./components/StudentTrackingTeacherTrackingShowcase";
import SchoolTrackingOverviewTable from "./components/SchoolTrackingOverviewTable";
import "./styles/studentTrackingTeacherTrackingV14.css";
import "./styles/studentTrackingShowcaseV11.css";
import "./styles/studentTracking.css";

type StudentTrackingTabProps = { onLogout: () => void; schoolName: string };
type LiveDemoPanelProps = { onLogout: () => void };
type RoadKind = "traditional" | "talent";

function JourneyRoad({ kind, checkpoints }: { kind: RoadKind; checkpoints: JourneyCheckpoint[] }) {
  const [revealed, setRevealed] = useState(1);
  const activeCheckpointRef = useRef<HTMLElement | null>(null);
  const roadwayRef = useRef<HTMLDivElement | null>(null);
  const previousRevealedRef = useRef(revealed);
  const [roadGeometry, setRoadGeometry] = useState<{ height: number; centers: number[] }>({
    height: 120,
    centers: [],
  });
  const isTalent = kind === "talent";
  const progress = Math.round((revealed / checkpoints.length) * 100);
  const revealNext = () => setRevealed(value => Math.min(checkpoints.length, value + 1));

  // Measure the actual rendered checkpoint rows. Card wrapping, optional tags,
  // zoom and responsive breakpoints can all change their heights; the SVG road
  // must follow the measured marker centers rather than assuming 120px rows.
  useEffect(() => {
    const roadway = roadwayRef.current;
    if (!roadway) return;

    const measureRoad = () => {
      const roadwayRect = roadway.getBoundingClientRect();
      const markers = Array.from(roadway.querySelectorAll<HTMLElement>(".st-checkpoint-dot"));
      // Read the visible marker centres, not the row centres. Centre-positioned
      // cards intentionally place their numbered marker near the top of the card.
      // The SVG is now anchored at top:0, so these coordinates share one origin.
      const centers = markers.map(marker => {
        const markerRect = marker.getBoundingClientRect();
        return markerRect.top + markerRect.height / 2 - roadwayRect.top;
      });
      const height = Math.max(120, roadway.scrollHeight);
      setRoadGeometry(previous => {
        const sameCenters = previous.centers.length === centers.length
          && previous.centers.every((value, index) => Math.abs(value - centers[index]) < 0.5);
        return sameCenters && Math.abs(previous.height - height) < 0.5
          ? previous
          : { height, centers };
      });
    };

    measureRoad();
    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(measureRoad)
      : null;
    observer?.observe(roadway);
    roadway.querySelectorAll<HTMLElement>(".st-checkpoint, .st-checkpoint-dot, .st-checkpoint-card").forEach(node => observer?.observe(node));
    window.addEventListener("resize", measureRoad);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measureRoad);
    };
  }, [revealed, checkpoints.length]);

  const roadHeight = Math.max(120, roadGeometry.height);
  // Do not draw a guessed/fixed-cadence path while a newly revealed marker
  // is waiting for its measured DOM position.
  const markerCenters = roadGeometry.centers.length === revealed
    ? roadGeometry.centers
    : [];

  // Guide the counselor and parent to the newly revealed checkpoint.
  // Only forward reveals scroll; initial render and restart stay in place.
  useEffect(() => {
    if (revealed > previousRevealedRef.current) {
      const reduceMotion = typeof window !== "undefined"
        && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      activeCheckpointRef.current?.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "center",
        inline: "nearest",
      });
    }
    previousRevealedRef.current = revealed;
  }, [revealed]);
  return <section className={`st-road-panel ${isTalent ? "st-road-panel--talent" : "st-road-panel--traditional"}`}>
    <div className="st-road-heading">
      <div><span className="st-eyebrow">{isTalent ? "THE TALENT PASSPORT WAY" : "THE CONVENTIONAL JOURNEY"}</span><h3>{isTalent ? "A learning journey with daily visibility" : "A journey where gaps can stay hidden"}</h3><p>{isTalent ? "Follow how daily feedback can create a timely understanding signal for the teacher." : "Follow what can happen when understanding is not checked in a structured daily loop."}</p></div>
      <div className="st-road-count"><strong>{revealed}<span>/{checkpoints.length}</span></strong><small>steps revealed</small></div>
    </div>
    <div className="st-progress-track"><span style={{ width: `${progress}%` }} /></div>
    <div ref={roadwayRef} className={`st-roadway ${isTalent ? "is-green" : "is-red"}`}>
      <svg className="st-road-curve" style={{ height: `${roadHeight}px` }} viewBox={`0 0 1000 ${roadHeight}`} preserveAspectRatio="none" aria-hidden="true">
        {(() => {
          const path = Array.from({ length: Math.max(0, markerCenters.length - 1) }, (_, index) => {
            const y1 = markerCenters[index];
            const y2 = markerCenters[index + 1];
            const bend = index % 2 === 0 ? 245 : 755;
            return index === 0
              ? `M 500 ${y1} C 500 ${y1 + (y2-y1)*0.25}, ${bend} ${y1 + (y2-y1)*0.25}, ${bend} ${y1 + (y2-y1)*0.5} C ${bend} ${y1 + (y2-y1)*0.75}, 500 ${y2 - (y2-y1)*0.25}, 500 ${y2}`
              : `C 500 ${y1 + (y2-y1)*0.25}, ${bend} ${y1 + (y2-y1)*0.25}, ${bend} ${y1 + (y2-y1)*0.5} C ${bend} ${y1 + (y2-y1)*0.75}, 500 ${y2 - (y2-y1)*0.25}, 500 ${y2}`;
          }).join(" ");
          return <><path className="st-road-curve-edge" d={path}/><path className="st-road-curve-surface" d={path}/><path className="st-road-curve-dash" d={path}/></>;
        })()}
      </svg>
      {checkpoints.slice(0, revealed).map((point, index) => {
        const position = index % 3 === 0 ? "left" : index % 3 === 1 ? "center" : "right";
        const active = index === revealed - 1;
        return <article
          ref={active ? activeCheckpointRef : undefined}
          className={`st-checkpoint st-checkpoint--${position} ${active ? "is-current" : "is-past"}`}
          key={point.id}
          aria-current={active ? "step" : undefined}
        >
          <button type="button" className={`st-checkpoint-dot st-dot--${isTalent ? "green" : "red"}`} onClick={revealNext} disabled={revealed >= checkpoints.length || !active} aria-label={`Step ${point.id}: ${point.title}. ${active && revealed < checkpoints.length ? "Reveal next step" : active ? "Journey complete" : "Already revealed"}`}>
            {revealed >= point.id ? <span>{point.id}</span> : null}
          </button>
          <div className={`st-checkpoint-card st-tone--${point.tone || "blue"}`}>
            <div className="st-card-topline"><span>{String(point.id).padStart(2, "0")}</span><span>{active ? "CURRENT STEP" : "REVEALED"}</span></div>
            <h4>{point.title}</h4><p>{point.description}</p>
            {point.tag && <span className="st-tag">{point.tag}</span>}
          </div>
        </article>;
      })}
      {revealed < checkpoints.length && <div className="st-road-next"><span className="st-road-next-dot"/><button type="button" onClick={revealNext}>Reveal next step <b>→</b></button></div>}
      {revealed === checkpoints.length && <div className="st-road-complete"><span>✓</span><div><strong>Journey revealed</strong><small>You've reached the final checkpoint.</small></div></div>}
    </div>
    <div className="st-road-footer"><span>{isTalent ? "Green route · feedback and follow-up visibility" : "Red route · possible blind spots and delayed discovery"}</span><button type="button" onClick={() => setRevealed(1)}>↺ Restart journey</button></div>
  </section>;
}

type ScreenshotSlotProps = { fileName: string; title: string; large?: boolean };

/**
 * Loads a counselor-approved screenshot from the public placeholder directory.
 * If the counselor has not added the image yet (or the filename is incorrect),
 * show a deliberate placeholder instead of a broken-image icon.
 */
function ScreenshotSlot({ fileName, title, large = false }: ScreenshotSlotProps) {
  const [failed, setFailed] = useState(false);
  const src = `/student-tracking-screenshots/${fileName}`;

  if (failed) {
    return (
      <div
        className={large ? "st-lightbox-placeholder" : "st-gallery-placeholder"}
        role="img"
        aria-label={`${title} screenshot placeholder. Add ${fileName} to public/student-tracking-screenshots.`}
      >
        <span className="st-gallery-image-icon" aria-hidden="true">▧</span>
        <b>{title}</b>
        <small>{fileName}</small>
        <em>Add the approved screenshot to public/student-tracking-screenshots/</em>
      </div>
    );
  }

  return (
    <img
      className={`st-gallery-real-image${large ? " st-gallery-real-image--large" : ""}`}
      src={src}
      alt={title}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function ScreenshotGallery() {
  const [active, setActive] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const activeItem = active === null ? null : studentPortalScreenshots[active];
  useEffect(() => {
    if (active === null) {
      returnFocusRef.current?.focus();
      returnFocusRef.current = null;
      return;
    }
    if (!returnFocusRef.current) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    const dialog = dialogRef.current;
    const getFocusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ) ?? []).filter(element => element.offsetParent !== null);
    getFocusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation(); setActive(null); return;
      }
      if (event.key === "ArrowRight") { event.preventDefault(); event.stopPropagation(); setActive(value => value === null ? null : (value + 1) % studentPortalScreenshots.length); return; }
      if (event.key === "ArrowLeft") { event.preventDefault(); event.stopPropagation(); setActive(value => value === null ? null : (value - 1 + studentPortalScreenshots.length) % studentPortalScreenshots.length); return; }
      if (event.key === "Tab") {
        const focusable = getFocusable();
        if (!focusable.length) { event.preventDefault(); event.stopPropagation(); dialog?.focus(); return; }
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); event.stopPropagation(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); event.stopPropagation(); first.focus(); }
        else event.stopPropagation();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [active]);
  return <section className="st-gallery-section"><div className="st-section-heading"><div><span className="st-eyebrow">REAL PRODUCT · STUDENT PORTAL</span><h3>See the experience students actually use</h3><p>These six slots are ready for your approved screenshots. Add the image files using the exact names shown below; no sample or generated screenshots are used as product evidence.</p></div><span className="st-gallery-count">{studentPortalScreenshots.length} IMAGE SLOTS</span></div><div className="st-gallery-grid">{studentPortalScreenshots.map((item,index) => <button type="button" className="st-gallery-card" key={item.id} onClick={() => setActive(index)}><div className="st-gallery-image"><ScreenshotSlot fileName={item.fileName} title={item.title}/><span className="st-gallery-zoom">↗</span></div><div className="st-gallery-copy"><span>SCREEN {String(index + 1).padStart(2,"0")}</span><b>{item.title}</b><p>{item.caption}</p></div></button>)}</div>{activeItem && <div ref={dialogRef} tabIndex={-1} className="st-lightbox" role="dialog" aria-modal="true" aria-label={`${activeItem.title} screenshot viewer`} onMouseDown={event => { if (event.target === event.currentTarget) setActive(null); }}><button type="button" className="st-lightbox-close" onClick={() => setActive(null)} aria-label="Close screenshot viewer">×</button><button type="button" className="st-lightbox-arrow st-lightbox-prev" onClick={() => setActive(value => value === null ? null : (value - 1 + studentPortalScreenshots.length) % studentPortalScreenshots.length)} aria-label="Previous screenshot">‹</button><div className="st-lightbox-content"><span>SCREEN {String(active! + 1).padStart(2,"0")} / 0{studentPortalScreenshots.length}</span><h4>{activeItem.title}</h4><div className="st-lightbox-image-frame"><ScreenshotSlot key={activeItem.fileName} fileName={activeItem.fileName} title={activeItem.title} large/></div><p>{activeItem.caption}</p></div><button type="button" className="st-lightbox-arrow st-lightbox-next" onClick={() => setActive(value => value === null ? null : (value + 1) % studentPortalScreenshots.length)} aria-label="Next screenshot">›</button></div>}</section>;
}

function LiveDemoPanel({ onLogout }: LiveDemoPanelProps) {
  const [confirm, setConfirm] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!confirm) {
      returnFocusRef.current?.focus();
      returnFocusRef.current = null;
      return;
    }
    if (!returnFocusRef.current) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    const dialog = dialogRef.current;
    const getFocusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ) ?? []).filter(element => element.offsetParent !== null);
    getFocusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setConfirm(false); return; }
      if (event.key === "Tab") {
        const focusable = getFocusable();
        if (!focusable.length) { event.preventDefault(); event.stopPropagation(); dialog?.focus(); return; }
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); event.stopPropagation(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); event.stopPropagation(); first.focus(); }
        else event.stopPropagation();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [confirm]);
  return <section className="st-live-panel"><div className="st-live-art"><div className="st-live-orbit st-orbit-one"/><div className="st-live-orbit st-orbit-two"/><span className="st-live-cap">LIVE PRODUCT WALKTHROUGH</span><div className="st-live-icon">↗</div><h3>Let's deep dive into the real experience.</h3><p>Move from this presentation to the actual Student Portal, then explore the school view with a demo principal account.</p><button type="button" onClick={() => setConfirm(true)}>Start live demo <span>→</span></button></div><div className="st-live-steps"><div className="st-live-step"><span>01</span><div><b>Open the demo student account</b><p>Sign in with your demo student credentials and explore the real student experience.</p></div></div><div className="st-live-step"><span>02</span><div><b>Review the student journey</b><p>Show the daily lecture feedback, short learning check and the relevant student portal areas.</p></div></div><div className="st-live-step"><span>03</span><div><b>Switch to the demo principal account</b><p>Log out of the student account and sign in with the demo school-admin account to show the teacher / school view.</p></div></div><div className="st-live-step"><span>04</span><div><b>Return to your school-admin account</b><p>After the walkthrough, log out and sign back in to the actual school-admin account.</p></div></div><div className="st-live-warning"><b>Before you continue</b><p>This action ends the current school-admin session. Keep demo credentials ready. Credentials are never stored in this presentation.</p></div></div>{confirm && <div className="st-confirm-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setConfirm(false); }}><div ref={dialogRef} tabIndex={-1} className="st-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="st-confirm-title"><span className="st-confirm-icon">↗</span><h4 id="st-confirm-title">Leave the current school-admin session?</h4><p>You'll be returned to the login screen. Sign in to the demo student account first, then switch to the demo principal account for the school view.</p><div><button type="button" className="st-confirm-cancel" onClick={() => setConfirm(false)}>Stay here</button><button type="button" className="st-confirm-go" onClick={onLogout}>Continue to login <span>→</span></button></div></div></div>}</section>;
}

export default function StudentTrackingTab({ onLogout, schoolName }: StudentTrackingTabProps) {
  const [activeSection, setActiveSection] = useState("journey");
  const sections = useMemo(() => [{id:"journey",label:"The two journeys"},{id:"loop1",label:"Daily lesson experience"},{id:"learning",label:"Learning Intelligence"},{id:"progress",label:"My progress tracker"},{id:"screenshots",label:"Student Portal"},{id:"live",label:"Live demo"}], []);
  const goTo = (id: string) => { setActiveSection(id); const reduceMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches; document.getElementById(`st-section-${id}`)?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" }); };
  return <div className="st-shell">
    <header className="st-hero"><div className="st-hero-glow st-glow-a"/><div className="st-hero-glow st-glow-b"/><div className="st-hero-content"><span className="st-hero-kicker"><i/> YOUR SCHOOL · EVERY STUDENT MATTERS</span><h2>{schoolName.trim() || "Your school"} <em>tracks the student like no other school does.</em></h2><p>Track students with 100% doubt visibility.</p><div className="st-hero-actions"><button type="button" onClick={() => goTo("journey")}>Explore the journey <span>↓</span></button><span><b>01</b> Compare the journeys <i/> <b>02</b> See daily feedback <i/> <b>03</b> See the real portal</span></div></div><div className="st-hero-visual" aria-hidden="true"><div className="st-hero-ring st-ring-outer"/><div className="st-hero-ring st-ring-inner"/><div className="st-hero-orbit-dot dot-red"/><div className="st-hero-orbit-dot dot-green"/><div className="st-hero-core"><span>TP</span><b>Learning<br/>visibility</b><small>EVERY SCHOOL DAY</small></div><div className="st-hero-float st-float-top"><span>✓</span><div><b>Daily feedback</b><small>Student voice</small></div></div><div className="st-hero-float st-float-bottom"><span>↗</span><div><b>Teacher insight</b><small>Timely follow-up</small></div></div></div></header>
    <nav className="st-section-nav" aria-label="Student Tracking sections">{sections.map((section,index) => <button type="button" key={section.id} className={activeSection === section.id ? "is-active" : ""} onClick={() => goTo(section.id)}><span>0{index + 1}</span>{section.label}</button>)}</nav>
    <main className="st-main">
      <section className="st-intro-band"><div><span className="st-eyebrow">THE CENTRAL DIFFERENCE</span><h3>Homework completion is not the same as learning clarity.</h3><p>A student can attend class, complete homework and still carry an unresolved concept. Student Tracking demonstrates how a daily understanding signal can help bring that gap into view.</p></div><div className="st-intro-stat"><strong>Every day</strong><span>Capture the student's voice about the lesson taught.</span></div></section>
      <section id="st-section-journey" className="st-journey-section"><div className="st-section-heading"><div><span className="st-eyebrow">01 · COMPARE THE JOURNEYS</span><h3>Two paths. Two levels of visibility.</h3><p>Reveal each checkpoint one at a time. The red route highlights where a gap may remain hidden; the green route shows where daily feedback can create a signal for action.</p></div><div className="st-route-legend"><span><i className="legend-red"/> Traditional journey</span><span><i className="legend-green"/> Talent Passport journey</span></div></div>
        <div className="st-journey-summary-grid"><div className="st-journey-summary st-summary-red"><span>THE TRADITIONAL PATH</span><b>Discovery may come later.</b><small>14 progressive checkpoints · Red route</small></div><div className="st-journey-summary st-summary-green"><span>THE TALENT PASSPORT PATH</span><b>Understanding becomes visible daily.</b><small>13 progressive checkpoints · Green route</small></div></div>
        <JourneyRoad kind="traditional" checkpoints={traditionalJourney}/><div className="st-road-transition"><span>THE SHIFT</span><b>Don't wait for the examination to discover a learning gap.</b></div><JourneyRoad kind="talent" checkpoints={talentPassportJourney}/>
      </section>
      <div id="st-section-loop1"><Loop1InteractiveDemo/></div>
      <div id="st-section-learning"><StudentTrackingLearningIntelligenceView/></div>
      <div id="st-section-progress"><StudentTrackingProgressTrackerView/></div>
      <StudentTrackingTeacherTrackingShowcase/>
      <SchoolTrackingOverviewTable/>
      <section className="st-closing-note"><span>THE TALENT PASSPORT PROMISE</span><h3>We capture the student's understanding of the taught content — not just whether the homework was completed.</h3><p>A clearer daily signal gives teachers an opportunity to respond while the lesson is still fresh.</p></section>
      <div id="st-section-screenshots"><ScreenshotGallery/></div>
      <div id="st-section-live"><LiveDemoPanel onLogout={onLogout}/></div>
    </main>
    <footer className="st-footer"><span>Talent Passport · Student Tracking</span><span>Presentation experience · Demonstration data only</span></footer>
  </div>;
}
