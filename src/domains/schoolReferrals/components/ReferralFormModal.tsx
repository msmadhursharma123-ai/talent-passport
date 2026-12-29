import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { REFERRAL_CLASSES, REFERRAL_REASONS, type ReferralActorType, type ReferralRelationship } from "../types";
import { submitSchoolReferral } from "../repository/SchoolReferralRepository";
import "../styles/schoolReferrals.css";

interface Props {
  open: boolean;
  onClose: () => void;
  schoolName: string;
  actorType: ReferralActorType;
  portal: "student" | "teacher";
}

export default function ReferralFormModal(props: Props) {
  const { open, onClose, schoolName, actorType, portal } = props;
  const [relationship, setRelationship] = useState<ReferralRelationship | "">("");
  const [studentName, setStudentName] = useState("");
  const [currentClass, setCurrentClass] = useState("");
  const [currentSchool, setCurrentSchool] = useState("");
  const [fatherName, setFatherName] = useState("");
  const [fatherContact, setFatherContact] = useState("");
  const [motherName, setMotherName] = useState("");
  const [motherContact, setMotherContact] = useState("");
  const [reasons, setReasons] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const submitLock = useRef(false);
  const busyRef = useRef(false);
  const dialogRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  busyRef.current = busy;


  useEffect(() => {
    if (open) return;
    setRelationship(""); setStudentName(""); setCurrentClass(""); setCurrentSchool("");
    setFatherName(""); setFatherContact(""); setMotherName(""); setMotherContact("");
    setReasons([]); setError(""); setSuccess(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const focusable = () => dialog ? Array.from<HTMLElement>(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
    )).filter(el => el.getClientRects().length > 0) : [];
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyRef.current) { onCloseRef.current(); return; }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) { event.preventDefault(); dialog?.focus(); return; }
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement;
      if (!dialog?.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (dialog && !dialog.contains(event.target as Node)) focusable()[0]?.focus();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocusIn);
      document.body.style.overflow = previousOverflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);

  if (!open) return null;
  const toggleReason = (reason: string) => setReasons(old => old.includes(reason) ? old.filter(x => x !== reason) : [...old, reason]);
  const handleClose = () => {
    if (busyRef.current) return;
    // Server-side canonical idempotency survives reloads and concurrent tabs.
    onCloseRef.current();
  };
  const validPhone = (value: string) => /^[6-9]\d{9}$/.test(value);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!relationship) return setError("Please select whether this is a family or friend reference.");
    if (!studentName.trim() || !currentClass || !currentSchool.trim() || !fatherName.trim() || !motherName.trim()) return setError("Please complete all required details.");
    if (!validPhone(fatherContact) || !validPhone(motherContact)) return setError("Enter valid 10-digit Indian mobile numbers for both parents.");
    if (!reasons.length) return setError("Please select at least one reason for this reference.");
    if (submitLock.current) return;
    const payload = {
      referrerType: actorType, relationship,
      referredStudentName: studentName, currentClass, currentSchool, fatherName,
      fatherContact, motherName, motherContact, reasons,
    };
    submitLock.current = true;
    busyRef.current = true;
    setBusy(true);
    try {
      await submitSchoolReferral(payload);
      setSuccess(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to submit this reference. Please try again.");
    } finally {
      submitLock.current = false;
      busyRef.current = false;
      setBusy(false);
    }
  };

  return createPortal(<div className={`tp-referral-backdrop tp-referral-${portal}`} role="presentation" onMouseDown={e => { if (e.target === e.currentTarget && !busy) handleClose(); }}>
    <section ref={dialogRef} tabIndex={-1} className="tp-referral-dialog" role="dialog" aria-modal="true" aria-labelledby="tp-referral-title">
      <header className="tp-referral-header">
        <div><span className="tp-referral-eyebrow">SCHOOL REFERENCE</span><h2 id="tp-referral-title">Refer a student to {schoolName || "your school"}</h2><p>Share the details of a family member or friend who may be interested.</p></div>
        <button type="button" className="tp-referral-close" onClick={handleClose} disabled={busy} aria-label="Close referral form">×</button>
      </header>
      {success ? <div className="tp-referral-success"><div className="tp-referral-success-mark">✓</div><h3>Reference submitted</h3><p>Thank you for recommending {schoolName}. The school team has received the details.</p><button type="button" className="tp-referral-primary" onClick={handleClose}>Close</button></div> : <form onSubmit={submit} noValidate>
        <div className="tp-referral-body">
          <fieldset className="tp-referral-fieldset"><legend>Who are you referring?</legend><div className="tp-referral-choice-row">
            <label className={relationship === "family" ? "selected" : ""}><input type="radio" name="relationship" value="family" checked={relationship === "family"} onChange={() => setRelationship("family")} /> Reference from family</label>
            <label className={relationship === "friend" ? "selected" : ""}><input type="radio" name="relationship" value="friend" checked={relationship === "friend"} onChange={() => setRelationship("friend")} /> Reference of friend</label>
          </div></fieldset>
          <div className="tp-referral-grid">
            <label>Student Name *<input value={studentName} onChange={e => setStudentName(e.target.value)} maxLength={120} autoComplete="off" /></label>
            <label>Current Class *<select value={currentClass} onChange={e => setCurrentClass(e.target.value)}><option value="">Select class</option>{REFERRAL_CLASSES.map(c => <option key={c} value={c}>{c === "LKG" || c === "UKG" ? c : `Class ${c}`}</option>)}</select></label>
            <label className="wide">Current School *<input value={currentSchool} onChange={e => setCurrentSchool(e.target.value)} maxLength={160} /></label>
            <label>Father Name *<input value={fatherName} onChange={e => setFatherName(e.target.value)} maxLength={120} /></label>
            <label>Father Contact Number *<input type="tel" inputMode="numeric" autoComplete="off" value={fatherContact} onChange={e => { if (/^\d{0,10}$/.test(e.target.value)) setFatherContact(e.target.value); }} onPaste={e => { const pasted = e.clipboardData.getData("text"); if (!/^\d{0,10}$/.test(pasted)) { e.preventDefault(); setError("Paste digits only. Do not include +91, spaces or separators."); } }} maxLength={10} placeholder="10-digit mobile number" /></label>
            <label>Mother Name *<input value={motherName} onChange={e => setMotherName(e.target.value)} maxLength={120} /></label>
            <label>Mother Contact Number *<input type="tel" inputMode="numeric" autoComplete="off" value={motherContact} onChange={e => { if (/^\d{0,10}$/.test(e.target.value)) setMotherContact(e.target.value); }} onPaste={e => { const pasted = e.clipboardData.getData("text"); if (!/^\d{0,10}$/.test(pasted)) { e.preventDefault(); setError("Paste digits only. Do not include +91, spaces or separators."); } }} maxLength={10} placeholder="10-digit mobile number" /></label>
          </div>
          <fieldset className="tp-referral-fieldset"><legend>Why are you referring them? <span>(Select all that apply)</span></legend><div className="tp-referral-reasons">{REFERRAL_REASONS.map(reason => <label key={reason} className={reasons.includes(reason) ? "selected" : ""}><input type="checkbox" checked={reasons.includes(reason)} onChange={() => toggleReason(reason)} />{reason}</label>)}</div></fieldset>
          {error && <p className="tp-referral-error" role="alert">{error}</p>}
        </div>
        <footer className="tp-referral-footer"><span>Submitted securely to {schoolName || "the school"}</span><div className="tp-referral-footer-actions"><button type="button" className="tp-referral-secondary" onClick={handleClose} disabled={busy}>Close</button><button type="submit" className="tp-referral-primary" disabled={busy}>{busy ? "Submitting…" : "Submit Reference"}</button></div></footer>
      </form>}
    </section>
  </div>, document.body);
}
