import React, { useState } from "react";
import type { AdmissionApplicantInput } from "../models/AdmissionModels";

const classes = ["1st","2nd","3rd","4th","5th","6th","7th","8th","9th","10th","11th","12th"];
const fatherOccupations = ["Private Job", "Govt. Job", "Businessman"];
const motherOccupations = ["Private Job", "Govt. Job", "Businesswoman"];

export default function ApplicantProfileForm({
  onSubmit,
  busy,
  initialValue,
}: {
  onSubmit: (value: AdmissionApplicantInput) => void;
  busy?: boolean;
  initialValue?: AdmissionApplicantInput | null;
}) {
  const [form, setForm] = useState<AdmissionApplicantInput>(initialValue ?? {
    studentName: "", age: 6, gender: "Male", admissionClass: "1st", lastSchoolName: "",
    fatherName: "", fatherContact: "", fatherOccupation: "",
    motherName: "", motherContact: "", motherOccupation: "",
  });
  const [error, setError] = useState("");
  const set = (key: keyof AdmissionApplicantInput, value: string | number | boolean) =>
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
    onSubmit(form);
  }

  return (
    <form className="admission-form" onSubmit={submit}>
      <div className="admission-form-heading">
        <span className="admission-eyebrow">NEW APPLICANT</span>
        <h2>Let's understand the student</h2>
        <p>Enter the basic details before beginning the discovery questionnaire.</p>
      </div>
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
          <select value={form.motherOccupation} onChange={e => set("motherOccupation", e.target.value)}><option value="">Select occupation</option>{motherOccupations.map(x=><option key={x}>{x}</option>)}</select>
        </label>
      </div>
      {error && <div className="admission-error" role="alert">{error}</div>}
      <div className="admission-actions"><button className="admission-primary" type="submit" disabled={busy}>{busy ? "Please wait…" : "Continue to Questionnaire"}</button></div>
      <p className="admission-privacy-note">Applicant information is stored separately from enrolled-student records and Talent Passports.</p>
    </form>
  );
}
