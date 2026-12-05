import { getSupabaseClient } from "../../../supabaseClient";
import { requireSchoolIdentity } from "../../../services/identityService";
import { admissionQuestions } from "../data/admissionQuestionnaire";
import { ADMISSION_OPTION_MAPPING } from "../data/admissionTalentFramework";
import type { AdmissionApplicantInput, AdmissionHistoryRow, AdmissionReportSnapshot } from "../models/AdmissionModels";
import { ADMISSION_QUESTIONNAIRE_VERSION, ADMISSION_SCORING_ENGINE_VERSION, buildApplicantDNAReport } from "../engines/ApplicantDNAEngine";
import { validateAdmissionAnswers } from "../engines/AdmissionAnswerValidation";

function requireContext() {
  const school = requireSchoolIdentity();
  if (!school.schoolUuid) throw new Error("School identity is missing its school UUID.");
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured. Admissions cannot be saved.");
  return { schoolUuid: school.schoolUuid, supabase };
}



function isValidReportSnapshot(value: any): value is AdmissionReportSnapshot {
  if (!value || value.schemaVersion !== "admission-report-v1") return false;
  if (!Array.isArray(value.sections) || value.sections.length !== 15) return false;
  if (!value.metrics || !value.metrics.normalizedScores || typeof value.metrics.normalizedScores !== "object") return false;
  if (Object.keys(value.metrics.normalizedScores).length !== 8) return false;
  if (![value.metrics.dnaIndex, value.metrics.participationIndex, value.metrics.reliability].every((n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 100)) return false;
  if (typeof value.evidenceLabel !== "string" || !value.evidenceLabel.endsWith("preliminary profile")) return false;
  if (!Array.isArray(value.metrics.strengths) || !Array.isArray(value.metrics.growthAreas)) return false;
  if (!Number.isFinite(Number(value.metrics.dnaIndex)) || !Number.isFinite(Number(value.metrics.participationIndex)) || !Number.isFinite(Number(value.metrics.reliability))) return false;
  const expected = ["Communication","Leadership","Creativity","CriticalThinking","Collaboration","Confidence","Resilience","Entrepreneurship"];
  if (expected.some(key => !Number.isFinite(Number(value.metrics.normalizedScores[key])) || Number(value.metrics.normalizedScores[key]) < 0 || Number(value.metrics.normalizedScores[key]) > 100)) return false;
  if (!value.answers || typeof value.answers !== "object" || Array.isArray(value.answers)) return false;
  if (value.parentPsychology !== undefined && value.parentPsychology !== null) {
    const psychology = value.parentPsychology;
    if (!psychology || !Array.isArray(psychology.selections) || !psychology.selections.every((item: unknown) => typeof item === "string") ||
        !Array.isArray(psychology.priorities) || !psychology.priorities.every((item: unknown) => typeof item === "string") ||
        !Array.isArray(psychology.selectionGroups) || psychology.selectionGroups.length !== 3 ||
        !psychology.selectionGroups.every((group: any) => group && typeof group.question === "string" && Array.isArray(group.selections) && group.selections.every((item: unknown) => typeof item === "string"))) return false;
  }
  return value.sections.every((section: any, index: number) =>
    section && section.id === index + 1 && typeof section.title === "string" &&
    typeof section.summary === "string" && Array.isArray(section.details)
  );
}

function normalizePhone(value: string): string | null {
  if (!value) return null;
  if (!/^\d+$/.test(value)) {
    throw new Error("Enter digits only for the contact number.");
  }
  return value;
}

export async function createAdmissionApplication(
  applicant: AdmissionApplicantInput,
  answers: Record<number, unknown>,
  report: AdmissionReportSnapshot,
  idempotencyKey: string
): Promise<{ applicantUuid: string; reportUuid: string }> {
  const answerErrors = validateAdmissionAnswers(answers);
  if (answerErrors.length) throw new Error(answerErrors.join(" "));
  const parentSelections = applicant.parentSelections;
  if (!parentSelections || !Array.isArray(parentSelections.reasonsForChangingSchool) || !Array.isArray(parentSelections.missingFromCurrentSchool) || !Array.isArray(parentSelections.schoolChoicePriorities) || !parentSelections.otherReasons || typeof parentSelections.otherReasons !== "object") {
    throw new Error("Complete the parent expectation questions before continuing.");
  }
  const parentQuestionKeys = ["reasonsForChangingSchool", "missingFromCurrentSchool", "schoolChoicePriorities"] as const;
  if (Object.keys(parentSelections.otherReasons).some(key => !["changingSchool", "missingFromSchool", "schoolPriorities"].includes(key))) {
    throw new Error("A parent Other response contains an unexpected field.");
  }
  const allowedParentOptions = [
    ["I want better academic performance and stronger learning outcomes for my child.", "I feel my child is not receiving enough individual attention and support.", "I want my child to develop confidence, communication and overall personality.", "I am looking for a safer, more disciplined and supportive school environment.", "Due to a relocation, family circumstances or dissatisfaction with the current arrangement, I need a better-suited school.", "Other"],
    ["Better teaching quality, academic support and conceptual understanding.", "More personal attention, regular teacher interaction and understanding of my child's needs.", "More opportunities in sports, competitions, creativity, leadership and extracurricular activities.", "Better communication, confidence-building, discipline and emotional development.", "Better infrastructure, facilities, transport, safety or overall school management.", "Other"],
    ["Strong academics, qualified teachers and consistent academic results.", "Individual attention, student care and a supportive teacher-student relationship.", "Holistic development, confidence, communication, leadership and practical skills.", "Safety, discipline, values and a positive learning environment.", "Affordable fees, convenient location, transport and good overall value for money.", "Other"],
  ];
  parentQuestionKeys.forEach((key, index) => {
    const values = parentSelections[key];
    if (values.length !== new Set(values).size || values.some(value => !allowedParentOptions[index].includes(value))) throw new Error("A parent expectation selection is invalid.");
    const otherKey = (["changingSchool", "missingFromSchool", "schoolPriorities"] as const)[index];
    const rawOtherText = parentSelections.otherReasons[otherKey];
    if (rawOtherText !== undefined && typeof rawOtherText !== "string") throw new Error("An Other explanation must be text.");
    const otherText = String(rawOtherText ?? "").trim();
    if (values.includes("Other") && (!otherText || otherText.length > 500)) throw new Error("Please enter the reason selected under Other (maximum 500 characters).");
    if (!values.includes("Other") && otherText) throw new Error("Clear the Other explanation or select Other.");
  });
  const reportAnswersMatch = admissionQuestions.every(question =>
    JSON.stringify(report.answers?.[question.id]) === JSON.stringify(answers[question.id])
  );
  const expectedParentPsychology = buildApplicantDNAReport(answers, applicant.parentSelections).parentPsychology;
  const parentPsychologyMatches = JSON.stringify(report.parentPsychology) === JSON.stringify(expectedParentPsychology);
  if (!isValidReportSnapshot(report) || !reportAnswersMatch || !parentPsychologyMatches ||
      report.questionnaireVersion !== ADMISSION_QUESTIONNAIRE_VERSION ||
      report.scoringEngineVersion !== ADMISSION_SCORING_ENGINE_VERSION) {
    throw new Error("The DNA report does not match the validated questionnaire answers and calculation version.");
  }
  if (!applicant.studentName.trim() || applicant.studentName.trim().length > 120) throw new Error("Student name is required and must be at most 120 characters.");
  if (!Number.isInteger(applicant.age) || applicant.age < 6 || applicant.age > 17) throw new Error("Applicant age must be between 6 and 17.");
  if (!("Male" === applicant.gender || "Female" === applicant.gender)) throw new Error("Invalid applicant gender.");
  if (!/^(1st|2nd|3rd|4th|5th|6th|7th|8th|9th|10th|11th|12th)$/.test(applicant.admissionClass)) throw new Error("Invalid admission class.");
  const { schoolUuid, supabase } = requireContext();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) throw new Error("Your login session could not be verified. Please sign in again.");

  const guardians = [
    {
      relationship: "Father",
      guardian_name: applicant.fatherName.trim(),
      contact_number: normalizePhone(applicant.fatherContact),
      occupation: applicant.fatherOccupation.trim() || null,
    },
    {
      relationship: "Mother",
      guardian_name: applicant.motherName.trim(),
      contact_number: normalizePhone(applicant.motherContact),
      occupation: applicant.motherOccupation.trim() || null,
    },
  ].filter(g => g.guardian_name || g.contact_number || g.occupation);

  const questionnaireDefinition = {
    version: ADMISSION_QUESTIONNAIRE_VERSION,
    questions: admissionQuestions,
    scoringEngineVersion: ADMISSION_SCORING_ENGINE_VERSION,
    scoringMapping: ADMISSION_OPTION_MAPPING,
  };

  const { data, error } = await (supabase as any).rpc("admission_create_application", {
    p_school_uuid: schoolUuid,
    p_applicant: {
      student_name: applicant.studentName.trim(),
      age: applicant.age,
      gender: applicant.gender,
      admission_class: applicant.admissionClass,
      last_school_name: applicant.lastSchoolName.trim() || null,
    },
    p_guardians: guardians,
    p_questionnaire_version: ADMISSION_QUESTIONNAIRE_VERSION,
    p_questionnaire_definition: questionnaireDefinition,
    p_answers: answers,
    p_report_snapshot: report,
    p_client_submission_key: idempotencyKey,
  });

  if (error) throw new Error(error.message || "Unable to save the admission application.");
  const result = Array.isArray(data) ? data[0] : data;
  if (!result?.applicant_uuid || !result?.report_uuid) {
    throw new Error("The database did not return the saved applicant and report identifiers.");
  }
  return { applicantUuid: result.applicant_uuid, reportUuid: result.report_uuid };
}

export interface AdmissionHistoryQuery {
  offset: number;
  limit: number;
  search?: string;
  admissionClass?: string;
  createdAfter?: string;
  createdBeforeExclusive?: string;
}

export interface AdmissionHistoryPage {
  rows: AdmissionHistoryRow[];
  total: number;
}

export async function loadAdmissionHistory(queryInput: AdmissionHistoryQuery): Promise<AdmissionHistoryPage> {
  const { schoolUuid, supabase } = requireContext();
  const offset = Math.max(0, Math.floor(queryInput.offset));
  const limit = Math.min(100, Math.max(1, Math.floor(queryInput.limit)));
  let query = (supabase as any)
    .from("admission_applicants")
    .select("applicant_uuid,school_uuid,student_name,age,gender,admission_class,last_school_name,created_at", { count: "exact" })
    .eq("school_uuid", schoolUuid)
    .order("created_at", { ascending: false })
    .order("applicant_uuid", { ascending: true });

  const search = (queryInput.search ?? "").trim();
  if (search) query = query.ilike("student_name", `%${search}%`);
  if (queryInput.admissionClass && queryInput.admissionClass !== "ALL") {
    query = query.eq("admission_class", queryInput.admissionClass);
  }
  if (queryInput.createdAfter) query = query.gte("created_at", queryInput.createdAfter);
  if (queryInput.createdBeforeExclusive) query = query.lt("created_at", queryInput.createdBeforeExclusive);

  const { data: page, error, count } = await query.range(offset, offset + limit - 1);
  if (error) throw new Error(error.message || "Unable to load admission history.");
  const rows = (page ?? []) as AdmissionHistoryRow[];
  if (!rows.length) return { rows: [], total: count ?? 0 };

  const ids = rows.map(row => row.applicant_uuid);
  const [guardianResult, reportResult] = await Promise.all([
    (supabase as any).from("admission_applicant_guardians")
      .select("applicant_uuid,guardian_name,relationship,contact_number,occupation")
      .eq("school_uuid", schoolUuid).in("applicant_uuid", ids),
    (supabase as any).from("admission_dna_reports")
      .select("applicant_uuid,report_snapshot,created_at,report_version")
      .eq("school_uuid", schoolUuid).in("applicant_uuid", ids)
      .order("report_version", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);
  if (guardianResult.error) throw new Error(guardianResult.error.message || "Unable to load guardian details.");
  if (reportResult.error) throw new Error(reportResult.error.message || "Unable to load saved DNA reports.");

  const guardianMap = new Map<string, AdmissionHistoryRow["guardians"]>();
  const reportMap = new Map<string, AdmissionReportSnapshot>();
  (guardianResult.data ?? []).forEach((guardian: any) => {
    guardianMap.set(guardian.applicant_uuid, [...(guardianMap.get(guardian.applicant_uuid) ?? []), guardian]);
  });
  (reportResult.data ?? []).forEach((saved: any) => {
    if (!reportMap.has(saved.applicant_uuid) && isValidReportSnapshot(saved.report_snapshot)) {
      reportMap.set(saved.applicant_uuid, saved.report_snapshot);
    }
  });

  return {
    rows: rows.map(row => ({
      ...row,
      guardians: guardianMap.get(row.applicant_uuid) ?? [],
      latest_report: reportMap.get(row.applicant_uuid) ?? null,
    })),
    total: count ?? rows.length,
  };
}

export async function loadAdmissionReport(reportUuid: string): Promise<AdmissionReportSnapshot> {
  const { schoolUuid, supabase } = requireContext();
  const { data, error } = await (supabase as any)
    .from("admission_dna_reports")
    .select("report_snapshot")
    .eq("school_uuid", schoolUuid)
    .eq("report_uuid", reportUuid)
    .maybeSingle();
  if (error) throw new Error(error.message || "Unable to load the saved DNA report.");
  if (!data?.report_snapshot) throw new Error("The requested saved report was not found.");
  if (!isValidReportSnapshot(data.report_snapshot)) {
    throw new Error("The saved DNA report is incomplete or uses an unsupported report version.");
  }
  return data.report_snapshot as AdmissionReportSnapshot;
}
