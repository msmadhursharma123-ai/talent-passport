import { useState } from "react";
import SchoolOverviewPage from "../../schoolIntelligence/pages/SchoolOverviewPage";
import TeacherIntelligencePage from "../../schoolIntelligence/pages/TeacherIntelligencePage";
import ClassroomIntelligencePage from "../../schoolIntelligence/pages/ClassroomIntelligencePage";
import SchoolAcademicIntelligencePage from "../../schoolIntelligence/pages/SchoolAcademicIntelligencePage";
import SchoolParentsTeacherMeetingPage from "../../parentTeacherMeeting/pages/SchoolParentsTeacherMeetingPage";
import SchoolLessonPlannerAuditPage from "../../planners/pages/SchoolLessonPlannerAuditPage";
import SchoolUnitTestPlannerAuditPage from "../../planners/pages/SchoolUnitTestPlannerAuditPage";
import SchoolExamPaperPlannerAuditPage from "../../planners/pages/SchoolExamPaperPlannerAuditPage";
import SchoolWorksheetPlannerAuditPage from "../../planners/pages/SchoolWorksheetPlannerAuditPage";
import SchoolStarPerformersPage from "../../starPerformers/pages/SchoolStarPerformersPage";
import "../../schoolIntelligence/pages/schoolIntelligence.css";
import { AcademicYearProvider, useAcademicYearContext } from "../../academicYear/context/AcademicYearContext";
import AcademicYearSelector from "../../academicYear/components/AcademicYearSelector";
import PortalManual from "../../../components/portalManual/PortalManual";
import LearningEvidencePanel from "../../learningEvidenceEngine/components/LearningEvidencePanel";
import FeedbackComplaintsWidget from "../../feedbackComplaints/components/FeedbackComplaintsWidget";

interface Props { onLogout: () => void; }
type Tab = "overview" | "teachers" | "classrooms" | "academic" | "ptm" | "lesson-plans" | "unit-tests" | "exam-papers" | "worksheets" | "star-performers" | "learning-evidence";

const tabs: {key:Tab;label:string;short:string}[] = [
  {key:"overview",label:"School Health",short:"Overview"},
  {key:"teachers",label:"Daily Teacher Logs",short:"Teachers"},
  {key:"classrooms",label:"Classroom Feedback Intelligence",short:"Classes"},
  {key:"academic",label:"Doubt Intelligence",short:"Academic"},
  {key:"ptm",label:"Parent Teacher Meeting",short:"PTM"},
  {key:"lesson-plans",label:"Lesson Planner Audit",short:"Lessons"},
  {key:"unit-tests",label:"Unit Test Audit",short:"Unit Test"},
  {key:"exam-papers",label:"Exam Paper Audit",short:"Papers"},
  {key:"worksheets",label:"Worksheet Audit",short:"Worksheets"},
  {key:"star-performers",label:"Star Performers",short:"Stars"},
  {key:"learning-evidence",label:"Learning Evidence",short:"Evidence"},
];

export default function SchoolDashboard({ onLogout }: Props) {
  return (
    <AcademicYearProvider showSelector={false}>
      <SchoolDashboardContent onLogout={onLogout} />
    </AcademicYearProvider>
  );
}

function SchoolDashboardContent({ onLogout }: Props) {
  const [tab,setTab]=useState<Tab>("overview");
  // Keep the four intelligence pages mounted after their first visit. This
  // preserves their loaded state when the administrator switches tabs.
  const [visitedIntelligenceTabs,setVisitedIntelligenceTabs]=useState<Set<Tab>>(() => new Set(["overview"]));
  const selectTab = (next: Tab) => {
    setVisitedIntelligenceTabs(current => current.has(next) ? current : new Set([...current, next]));
    setTab(next);
  };
  const { academicYear, years, selectAcademicYear } = useAcademicYearContext();

  return <div className="school-shell">
    <header className="school-nav">
      <div className="school-brand"><div className="school-brand-mark">◇</div><div><b>Talent Passport</b><span>School Intelligence</span></div></div>
      <nav className="school-nav-tabs">{tabs.map(item=><button key={item.key} className={tab===item.key?"active":""} onClick={()=>selectTab(item.key)}><span className="school-nav-long">{item.label}</span><span className="school-nav-short">{item.short}</span></button>)}</nav>
      <button className="school-logout" onClick={onLogout}>Logout</button>
    </header>

    <div className={`school-content${tab === "ptm" ? " school-content-ptm" : ""}`}>
      {years.length > 1 && academicYear ? <div className="school-academic-year-control" style={{display:"flex",alignItems:"center",justifyContent:"flex-end",padding:"7px 18px",minHeight:30,boxSizing:"border-box"}}>
        <AcademicYearSelector years={years} value={academicYear.id} onChange={(id)=>void selectAcademicYear(id)} />
      </div> : null}
      {visitedIntelligenceTabs.has("overview")&&<div hidden={tab!=="overview"}><SchoolOverviewPage onLogout={onLogout} active={tab==="overview"}/></div>}
      {visitedIntelligenceTabs.has("teachers")&&<div hidden={tab!=="teachers"}><TeacherIntelligencePage active={tab==="teachers"}/></div>}
      {visitedIntelligenceTabs.has("classrooms")&&<div hidden={tab!=="classrooms"}><ClassroomIntelligencePage active={tab==="classrooms"}/></div>}
      {visitedIntelligenceTabs.has("academic")&&<div hidden={tab!=="academic"}><SchoolAcademicIntelligencePage active={tab==="academic"}/></div>}
      {tab==="ptm"&&<SchoolParentsTeacherMeetingPage/>}
      {tab==="lesson-plans"&&<SchoolLessonPlannerAuditPage/>}
      {tab==="unit-tests"&&<SchoolUnitTestPlannerAuditPage/>}
      {tab==="exam-papers"&&<SchoolExamPaperPlannerAuditPage/>}
      {tab==="worksheets"&&<SchoolWorksheetPlannerAuditPage/>}
      {tab==="star-performers"&&<SchoolStarPerformersPage/>}
      {tab==="learning-evidence"&&<LearningEvidencePanel mode="school"/>}
    </div>

    <style>{`
      .school-shell{min-height:100vh;background:#f5f7fa;color:#0b1f3a}
      .school-nav{position:sticky;top:0;z-index:30;display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:14px;margin:0;padding:10px 18px;border-bottom:1px solid #dce4ee;background:rgba(255,255,255,.96);backdrop-filter:blur(12px)}
      .school-brand{display:flex;align-items:center;gap:9px;min-width:max-content}.school-brand-mark{display:grid;place-items:center;width:30px;height:30px;border:1px solid #ffb57d;border-radius:9px;color:#ff6508;background:#fff8f2;font-weight:900}.school-brand b{display:block;font-size:12px}.school-brand span{display:block;margin-top:2px;color:#6b7d96;font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:.08em}
      .school-nav-tabs{display:flex;justify-content:center;gap:7px;min-width:0;overflow-x:auto;scrollbar-width:none}.school-nav-tabs::-webkit-scrollbar{display:none}.school-nav-tabs button{border:0;border-radius:10px;background:#f0f3f7;color:#3d506c;padding:9px 12px;font-size:11px;font-weight:900;cursor:pointer;white-space:nowrap}.school-nav-tabs button.active{background:#ff6508;color:#fff}.school-nav-short{display:none}
      .school-logout{border:0;border-radius:10px;background:#d92d2d;color:#fff;padding:9px 16px;font-size:11px;font-weight:900;cursor:pointer}.school-content{width:100%;max-width:1500px;margin:0 auto}
      .school-academic-year-control{min-height:30px}
      @media(min-width:1025px){
        .school-content-ptm .ptm-shell{max-width:none;width:100%;}
        .school-nav-tabs{justify-content:flex-start;overscroll-behavior-x:contain;padding-inline:2px;scroll-padding-inline:2px;}
      }
      @media(max-width:1024px){.school-academic-year-control{justify-content:flex-start;padding:6px 14px}.school-academic-year-control select{max-width:58vw !important;min-width:100px !important}}
      @media(max-width:1024px){.school-nav{grid-template-columns:auto 1fr auto;padding:10px 14px}.school-brand span{display:none}.school-nav-long{display:none}.school-nav-short{display:inline}.school-nav-tabs{justify-content:flex-start;overflow-x:auto;padding-bottom:2px}.school-nav-tabs button{padding:8px 10px;font-size:9px}.school-logout{padding:8px 11px;font-size:9px}}
      @media(max-width:600px){.school-nav{gap:7px;padding:7px 9px}.school-brand b{font-size:9px}.school-brand-mark{width:25px;height:25px;border-radius:7px}.school-nav-tabs{gap:5px}.school-nav-tabs button{padding:7px 8px;border-radius:8px;font-size:7px}.school-logout{padding:7px 9px;border-radius:8px;font-size:7px}}
    `}</style>
    <PortalManual role="school" activePage={tab} />
    <FeedbackComplaintsWidget portal="school" />
  </div>;
}
