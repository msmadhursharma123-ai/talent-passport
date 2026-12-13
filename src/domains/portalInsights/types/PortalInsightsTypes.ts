import type { CanonicalExamPreparationRow } from "../../examPreparationIntelligence/canonical/ExamPreparationTypes";

export type UnderstandingBand = "complete" | "partial" | "not_understood" | "unclassified";
export type InsightAttentionLabel = "Needs attention" | "Worth revisiting" | "Going well" | "Lower reported difficulty" | "Limited feedback";

export interface InsightFeedbackRecord {
  id: string;
  dailyLogUuid: string;
  studentUuid: string;
  studentName: string;
  assignmentUuid: string;
  className: string;
  sectionName: string;
  subjectName: string;
  subjectMissing: boolean;
  chapterName: string;
  topicName: string;
  date: string;
  understandingLevel: string;
  band: UnderstandingBand;
  difficultSubtopics: string[];
  note: string;
}

export interface InsightLogRecord {
  id: string;
  assignmentUuid: string;
  className: string;
  sectionName: string;
  subjectName: string;
  chapterName: string;
  topicName: string;
  date: string;
  conceptsCovered: string[];
}

export interface InsightAssignmentRecord {
  id: string;
  teacherUuid: string;
  teacherName: string;
  className: string;
  sectionName: string;
  subjectName: string;
  totalStudents?: number | null;
  responseRate?: number | null;
}

export interface InsightDistribution {
  complete: number;
  partial: number;
  notUnderstood: number;
  unclassified: number;
  responses: number;
  distinctStudents: number;
}

export interface InsightGroup {
  key: string;
  label: string;
  subjectName: string;
  subjectKey: string;
  subjectMissing: boolean;
  className: string;
  sectionName: string;
  topicName: string;
  chapterName: string;
  responseCoveragePercent?: number | null;
  eligibleStudents?: number | null;
  difficultyPercent?: number | null;
  attentionLabel?: InsightAttentionLabel;
  distribution: InsightDistribution;
  difficultSubtopics: number;
  records: InsightFeedbackRecord[];
}

export interface InsightSubtopicGroup {
  key: string;
  label: string;
  subjectName: string;
  subjectKey: string;
  subjectMissing: boolean;
  className: string;
  sectionName: string;
  topicName: string;
  chapterName: string;
  displayLabel: string;
  feedbackResponses: number;
  distinctStudents: number;
  topicFeedbackResponses: number;
  topicDistinctStudents: number;
  difficultySharePercent: number | null;
  attentionLabel: InsightAttentionLabel;
  relatedOpenDoubts: number;
  records: InsightFeedbackRecord[];
}

export interface InsightDoubtRecord {
  id: string;
  subjectKey: string;
  subjectMissing: boolean;
  studentUuid: string;
  studentName: string;
  teacherUuid: string | null;
  teacherAssignmentUuid: string;
  dailyLogUuid: string | null;
  className: string;
  sectionName: string;
  subjectName: string;
  topicName: string;
  conceptName: string;
  canonicalDate: string;
  ageDays: number | null;
  source: CanonicalExamPreparationRow["source"];
}

export interface InsightDoubtBucket {
  key: string;
  label: string;
  count: number;
  records: InsightDoubtRecord[];
}

export interface InsightChapterRecord {
  key: string;
  chapterName: string;
  subjectName: string;
  subjectKey: string;
  subjectMissing: boolean;
  displayLabel: string;
  assignmentUuid?: string;
  className?: string;
  sectionName?: string;
  understandingRate: number | null;
  doubtsRaised: number | null;
  doubtsResolved: number | null;
  activeDoubts: number | null;
  doubtClosureRate: number | null;
}

export interface InsightClassroomRecord {
  key: string;
  subjectKey: string;
  subjectMissing: boolean;
  assignmentUuid: string;
  className: string;
  sectionName: string;
  subjectName: string;
  teacherName: string;
  totalStudents: number;
  responses: number;
  absent: number;
  responseRate: number | null;
  complete: number;
  partial: number;
  notUnderstood: number;
  understandingRate: number | null;
  partialUnderstandingRate: number | null;
  didntUnderstandRate: number | null;
  doubtsAsked: number | null;
  activeDoubts: number | null;
}

export interface InsightTrendPoint {
  date: string;
  label: string;
  complete: number;
  partial: number;
  notUnderstood: number;
  responses: number;
  unclassified?: number;
  understandingRate: number | null;
}

export interface InsightStudentAttentionGroup {
  key: "1-2" | "3-5" | "6+";
  label: string;
  count: number;
  students: Array<{ studentUuid: string; studentName: string; className: string; sectionName: string; subjectName: string; unresolvedDoubts: number; topics: string[] }>;
}

export interface PortalInsightsModel {
  mode: "student" | "teacher" | "school";
  asOfDate: string;
  academicYearLabel: string;
  periodLabel: string;
  feedbackAvailable: boolean;
  doubtsAvailable: boolean;
  warnings: string[];
  subjects: InsightGroup[];
  topics: InsightGroup[];
  subtopics: InsightSubtopicGroup[];
  chapters: InsightChapterRecord[];
  classrooms: InsightClassroomRecord[];
  trends: InsightTrendPoint[];
  doubtBuckets: InsightDoubtBucket[];
  allDoubts: InsightDoubtRecord[];
  totalUnresolvedDoubts: number;
  unagedDoubts: number;
  studentAttention: InsightStudentAttentionGroup[];
}
