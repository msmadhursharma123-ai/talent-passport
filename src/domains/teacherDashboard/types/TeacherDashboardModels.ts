import type { TeacherAssignment } from "../../teacherIntelligence/types/TeacherAssignment";
import type { SchoolAcademicYear } from "../../academicYear/models/AcademicYearModels";
import type { PlannerRecord } from "../../planners/types/PlannerModels";

export type TeacherDashboardPeriodMode = "CURRENT_ACADEMIC_YEAR" | "ALL_TIME";
export type TeacherDashboardSourceState = "LOADED" | "EMPTY" | "DEGRADED";

export interface TeacherDashboardSourceStatus {
  assignments: TeacherDashboardSourceState;
  students: TeacherDashboardSourceState;
  dailyLogs: TeacherDashboardSourceState;
  feedback: TeacherDashboardSourceState;
  doubts: TeacherDashboardSourceState;
  planners: TeacherDashboardSourceState;
  liveOverlay: TeacherDashboardSourceState;
  warnings: string[];
}

export interface TeacherDashboardRawSnapshot {
  teacherUuid: string;
  teacherName: string;
  schoolUuid: string;
  periodMode: TeacherDashboardPeriodMode;
  academicYear: SchoolAcademicYear | null;
  academicYears: SchoolAcademicYear[];
  assignments: TeacherAssignment[];
  logs: any[];
  feedback: any[];
  doubts: any[];
  enrollments: any[];
  legacyStudents: any[];
  legacyRosterUsed: boolean;
  planners: PlannerRecord[];
  sourceStatus: TeacherDashboardSourceStatus;
  doubtsAvailable: boolean;
  plannersAvailable: boolean;
}

export interface TeacherDashboardAssignmentRow {
  assignmentUuid: string;
  className: string;
  sectionName: string;
  subjectName: string;
  teacherName: string;
  assignmentActive: boolean;
  totalStudents: number | null;
  dailyLogs: number;
  topicsTaught: number;
  subtopicsTaught: number;
  responseRate: number | null;
  understandingRate: number | null;
  partialUnderstandingRate: number | null;
  didntUnderstandRate: number | null;
  doubtRate: number | null;
  doubtsRaised: number | null;
  doubtsResolved: number | null;
  activeDoubts: number | null;
  doubtClosureRate: number | null;
  classHealthPercentage: number | null;
  lessonPlans: number | null;
  worksheets: number | null;
  unitTests: number | null;
  examPapers: number | null;
  eligibleStudentObservations: number | null;
  responseStudentObservations: number | null;
  completeStudentObservations: number | null;
  partialStudentObservations: number | null;
  didntUnderstandStudentObservations: number | null;
}

export interface TeacherDashboardChapterRow {
  chapterName: string;
  topicsTaught: number;
  subtopicsTaught: number;
  understandingRate: number | null;
  difficulty: "Low" | "Medium" | "High" | "Unavailable";
  doubtsRaised: number | null;
  doubtsResolved: number | null;
  activeDoubts: number | null;
  doubtClosureRate: number | null;
}

export interface TeacherDashboardTopicHistoryRow {
  assignmentUuid: string;
  chapterName: string;
  topicName: string;
  date: string;
  dailyLogUuid: string;
}

export interface TeacherDashboardSubtopicHistoryRow extends TeacherDashboardTopicHistoryRow {
  subtopicName: string;
}

export interface TeacherDashboardSnapshot {
  teacherUuid: string;
  teacherName: string;
  schoolUuid: string;
  periodMode: TeacherDashboardPeriodMode;
  academicYearId: string | null;
  academicYearCode: string | null;
  periodStartDate: string | null;
  periodEndDate: string | null;
  cards: {
    uniqueStudents: number | null;
    dailyLogs: number;
    activeDoubts: number | null;
    doubtClosureRate: number | null;
    topicsTaught: number;
    subtopicsTaught: number;
    lessonPlans: number | null;
    worksheets: number | null;
    unitTests: number | null;
    examPapers: number | null;
  };
  assignments: TeacherDashboardAssignmentRow[];
  availableAssignments: Array<{ assignmentUuid: string; className: string; sectionName: string; subjectName: string }>;
  topicHistory: TeacherDashboardTopicHistoryRow[];
  subtopicHistory: TeacherDashboardSubtopicHistoryRow[];
  chaptersByAssignment: Record<string, TeacherDashboardChapterRow[]>;
  unassignedChapterDoubtsByAssignment: Record<string, number | null>;
  unattributedPlannerDocuments: number;
  sourceStatus: TeacherDashboardSourceStatus;
  generatedAt: string;
}

export interface LoadTeacherDashboardInput {
  periodMode: TeacherDashboardPeriodMode;
  academicYear: SchoolAcademicYear | null;
}

export interface TeacherDashboardDataFilters {
  assignmentUuid: string | null;
  startDate: string;
  endDate: string;
}
