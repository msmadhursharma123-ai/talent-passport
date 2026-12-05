import { admissionQuestions } from "../data/admissionQuestionnaire";
import type { AdmissionAnswers, AdmissionApplicantInput, AdmissionReportSnapshot } from "../models/AdmissionModels";
import { calculateAdmissionTalentScores } from "./AdmissionScoringEngine";
import { generateAdmissionPassport } from "./AdmissionPassportEngine";

const QUESTIONNAIRE_VERSION = "admission-parent-questionnaire-v1";
const SCORING_ENGINE_VERSION = "admission-scoring-parity-v1";

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function buildApplicantDNAReport(
  answers: AdmissionAnswers,
  parentSelections?: AdmissionApplicantInput["parentSelections"]
): AdmissionReportSnapshot {
  const scores = calculateAdmissionTalentScores(answers);
  const metrics = generateAdmissionPassport(scores, answers);
  const interests = strings(answers[4]);
  const developmentAreas = strings(answers[6]);
  const goals = strings(answers[10]);
  const freeTime = String(answers[5] ?? "Not provided");
  const participation = String(answers[9] ?? "Not provided");
  const respondent = String(answers[1] ?? "Parent");
  const respondentLabel: Record<string, string> = {
    Parent: "Parent-reported",
    Student: "Student-reported",
    Teacher: "Teacher-reported",
    Guardian: "Guardian-reported",
  };
  const evidenceLabel = `${respondentLabel[respondent] ?? "Respondent-reported"} preliminary profile`;
  const sixCore = ["Leadership", "Collaboration", "Creativity", "CriticalThinking", "Confidence", "Communication"];
  const otherReasonEntries = [
    ["changingSchool", parentSelections?.otherReasons?.changingSchool],
    ["missingFromSchool", parentSelections?.otherReasons?.missingFromSchool],
    ["schoolPriorities", parentSelections?.otherReasons?.schoolPriorities],
  ] as const;
  const rawGroups = [
    { question: "Why are you considering changing schools?", selections: parentSelections?.reasonsForChangingSchool ?? [] },
    { question: "What is missing in your current school?", selections: parentSelections?.missingFromCurrentSchool ?? [] },
    { question: "What matters most when choosing a school?", selections: parentSelections?.schoolChoicePriorities ?? [] },
  ];
  const groups = rawGroups.map((group, index) => {
    const otherText = String(otherReasonEntries[index][1] ?? "").trim();
    const selected = group.selections.filter(value => value !== "Other");
    return { ...group, selections: otherText && group.selections.includes("Other") ? [...selected, `Other: ${otherText}`] : selected };
  });
  const selections = groups.flatMap(group => group.selections);
  const priorityRules: Array<[RegExp, string]> = [
    [/academic|teaching quality|learning outcomes|conceptual understanding|qualified teachers|results/i, "Academic improvement"],
    [/individual attention|personal attention|teacher interaction|student care|child's needs|supportive teacher/i, "Individual attention"],
    [/confidence|communication|personality|leadership|holistic development|practical skills|extracurricular|sports|competitions|creativity/i, "Confidence development"],
    [/safe|safety|discipline|values|supportive school environment|positive learning environment/i, "Safety and discipline"],
    [/infrastructure|facilities|transport|management|affordable fees|location|value for money/i, "Facilities, convenience and value"],
    [/relocation|family circumstances|better-suited|current arrangement/i, "Family circumstances and school fit"],
  ];
  // Keep priority ordering canonical and identical to the database validator.
  // Parent checkbox click order must never make a valid submission fail.
  const priorities = priorityRules
    .filter(([pattern]) => selections.some(selection => pattern.test(selection)))
    .map(([, label]) => label);

  const sections: AdmissionReportSnapshot["sections"] = [
    { id: 1, title: "Live Talent Passport", status: "available", summary: "Preliminary applicant discovery snapshot based on the submitted questionnaire.", details: [`DNA index: ${metrics.dnaIndex}/100`, `This is a ${evidenceLabel.toLowerCase()}, not a verified student assessment.`] },
    { id: 2, title: "Talent DNA Intelligence", status: "available", summary: `Six core capabilities are highlighted; all eight original scoring dimensions are retained. Signals are ${evidenceLabel.toLowerCase()}.`, details: [...sixCore.map(k => `${k}: ${metrics.normalizedScores[k]}/100`), `Additional dimensions — Resilience: ${metrics.normalizedScores.Resilience}/100`, `Entrepreneurship: ${metrics.normalizedScores.Entrepreneurship}/100`] },
    { id: 3, title: "Strength Intelligence", status: "available", summary: "Highest questionnaire-derived signals, not verified strengths.", details: metrics.strengths.length ? metrics.strengths : ["Not enough mapped responses to identify strengths."] },
    { id: 4, title: "Growth Intelligence", status: "available", summary: "Respondent-selected areas they would most like the school to help develop.", details: developmentAreas.length ? developmentAreas : ["No development priorities supplied."] },
    { id: 5, title: "Learning Intelligence (Classroom Understanding)", status: "available", summary: "Respondent-reported interests and preferred activities; classroom understanding has not been assessed.", details: [`Most free-time activity: ${freeTime}`, `Enjoyed activities: ${interests.join(", ") || "Not provided"}`] },
    { id: 6, title: "Learning Consistency", status: "not-measured", summary: "Not measured at enquiry. Requires longitudinal classroom feedback and learning evidence after enrolment.", details: ["No consistency score is generated from parent answers."] },
    { id: 7, title: "Comparative Intelligence (Benchmark Analysis)", status: "withheld", summary: "Comparison withheld until a comparable cohort and measurement method are available.", details: ["No applicant percentile or rank is inferred from this questionnaire."] },
    { id: 8, title: "School Benchmark (School Positioning)", status: "not-configured", summary: "School-specific verified benchmark data is not configured for this report.", details: ["Global framework constants are not presented as school results."] },
    { id: 9, title: "Profile Distinctiveness (Talent Distinctiveness)", status: "available", summary: "Descriptive combination of reported interests and signals; no rarity claim is made.", details: [`Interest combination: ${interests.join(" · ") || "Not provided"}`, `Top questionnaire signals: ${metrics.strengths.join(", ") || "Not available"}`] },
    { id: 10, title: "Relative Standing (Class Peer Position)", status: "withheld", summary: "No class-peer position is assigned to a prospective applicant.", details: ["A fair comparison requires equivalent assessment data from the same measurement instrument."] },
    { id: 11, title: "Personal Growth Action Plan", status: "available", summary: "Initial counselling prompts derived from respondent priorities.", details: (goals.length ? goals : developmentAreas).slice(0, 5).map(x => `Explore school opportunities connected to: ${x}`) },
    { id: 12, title: "90-Day Growth Plan (Build → Apply → Prove)", status: "available", summary: "Suggested discussion framework; not a prediction or guaranteed outcome.", details: ["Build: agree one development focus with the family.", "Apply: identify a suitable school activity or practice opportunity.", "Prove: define observable evidence and a review date."] },
    { id: 13, title: "Year-End Growth Targets", status: "available", summary: "Proposed targets to agree after counselling and baseline assessment.", details: ["Set measurable targets after teacher observation and an appropriate baseline.", "Do not treat questionnaire scores as predicted year-end results."] },
    { id: 14, title: "Evidence Goals (Make Growth Visible)", status: "available", summary: "Evidence that could validate future development.", details: ["Teacher observations", "Student work, projects or performances", "Participation records", "Repeated assessment and reflection"] },
    { id: 15, title: "Participation Readiness", status: "available", summary: "Interest and self-reported participation signals, not a verified readiness assessment.", details: [`Competition participation response: ${participation}`, `Questionnaire participation index: ${metrics.participationIndex}/100`, "Confirm readiness through a counselling conversation and later observation."] },
  ];

  return {
    schemaVersion: "admission-report-v1",
    reportVersion: 1,
    questionnaireVersion: QUESTIONNAIRE_VERSION,
    scoringEngineVersion: SCORING_ENGINE_VERSION,
    evidenceLabel,
    metrics: {
      dnaIndex: metrics.dnaIndex,
      participationIndex: metrics.participationIndex,
      reliability: metrics.reliability,
      normalizedScores: metrics.normalizedScores,
      strengths: metrics.strengths,
      growthAreas: metrics.growthAreas,
    },
    sections,
    answers,
    parentPsychology: { selections, priorities, selectionGroups: groups },
  };
}

export const ADMISSION_QUESTIONNAIRE_VERSION = QUESTIONNAIRE_VERSION;
export const ADMISSION_SCORING_ENGINE_VERSION = SCORING_ENGINE_VERSION;
export const ADMISSION_QUESTIONNAIRE_DEFINITION = admissionQuestions;
