import React, { useState } from "react";
import type { AdmissionApplicantInput } from "../models/AdmissionModels";
import AdmissionTabHero from "./AdmissionTabHero";
import { parentQuestionTranslations, translateParentQuestionText, type ParentQuestionLanguage } from "../data/parentQuestionTranslations";

const classes = ["1st","2nd","3rd","4th","5th","6th","7th","8th","9th","10th","11th","12th"];
const fatherOccupations = ["Private Job", "Govt. Job", "Businessman"];
const motherOccupations = ["Homemaker", "Job", "Businesswoman"];

const parentQuestions = [
  {
    key: "reasonsForChangingSchool" as const,
    otherKey: "changingSchool" as const,
    title: "Why are you considering changing schools?",
    options: [
      "I want better academic performance and stronger learning outcomes for my child.",
      "I feel my child is not receiving enough individual attention and support.",
      "I want my child to develop confidence, communication and overall personality.",
      "I am looking for a safer, more disciplined and supportive school environment.",
      "Due to a relocation, family circumstances or dissatisfaction with the current arrangement, I need a better-suited school.",
    ],
  },
  {
    key: "missingFromCurrentSchool" as const,
    otherKey: "missingFromSchool" as const,
    title: "What is missing in your current school?",
    options: [
      "Better teaching quality, academic support and conceptual understanding.",
      "More personal attention, regular teacher interaction and understanding of my child's needs.",
      "More opportunities in sports, competitions, creativity, leadership and extracurricular activities.",
      "Better communication, confidence-building, discipline and emotional development.",
      "Better infrastructure, facilities, transport, safety or overall school management.",
    ],
  },
  {
    key: "schoolChoicePriorities" as const,
    otherKey: "schoolPriorities" as const,
    title: "What matters most when choosing a school?",
    options: [
      "Strong academics, qualified teachers and consistent academic results.",
      "Individual attention, student care and a supportive teacher-student relationship.",
      "Holistic development, confidence, communication, leadership and practical skills.",
      "Safety, discipline, values and a positive learning environment.",
      "Affordable fees, convenient location, transport and good overall value for money.",
    ],
  },
];

const emptyParentSelections = () => ({
  reasonsForChangingSchool: [] as string[],
  missingFromCurrentSchool: [] as string[],
  schoolChoicePriorities: [] as string[],
  otherReasons: {} as { changingSchool?: string; missingFromSchool?: string; schoolPriorities?: string },
});

export default function ApplicantProfileForm({
  onSubmit,
  busy,
  initialValue,
}: {
  onSubmit: (value: AdmissionApplicantInput) => void;
  busy?: boolean;
  initialValue?: AdmissionApplicantInput | null;
}) {
  const [form, setForm] = useState<AdmissionApplicantInput>(initialValue ? { ...initialValue, parentSelections: initialValue.parentSelections ?? emptyParentSelections() } : {
    studentName: "", age: 6, gender: "Male", admissionClass: "1st", lastSchoolName: "",
    fatherName: "", fatherContact: "", fatherOccupation: "",
    motherName: "", motherContact: "", motherOccupation: "", parentSelections: emptyParentSelections(),
  });
  const [error, setError] = useState("");
  const [questionLanguage, setQuestionLanguage] = useState<ParentQuestionLanguage>(initialValue?.parentSelections?.language === "hi" ? "hi" : "en");
  const parentSelections = form.parentSelections ?? emptyParentSelections();
  function toggleParentSelection(key: "reasonsForChangingSchool" | "missingFromCurrentSchool" | "schoolChoicePriorities", option: string) {
    const current = parentSelections[key];
    setForm(value => ({ ...value, parentSelections: { ...parentSelections, [key]: current.includes(option) ? current.filter(item => item !== option) : [...current, option] } }));
  }
  function setOtherReason(key: "changingSchool" | "missingFromSchool" | "schoolPriorities", value: string) {
    setForm(current => ({ ...current, parentSelections: { ...parentSelections, otherReasons: { ...parentSelections.otherReasons, [key]: value } } }));
  }
  type ApplicantScalarField = Exclude<keyof AdmissionApplicantInput, "parentSelections">;
  const set = (key: ApplicantScalarField, value: string | number) =>
    setForm(current => ({ ...current, [key]: value }));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!form.studentName.trim()) { setError("Enter the student's name."); return; }
    if (!Number.isInteger(form.age) || form.age < 6 || form.age > 17) { setError("Select an age between 6 and 17."); return; }
    for (const [label, phone] of [["Father", form.fatherContact], ["Mother", form.motherContact]] as const) {
      const digits = phone.replace(/\D/g, "");
      if (digits && !/^\d{1,15}$/.test(digits)) { setError(`Enter only digits (maximum 15) for the ${label.toLowerCase()}'s contact number.`); return; }
    }
    onSubmit({ ...form, motherOccupation: form.motherOccupation === "Private Job" || form.motherOccupation === "Govt. Job" ? "Job" : form.motherOccupation, parentSelections: { ...parentSelections, language: questionLanguage } });
  }

  return (
    <form className="admission-form" onSubmit={submit}>
      <AdmissionTabHero
        kicker="NEW APPLICANT · STUDENT DISCOVERY"
        title="Let's understand"
        accent="the student."
        subtitle="Enter the basic details before beginning the discovery questionnaire."
      />
      <div className="admission-form-grid">
        <label className="admission-field admission-field-wide">Student Name *
          <input value={form.studentName} onChange={e => set("studentName", e.target.value)} autoComplete="off" required />
        </label>
        <label className="admission-field">Age *
          <select value={form.age} onChange={e => set("age", Number(e.target.value))}>{Array.from({length:12},(_,i)=>i+6).map(age=><option key={age} value={age}>{age} years</option>)}</select>
        </label>
        <label className="admission-field">Gender *
          <select value={form.gender} onChange={e => set("gender", e.target.value as "Male"|"Female")}><option>Male</option><option>Female</option></select>
        </label>
        <label className="admission-field">Admission Class *
          <select value={form.admissionClass} onChange={e => set("admissionClass", e.target.value)}>{classes.map(value=><option key={value}>{value}</option>)}</select>
        </label>
        <label className="admission-field">Last School Name
          <input value={form.lastSchoolName} onChange={e => set("lastSchoolName", e.target.value)} />
        </label>
        <div className="admission-form-subhead">Father's details</div>
        <label className="admission-field">Father's Name
          <input value={form.fatherName} onChange={e => set("fatherName", e.target.value)} />
        </label>
        <label className="admission-field">Father's Contact Number
          <input inputMode="numeric" autoComplete="tel" value={form.fatherContact} onChange={e => set("fatherContact", e.target.value.replace(/\D/g,""))} />
        </label>
        <label className="admission-field admission-field-wide">Father's Occupation
          <select value={form.fatherOccupation} onChange={e => set("fatherOccupation", e.target.value)}><option value="">Select occupation</option>{fatherOccupations.map(x=><option key={x}>{x}</option>)}</select>
        </label>
        <div className="admission-form-subhead">Mother's details</div>
        <label className="admission-field">Mother's Name
          <input value={form.motherName} onChange={e => set("motherName", e.target.value)} />
        </label>
        <label className="admission-field">Mother's Contact Number
          <input inputMode="numeric" autoComplete="tel" value={form.motherContact} onChange={e => set("motherContact", e.target.value.replace(/\D/g,""))} />
        </label>
        <label className="admission-field admission-field-wide">Mother's Occupation
          <select value={form.motherOccupation === "Private Job" || form.motherOccupation === "Govt. Job" ? "Job" : form.motherOccupation} onChange={e => set("motherOccupation", e.target.value)}><option value="">Select occupation</option>{motherOccupations.map(x=><option key={x}>{x}</option>)}</select>
        </label>
        <div className="admission-parent-language-row admission-field-wide">
          <div>
            <p className="admission-form-subhead">A little more about your school expectations</p>
            <p className="admission-parent-language-help">{questionLanguage === "hi" ? "अपनी पसंद की भाषा चुनें। आप प्रश्नावली पूरी करने से पहले कभी भी भाषा बदल सकते हैं।" : "Choose your preferred language. You can switch languages any time before continuing to the questionnaire."}</p>
          </div>
          <div className="admission-language-switch" role="group" aria-label="Parent questions language">
            <button type="button" aria-pressed={questionLanguage === "en"} className={questionLanguage === "en" ? "is-active" : ""} onClick={() => setQuestionLanguage("en")}>English</button>
            <button type="button" aria-pressed={questionLanguage === "hi"} className={questionLanguage === "hi" ? "is-active" : ""} onClick={() => setQuestionLanguage("hi")}>हिन्दी</button>
          </div>
        </div>
        {parentQuestions.map(question => {
          const selected = parentSelections[question.key];
          const otherSelected = selected.includes("Other");
          return <fieldset className="admission-parent-question admission-field-wide" key={question.key}>
            <legend>{translateParentQuestionText(question.title, questionLanguage)}</legend>
            <div className="admission-parent-options">
              {question.options.map((option, index) => <label className="admission-parent-option" key={option}>
                <input type="checkbox" checked={selected.includes(option)} onChange={() => toggleParentSelection(question.key, option)} />
                <span>{translateParentQuestionText(option, questionLanguage)}</span>
              </label>)}
              <label className="admission-parent-option admission-parent-other">
                <input type="checkbox" checked={otherSelected} onChange={() => toggleParentSelection(question.key, "Other")} />
                <span>{questionLanguage === "hi" ? parentQuestionTranslations.other : "Other"}</span>
              </label>
            </div>
            {otherSelected && <label className="admission-field admission-parent-other-field">{questionLanguage === "hi" ? parentQuestionTranslations.otherPrompt : "Please tell us your reason"}
              <textarea value={parentSelections.otherReasons[question.otherKey] ?? ""} onChange={event => setOtherReason(question.otherKey, event.target.value)} maxLength={500} rows={2} placeholder={questionLanguage === "hi" ? parentQuestionTranslations.otherPlaceholder : "Enter your reason"} required />
            </label>}
          </fieldset>;
        })}
      </div>
      {error && <div className="admission-error" role="alert">{error}</div>}
      <div className="admission-actions"><button className="admission-primary" type="submit" disabled={busy}>{busy ? "Please wait…" : "Continue to Questionnaire"}</button></div>
      <p className="admission-privacy-note">Applicant information is stored separately from enrolled-student records and Talent Passports.</p>
    </form>
  );
}
