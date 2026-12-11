export type AdmissionGender = "Male" | "Female";
export interface AdmissionApplicantInput {
  studentName: string;
  age: number;
  gender: AdmissionGender;
  admissionClass: string;
  lastSchoolName: string;
  fatherName: string;
  fatherContact: string;
  fatherOccupation: string;
  motherName: string;
  motherContact: string;
  motherOccupation: string;
  parentSelections: {
    reasonsForChangingSchool: string[];
    missingFromCurrentSchool: string[];
    schoolChoicePriorities: string[];
    otherReasons: { changingSchool?: string; missingFromSchool?: string; schoolPriorities?: string };
    language?: "en" | "hi";
  };
}

export interface AdmissionQuestion {
  id: number;
  type: "single" | "multi" | "slider";
  title: string;
  options?: readonly string[];
  minSelect?: number;
  maxSelect?: number;
  min?: number;
  max?: number;
}

export type AdmissionAnswers = Record<number, unknown>;

export interface AdmissionReportSnapshot {
  schemaVersion: "admission-report-v1";
  reportVersion: number;
  questionnaireVersion: string;
  scoringEngineVersion: string;
  evidenceLabel: string;
  metrics: {
    dnaIndex: number;
    participationIndex: number;
    reliability: number;
    normalizedScores: Record<string, number>;
    strengths: string[];
    growthAreas: string[];
  };
  sections: Array<{
    id: number;
    title: string;
    status: "available" | "not-measured" | "not-configured" | "withheld";
    summary: string;
    details: string[];
  }>;
  answers: AdmissionAnswers;
  parentPsychology?: {
    selections: string[];
    priorities: string[];
    selectionGroups: Array<{ question: string; selections: string[] }>;
  };
}

export interface AdmissionHistoryRow {
  applicant_uuid: string;
  school_uuid: string;
  student_name: string;
  age: number;
  gender: AdmissionGender;
  admission_class: string;
  last_school_name: string | null;
  created_at: string;
  guardians?: Array<{
    guardian_name: string;
    relationship: string;
    contact_number: string | null;
    occupation: string | null;
  }>;
  latest_report?: AdmissionReportSnapshot | null;
}
