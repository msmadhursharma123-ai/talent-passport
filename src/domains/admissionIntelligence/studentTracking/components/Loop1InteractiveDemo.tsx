import React, { useMemo, useState } from "react";

type Understanding = "complete" | "partial" | "not-understood" | "absent";
type InitialValue = Understanding | "";
type AnswerState = "correct" | "incorrect";
type Decision = "yes" | "no" | null;
type Mode = "single" | "sequence";
type Stage = "initial" | "questions" | "wrong-reselect" | "decision" | "corrected-selection" | "concepts" | "complete" | "submitted" | "absent";

const labels: Record<Understanding, string> = {
  complete: "I completely understood.",
  partial: "I partially understood.",
  "not-understood": "I didn't understand.",
  absent: "I was absent.",
};

const sampleQuestions = [
  {
    title: "Which fraction is equivalent to 1/2?",
    chapter: "Fractions",
    topic: "Equivalent fractions",
    kind: "Choose one answer",
    options: [
      { label: "A", text: "2/3", correct: false },
      { label: "B", text: "2/4", correct: true },
      { label: "C", text: "3/5", correct: false },
      { label: "D", text: "4/5", correct: false },
    ],
  },
  {
    title: "Multiplying the numerator and denominator by the same non-zero number keeps a fraction's value unchanged.",
    chapter: "Fractions",
    topic: "Equivalent fractions",
    kind: "True or false",
    options: [
      { label: "A", text: "True", correct: true },
      { label: "B", text: "False", correct: false },
    ],
  },
];

const conceptOptions = ["Fractions", "Word problems", "Equivalent fractions", "Simplification", "Application questions"];

export default function Loop1InteractiveDemo() {
  const [mode, setMode] = useState<Mode>("sequence");
  const [initial, setInitial] = useState<InitialValue>("");
  const [stage, setStage] = useState<Stage>("initial");
  const [answers, setAnswers] = useState<Array<AnswerState | null>>([null, null]);
  const [selectedAnswers, setSelectedAnswers] = useState<Array<number | null>>([null, null]);
  const [decision, setDecision] = useState<Decision>(null);
  const [revised, setRevised] = useState<Understanding | "">("");
  const [wrongOrigin, setWrongOrigin] = useState<Understanding | null>(null);
  const [selectedConcepts, setSelectedConcepts] = useState<string[]>([]);
  const [somethingElse, setSomethingElse] = useState(false);
  const [somethingElseText, setSomethingElseText] = useState("");

  const questionCount = mode === "single" ? 1 : 2;
  const currentIndex = answers.slice(0, questionCount).findIndex(answer => answer === null);
  const terminalWrongIndex = answers.slice(0, questionCount).findIndex(answer => answer === "incorrect");
  const allCorrect = answers.slice(0, questionCount).length === questionCount && answers.slice(0, questionCount).every(answer => answer === "correct");
  const conceptsReady = selectedConcepts.length > 0 || somethingElse;
  const finalUnderstanding = stage === "complete" ? "complete" : stage === "absent" ? "absent" : stage === "concepts" || stage === "submitted" ? (decision === "yes" ? revised : initial) : "";

  const resetLearningGap = () => {
    setSelectedConcepts([]);
    setSomethingElse(false);
    setSomethingElseText("");
  };

  const reset = (nextMode: Mode = mode) => {
    setMode(nextMode);
    setInitial("");
    setStage("initial");
    setAnswers([null, null]);
    setSelectedAnswers([null, null]);
    setDecision(null);
    setRevised("");
    setWrongOrigin(null);
    resetLearningGap();
  };

  const chooseInitial = (value: Understanding) => {
    if (stage !== "initial") return;
    setInitial(value);
    if (value === "absent") {
      setStage("absent");
      setAnswers([null, null]);
      setSelectedAnswers([null, null]);
      return;
    }
    setStage("questions");
  };

  // Multi-question production flow permits changing the initial response or
  // selecting Absent until the first question attempt is made. Keep this
  // control unavailable in Legacy Single mode, where the response is locked
  // once its question has opened.
  const changeSequenceInitialBeforeAttempt = (value: Understanding) => {
    const noAttemptsYet = answers.slice(0, questionCount).every(answer => answer === null);
    if (mode !== "sequence" || stage !== "questions" || !noAttemptsYet || currentIndex !== 0) return;
    setInitial(value);
    if (value === "absent") {
      setAnswers([null, null]);
      setSelectedAnswers([null, null]);
      resetLearningGap();
      setStage("absent");
    }
  };

  const answerQuestion = (optionIndex: number) => {
    if (stage !== "questions" || currentIndex < 0 || currentIndex >= questionCount) return;
    const question = sampleQuestions[currentIndex];
    const result: AnswerState = question.options[optionIndex]?.correct ? "correct" : "incorrect";
    const nextAnswers = [...answers];
    const nextSelected = [...selectedAnswers];
    nextAnswers[currentIndex] = result;
    nextSelected[currentIndex] = optionIndex;
    setAnswers(nextAnswers);
    setSelectedAnswers(nextSelected);

    if (result === "incorrect") {
      setWrongOrigin(initial || null);
      resetLearningGap();
      setStage(initial === "complete" ? "wrong-reselect" : "concepts");
      return;
    }

    if (nextAnswers.slice(0, questionCount).every(answer => answer === "correct")) {
      if (initial === "complete") setStage("complete");
      else setStage("decision");
    }
  };

  const chooseDecision = (value: Exclude<Decision, null>) => {
    if (stage !== "decision") return;
    setDecision(value);
    resetLearningGap();
    if (value === "yes") {
      setInitial("");
      setRevised("");
      setStage("corrected-selection");
    } else {
      setStage("concepts");
    }
  };

  const chooseRevised = (value: Exclude<Understanding, "absent">) => {
    const enteringConcepts = stage === "corrected-selection";
    if (!enteringConcepts && !(stage === "concepts" && decision === "yes")) return;
    setInitial(value);
    setRevised(value);
    // Production keeps the student's selected learning-gap details while they
    // switch between Partial and Didn't understand in the corrected state.
    if (enteringConcepts) resetLearningGap();
    if (value === "complete") setStage("complete");
    else setStage("concepts");
  };

  const chooseWrongRecovery = (value: "partial" | "not-understood") => {
    const enteringConcepts = stage === "wrong-reselect" && wrongOrigin === "complete";
    const switchingAfterWrong = stage === "concepts" && terminalWrongIndex >= 0 && wrongOrigin !== null;
    if (!enteringConcepts && !switchingAfterWrong) return;
    setInitial(value);
    // Keep the original wrong-answer origin as the authority for this branch.
    // Production permits switching Partial/Didn't understand after a terminal
    // wrong answer; it does not reopen the question or erase selected concepts.
    if (enteringConcepts) resetLearningGap();
    setStage("concepts");
  };

  const toggleConcept = (value: string) => {
    setSelectedConcepts(current => current.includes(value) ? current.filter(item => item !== value) : [...current, value]);
  };

  const conceptSummary = [
    ...selectedConcepts,
    ...(somethingElse ? [`Something else${somethingElseText.trim() ? `: ${somethingElseText.trim()}` : ""}`] : []),
  ].join(", ") || "Not selected";

  const status = useMemo(() => {
    if (stage === "complete") return "Your understanding has been confirmed";
    if (stage === "submitted") return "Your response is ready for your teacher";
    if (stage === "absent") return "Marked as absent";
    if (stage === "decision") return "One quick confirmation";
    if (stage === "corrected-selection") return "Please update your response";
    if (stage === "wrong-reselect") return "Please tell us how well you understood";
    if (stage === "concepts") return conceptsReady ? "Your learning support details are ready" : "Select what you found difficult";
    if (stage === "questions") return `Question ${Math.max(1, currentIndex + 1)} of ${questionCount}`;
    return "How well did you understand today's lesson?";
  }, [stage, currentIndex, questionCount, conceptsReady]);

  const changeMode = (nextMode: Mode) => reset(nextMode);

  return (
    <section className="st-loop-section" id="st-loop1-demo">
      <div className="st-section-heading">
        <div>
          <span className="st-eyebrow">A LOOK AT THE STUDENT EXPERIENCE</span>
          <h3>What your child does after a lesson</h3>
          <p>Try the same simple steps a student follows after class. Choose an answer and see how the next step changes.</p>
        </div>
        <span className="st-demo-pill"><i /> SAMPLE EXPERIENCE · NOTHING IS SAVED</span>
      </div>

      <div className="st-student-demo">
        <div className="st-student-demo-main">
          <div className="st-student-appbar">
            <div className="st-student-appmark">TP</div>
            <div><b>Daily lesson feedback</b><small>Class 8 · Mathematics · Today's lesson</small></div>
            <span className="st-sample-label">SAMPLE</span>
          </div>

          <div className="st-student-lesson">
            <span className="st-student-eyebrow">TODAY'S LESSON</span>
            <h4>Equivalent Fractions</h4>
            <p>Chapter: Fractions <span>•</span> Topic: Finding equivalent fractions</p>
          </div>

          {stage === "initial" && (
            <div className="st-student-question">
              <span className="st-student-step">YOUR RESPONSE</span>
              <h4>How well did you understand today's lesson?</h4>
              <p>Choose the option that best describes how you feel.</p>
              <div className="st-student-choice-list">
                {(["complete", "partial", "not-understood", "absent"] as Understanding[]).map(value => (
                  <button type="button" key={value} className={`st-student-choice st-student-choice--${value}`} onClick={() => chooseInitial(value)}>
                    <span className="st-student-choice-icon">{value === "complete" ? "✓" : value === "partial" ? "◐" : value === "not-understood" ? "?" : "—"}</span>
                    <span><b>{labels[value]}</b><small>{value === "complete" ? "I understood the lesson clearly." : value === "partial" ? "I understood some parts, but need help with a few things." : value === "not-understood" ? "I need the lesson to be explained again." : "I was not present for this lesson."}</small></span>
                    <span className="st-student-choice-arrow">›</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {stage === "questions" && currentIndex >= 0 && (
            <div className="st-student-question">
              {mode === "sequence" && answers.slice(0, questionCount).every(answer => answer === null) && currentIndex === 0 && (
                <div className="st-student-before-attempt" aria-label="Change your response before the first question">
                  <span>Before you begin, you can update your response</span>
                  <div>
                    {(["complete", "partial", "not-understood", "absent"] as Understanding[]).map(value => (
                      <button type="button" key={value} aria-pressed={initial === value} className={initial === value ? "is-selected" : ""} onClick={() => changeSequenceInitialBeforeAttempt(value)}>{labels[value]}</button>
                    ))}
                  </div>
                </div>
              )}
              <div className="st-student-question-progress"><span>{mode === "single" ? "QUICK CHECK" : `QUESTION ${currentIndex + 1} OF ${questionCount}`}</span><div><i style={{ width: `${((currentIndex + 1) / questionCount) * 100}%` }} /></div></div>
              <span className="st-student-step">CHECK YOUR UNDERSTANDING</span>
              <h4>{sampleQuestions[currentIndex].title}</h4>
              <p>{sampleQuestions[currentIndex].kind} · {sampleQuestions[currentIndex].topic}</p>
              <div className="st-student-answer-options">
                {sampleQuestions[currentIndex].options.map((option, index) => (
                  <button type="button" key={`${currentIndex}-${option.label}`} onClick={() => answerQuestion(index)}>
                    <span>{option.label}</span><b>{option.text}</b><i>›</i>
                  </button>
                ))}
              </div>
              <small className="st-student-helper">Choose one answer to continue.</small>
            </div>
          )}

          {stage === "wrong-reselect" && (
            <div className="st-student-question st-student-feedback-state">
              <span className="st-student-step">LET'S CHECK AGAIN</span>
              <h4>That's okay. Learning takes practice.</h4>
              <p>Your answer suggests that this topic may need a little more attention. How well did you understand the lesson?</p>
              <div className="st-student-choice-list st-student-choice-list--compact">
                <button type="button" className="st-student-choice" onClick={() => chooseWrongRecovery("partial")}><span className="st-student-choice-icon">◐</span><span><b>I partially understood.</b><small>I need help with some parts.</small></span><span className="st-student-choice-arrow">›</span></button>
                <button type="button" className="st-student-choice" onClick={() => chooseWrongRecovery("not-understood")}><span className="st-student-choice-icon">?</span><span><b>I didn't understand.</b><small>I need the lesson explained again.</small></span><span className="st-student-choice-arrow">›</span></button>
              </div>
            </div>
          )}

          {stage === "decision" && (
            <div className="st-student-question st-student-feedback-state">
              <span className="st-student-step">ONE QUICK CONFIRMATION</span>
              <h4>Your answers show that you may have understood more than you first selected.</h4>
              <p>Would you like to update your response?</p>
              <div className="st-student-decision-actions">
                <button type="button" onClick={() => chooseDecision("yes")}>Yes, update my response</button>
                <button type="button" onClick={() => chooseDecision("no")}>No, keep my original response</button>
              </div>
            </div>
          )}

          {stage === "corrected-selection" && (
            <div className="st-student-question st-student-feedback-state">
              <span className="st-student-step">UPDATE YOUR RESPONSE</span>
              <h4>How well did you understand the lesson?</h4>
              <p>Please choose again. You can change your choice between the two learning responses.</p>
              <div className="st-student-choice-list st-student-choice-list--compact">
                <button type="button" className="st-student-choice" onClick={() => chooseRevised("complete")}><span className="st-student-choice-icon">✓</span><span><b>I completely understood.</b><small>I understood the lesson clearly.</small></span><span className="st-student-choice-arrow">›</span></button>
                <button type="button" className="st-student-choice" onClick={() => chooseRevised("partial")}><span className="st-student-choice-icon">◐</span><span><b>I partially understood.</b><small>I need help with some parts.</small></span><span className="st-student-choice-arrow">›</span></button>
                <button type="button" className="st-student-choice" onClick={() => chooseRevised("not-understood")}><span className="st-student-choice-icon">?</span><span><b>I didn't understand.</b><small>I need the lesson explained again.</small></span><span className="st-student-choice-arrow">›</span></button>
              </div>
            </div>
          )}

          {stage === "concepts" && (
            <div className="st-student-question st-student-feedback-state">
              <span className="st-student-step">LET YOUR TEACHER KNOW</span>
              <h4>Which part would you like help with?</h4>
              <p>Select one or more topics. This helps your teacher understand where you need support.</p>
              {terminalWrongIndex >= 0 && wrongOrigin !== null && (
                <div className="st-student-response-switch" aria-label="Update your understanding response">
                  <span>Your understanding</span>
                  <div>
                    <button type="button" aria-pressed={initial === "partial"} className={initial === "partial" ? "is-selected" : ""} onClick={() => chooseWrongRecovery("partial")}>I partially understood</button>
                    <button type="button" aria-pressed={initial === "not-understood"} className={initial === "not-understood" ? "is-selected" : ""} onClick={() => chooseWrongRecovery("not-understood")}>I didn't understand</button>
                  </div>
                </div>
              )}
              {decision === "yes" && revised !== "" && revised !== "complete" && (
                <div className="st-student-response-switch" aria-label="Change your updated response">
                  <span>You can still update this response</span>
                  <div>
                    <button type="button" aria-pressed={revised === "partial"} className={revised === "partial" ? "is-selected" : ""} onClick={() => chooseRevised("partial")}>I partially understood</button>
                    <button type="button" aria-pressed={revised === "not-understood"} className={revised === "not-understood" ? "is-selected" : ""} onClick={() => chooseRevised("not-understood")}>I didn't understand</button>
                  </div>
                </div>
              )}
              <div className="st-student-concept-options">
                {conceptOptions.map(item => <button type="button" key={item} className={selectedConcepts.includes(item) ? "is-selected" : ""} onClick={() => toggleConcept(item)}>{selectedConcepts.includes(item) ? "✓ " : "+ "}{item}</button>)}
              </div>
              <label className="st-student-something-else"><input type="checkbox" checked={somethingElse} onChange={event => { setSomethingElse(event.target.checked); if (!event.target.checked) setSomethingElseText(""); }} /> Something else</label>
              {somethingElse && <textarea value={somethingElseText} onChange={event => setSomethingElseText(event.target.value)} placeholder="Tell your teacher a little more (optional)" rows={2} />}
              <div className="st-student-submit-row">
                <span>{conceptsReady ? "Your selection is ready." : "Select at least one topic or Something else."}</span>
                <button type="button" disabled={!conceptsReady} onClick={() => setStage("submitted")}>Continue</button>
              </div>
            </div>
          )}

          {stage === "absent" && (
            <div className="st-student-result st-student-result--neutral"><span>✓</span><h4>Thanks for letting us know.</h4><p>Your absence has been noted for this lesson. No learning questions are needed.</p></div>
          )}

          {(stage === "complete" || stage === "submitted") && (
            <div className="st-student-result"><span>✓</span><h4>{stage === "complete" ? "Thank you for sharing!" : "Your response is ready for your teacher."}</h4><p>{stage === "complete" ? "Your answers support the understanding you selected. This sample shows how a clear learning signal can be shared." : "Your selected topics help your teacher see where you would like more support. This is a sample screen; nothing has been submitted."}</p></div>
          )}

          <div className="st-student-demo-footer">
            <span>Sample student screen · No student information is used</span>
            <button type="button" onClick={() => reset()}>Start again</button>
          </div>
        </div>

        <aside className="st-demo-side">
          <div className={`st-demo-status st-demo-status--${stage === "complete" || stage === "submitted" ? "success" : stage === "concepts" || stage === "wrong-reselect" ? "attention" : stage === "absent" ? "neutral" : "active"}`}>
            <span>{stage === "complete" ? "✓" : stage === "absent" ? "—" : stage === "concepts" || stage === "wrong-reselect" ? "!" : "•"}</span>
            <div><small>WHAT HAPPENS NEXT</small><b>{status}</b></div>
          </div>
          <div className="st-demo-side-card">
            <span className="st-student-step">COUNSELLOR PREVIEW</span>
            <h4>See how each answer guides the next step</h4>
            <div className="st-demo-side-row"><small>Student's response</small><b>{initial ? labels[initial] : "Not selected yet"}</b></div>
            <div className="st-demo-side-row"><small>Question progress</small><b>{mode === "single" ? "One question" : "Two short questions"} · {answers.slice(0, questionCount).filter(Boolean).length}/{questionCount} answered</b></div>
            <div className="st-demo-side-row"><small>Answer result</small><b>{terminalWrongIndex >= 0 ? `Question ${terminalWrongIndex + 1} needs attention` : allCorrect ? "All answers correct" : "Waiting for the student's answer"}</b></div>
            <div className="st-demo-side-row"><small>Final response</small><b>{finalUnderstanding ? labels[finalUnderstanding as Understanding] : stage === "decision" ? "Waiting for the student's choice" : "In progress"}</b></div>
            <div className="st-demo-side-row"><small>Topics selected</small><b>{stage === "concepts" || stage === "submitted" ? conceptSummary : stage === "complete" ? "No further details required" : "Not reached yet"}</b></div>
            <div className="st-demo-side-row"><small>Teacher's next step</small><b>{stage === "complete" ? "Review the lesson feedback" : stage === "submitted" ? "Review the selected topics" : stage === "concepts" ? conceptsReady ? "Waiting for the student to continue" : "Waiting for topic selection" : stage === "absent" ? "No follow-up from this response" : stage === "decision" ? "Wait for the student's choice" : "Follow the student's next answer"}</b></div>
            <p>This is a sample explanation for parents, not a real student record or submitted teacher alert.</p>
          </div>
          <div className="st-demo-mode">
            <span>SHOW A DIFFERENT SAMPLE</span>
            <div>
              <button type="button" className={mode === "single" ? "is-active" : ""} onClick={() => changeMode("single")}>One question</button>
              <button type="button" className={mode === "sequence" ? "is-active" : ""} onClick={() => changeMode("sequence")}>Two-question check</button>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
