import { getSupabaseClient } from "../../../supabaseClient";
import type { TeacherCrossQuestionDraft } from "../components/TeacherDailyLogCrossQuestionBuilder";

export type DailyLogGeminiContext = {
  chapter: string;
  topic: string;
  concepts: string[];
  className: string;
  subjectName: string;
  sectionName: string;
  assignmentId: string;
  questionTypes: [TeacherCrossQuestionDraft["questionType"], TeacherCrossQuestionDraft["questionType"]];
};

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function hasTeacherEnteredQuestion(questions: TeacherCrossQuestionDraft[]): boolean {
  // A type selection alone is not question content. This lets Assistance initialise
  // the two requested formats without treating the empty templates as teacher edits.
  return questions.some((q) => Boolean(
    q.questionText.trim() || q.imageFile || q.options.some((v) => v.trim()) ||
    q.correctIndex.trim() || q.acceptedAnswers.some((v) => v.trim())
  ));
}

export async function generateDailyLogGeminiQuestions(
  context: DailyLogGeminiContext
): Promise<TeacherCrossQuestionDraft[]> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured. You can still enter Cross Questions manually.");
  const { data, error } = await supabase.functions.invoke("tp-daily-log-gemini-v8", {
    body: {
      chapter: context.chapter,
      topic: context.topic,
      concepts: context.concepts,
      class_name: context.className,
      subject_name: context.subjectName,
      section_name: context.sectionName,
      assignment_id: context.assignmentId,
      question_types: context.questionTypes,
    },
  });
  if (error) throw new Error("Question preparation is temporarily unavailable.");
  if (!data || !Array.isArray(data.questions) || data.questions.length !== 2) {
    throw new Error("The prepared questions could not be verified. Please retry or use Manual entry.");
  }

  const questions = data.questions.map((raw: any, index: number): TeacherCrossQuestionDraft => {
    const type = cleanText(raw?.question_type).toUpperCase();
    const expectedType = context.questionTypes[index];
    if (type !== expectedType) throw new Error(`Question ${index + 1} did not match the selected ${expectedType} format. Please retry.`);
    const questionText = cleanText(raw?.question_text);
    if (!questionText) throw new Error(`Question ${index + 1} is missing its question text.`);
    if (questionText.length > 1000) throw new Error(`Question ${index + 1} is too long. Please retry.`);
    if (type === "MCQ") {
      const options = Array.isArray(raw.options) ? raw.options.map(cleanText) : [];
      const correctIndex = String(raw.correct_index ?? "");
      if (options.length !== 4 || options.some((v: string) => !v) || new Set(options.map((v: string) => v.toLocaleLowerCase())).size !== 4 || !["0", "1", "2", "3"].includes(correctIndex)) {
        throw new Error(`Question ${index + 1} could not be verified. Please retry.`);
      }
      return { questionType: "MCQ", questionText, imageFile: null, options, correctIndex, acceptedAnswers: [] };
    }
    if (type === "TRUE_FALSE") {
      const correctIndex = String(raw.correct_index ?? "");
      if (!["0", "1"].includes(correctIndex)) throw new Error(`Question ${index + 1} could not be verified. Please retry.`);
      return { questionType: "TRUE_FALSE", questionText, imageFile: null, options: [], correctIndex, acceptedAnswers: [] };
    }
    if (type === "ONE_WORD") {
      const acceptedAnswers = Array.isArray(raw.accepted_answers) ? raw.accepted_answers.map(cleanText).filter(Boolean) : [];
      if (!acceptedAnswers.length || acceptedAnswers.some((v: string) => v.split(/\s+/u).length !== 1) || new Set(acceptedAnswers.map((v: string) => v.toLocaleLowerCase())).size !== acceptedAnswers.length) throw new Error(`Question ${index + 1} could not be verified. Please retry.`);
      return { questionType: "ONE_WORD", questionText, imageFile: null, options: [], correctIndex: "", acceptedAnswers };
    }
    if (type === "FILL_UPS") {
      const acceptedAnswers = Array.isArray(raw.accepted_answers) ? raw.accepted_answers.map(cleanText).filter(Boolean) : [];
      const escaped = acceptedAnswers.length === 1 ? acceptedAnswers[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "";
      const matches = escaped ? (questionText.match(new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`, "giu")) ?? []).length : 0;
      if (acceptedAnswers.length !== 1 || matches !== 1) throw new Error(`Question ${index + 1} could not be verified. Please retry.`);
      return { questionType: "FILL_UPS", questionText, imageFile: null, options: [], correctIndex: "", acceptedAnswers };
    }
    throw new Error(`Question ${index + 1} has an unsupported format. Please retry.`);
  });
  const normalizedQuestionTexts = questions.map((q) => q.questionText.normalize("NFKC").replace(/\s+/gu, " ").trim().toLocaleLowerCase());
  if (new Set(normalizedQuestionTexts).size !== 2) throw new Error("The two prepared questions were duplicates. Please retry.");
  return questions;
}
