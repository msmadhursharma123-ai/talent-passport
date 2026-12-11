import React, { useMemo, useState } from "react";
import { admissionQuestions } from "../data/admissionQuestionnaire";
import type { AdmissionAnswers, AdmissionQuestion } from "../models/AdmissionModels";
import { validateAdmissionAnswer } from "../engines/AdmissionAnswerValidation";

export default function AdmissionQuestionnaireWizard({
  onComplete, onBack, busy, initialAnswers, onAnswersChange,
}: {
  onComplete: (answers: AdmissionAnswers) => void;
  onBack: () => void;
  busy?: boolean;
  initialAnswers?: AdmissionAnswers;
  onAnswersChange?: (answers: AdmissionAnswers) => void;
}) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<AdmissionAnswers>(initialAnswers ?? {});
  const [error, setError] = useState("");
  const question = admissionQuestions[step];
  const progress = useMemo(() => ((step + 1) / admissionQuestions.length) * 100, [step]);

  function setAnswer(value: unknown) {
    const next = { ...answers, [question.id]: value };
    setAnswers(next);
    onAnswersChange?.(next);
    setError("");
  }
  function next() {
    if (!validateAdmissionAnswer(question, answers[question.id])) {
      setError(question.type === "multi"
        ? `Select between ${question.minSelect} and ${question.maxSelect} options.`
        : "Please answer this question before continuing.");
      return;
    }
    setError("");
    if (step === admissionQuestions.length - 1) onComplete(answers);
    else setStep(current => current + 1);
  }

  return (
    <div className="admission-question-page">
      <div className="admission-question-orb admission-question-orb-top" />
      <div className="admission-question-orb admission-question-orb-inner" />
      <div className="admission-question-orb admission-question-orb-bottom" />
      <div className="admission-question-orb admission-question-orb-warm" />
      <div className="admission-question-orb admission-question-orb-center" />
      <div className="admission-question-shell">
        <div className="admission-question-top">
          <span className="admission-eyebrow">PARENT-LED DISCOVERY</span>
          <span className="admission-step">STEP {step + 1} OF {admissionQuestions.length}</span>
        </div>
        <div className="admission-progress"><span style={{ width: `${progress}%` }} /></div>
        <section className="admission-question-card">
          <div className="admission-question-kicker">QUESTION {step + 1}</div>
          <h2>{question.title}</h2>
          {question.type === "multi" && <p className="admission-question-hint">Select minimum {question.minSelect} and maximum {question.maxSelect} options. Selected: {(Array.isArray(answers[question.id]) ? (answers[question.id] as unknown[]).length : 0)}</p>}
          {question.type === "single" && <div className="admission-option-grid">
            {(question.options ?? []).map(option => <button type="button" key={option} className={`admission-option ${(answers[question.id] === option) ? "is-selected" : ""}`} aria-pressed={answers[question.id] === option} disabled={busy} onClick={() => setAnswer(option)}>{option}</button>)}
          </div>}
          {question.type === "multi" && <div className="admission-option-grid">
            {(question.options ?? []).map(option => {
              const selected = Array.isArray(answers[question.id]) && (answers[question.id] as string[]).includes(option);
              return <button type="button" key={option} className={`admission-option ${selected ? "is-selected" : ""}`} aria-pressed={selected} disabled={busy} onClick={() => {
                const current = Array.isArray(answers[question.id]) ? [...answers[question.id] as string[]] : [];
                if (selected) setAnswer(current.filter(value => value !== option));
                else if (current.length < (question.maxSelect ?? Infinity)) setAnswer([...current, option]);
                else setError(`You can select a maximum of ${question.maxSelect} options.`);
              }}>{option}</button>;
            })}
          </div>}
          {question.type === "slider" && <div className="admission-slider-wrap">
            <div className="admission-slider-value">{Number(answers[question.id] ?? 5)}</div>
            <input type="range" disabled={busy} min={question.min ?? 1} max={question.max ?? 10} step={1} value={Number(answers[question.id] ?? 5)} onChange={e => setAnswer(Number(e.target.value))} aria-label={`Rate from ${question.min ?? 1} to ${question.max ?? 10}`} />
            <div className="admission-slider-scale" role="group" aria-label={`Select a rating from ${question.min ?? 1} to ${question.max ?? 10}`}>
              {Array.from({ length: (question.max ?? 10) - (question.min ?? 1) + 1 }, (_, index) => (question.min ?? 1) + index).map(number => {
                const selected = Number(answers[question.id] ?? 5) === number;
                return <button key={number} type="button" className={selected ? "is-selected" : ""} disabled={busy} aria-pressed={selected} aria-label={`Select rating ${number} out of ${question.max ?? 10}`} onClick={() => setAnswer(number)}>{number}</button>;
              })}
            </div>
            <div className="admission-slider-labels"><span>{question.min ?? 1} · Less comfortable</span><span>More comfortable · {question.max ?? 10}</span></div>
          </div>}
          {error && <div className="admission-error" role="alert">{error}</div>}
          <div className="admission-question-actions">
            <button type="button" className="admission-secondary" onClick={() => step === 0 ? onBack() : setStep(current => current - 1)} disabled={busy}>Back</button>
            <button type="button" className="admission-primary" onClick={next} disabled={busy}>{busy ? "Saving…" : step === admissionQuestions.length - 1 ? "Submit & Generate DNA" : "Continue"}</button>
          </div>
        </section>
        <p className="admission-question-disclaimer">This discovery questionnaire records the respondent's answers. Its output is a preliminary respondent-reported profile, not a verified assessment.</p>
      </div>
    </div>
  );
}
