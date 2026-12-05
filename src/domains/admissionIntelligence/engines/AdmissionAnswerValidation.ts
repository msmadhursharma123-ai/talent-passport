import { admissionQuestions } from "../data/admissionQuestionnaire";
import type { AdmissionQuestion, AdmissionAnswers } from "../models/AdmissionModels";

const QUESTION_IDS = [1, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export function validateAdmissionAnswer(question: AdmissionQuestion, answer: unknown): boolean {
  if (question.type === "single") {
    return typeof answer === "string" && (question.options ?? []).includes(answer);
  }
  if (question.type === "multi") {
    if (!Array.isArray(answer)) return false;
    const values = answer as unknown[];
    const min = question.minSelect ?? 0;
    const max = question.maxSelect ?? Number.POSITIVE_INFINITY;
    if (values.length < min || values.length > max) return false;
    if (!values.every(value => typeof value === "string" && (question.options ?? []).includes(value))) return false;
    return new Set(values).size === values.length;
  }
  if (question.type === "slider") {
    return typeof answer === "number" && Number.isInteger(answer) &&
      answer >= (question.min ?? 1) && answer <= (question.max ?? 10);
  }
  return false;
}

export function validateAdmissionAnswers(answers: AdmissionAnswers): string[] {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    return ["Questionnaire answers must be an object."];
  }
  const keys = Object.keys(answers);
  if (keys.length !== QUESTION_IDS.length || QUESTION_IDS.some(id => !Object.prototype.hasOwnProperty.call(answers, id))) {
    return ["Complete all nine questionnaire questions before submitting."];
  }
  const errors: string[] = [];
  for (const question of admissionQuestions as readonly AdmissionQuestion[]) {
    if (!validateAdmissionAnswer(question, answers[question.id])) {
      errors.push(`Question ${question.id} has an invalid or incomplete answer.`);
    }
  }
  return errors;
}
