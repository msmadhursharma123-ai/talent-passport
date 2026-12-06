export interface StudentChapterBreakdownFilters {
  subjectName: string;
  startDate?: string;
  endDateExclusive?: string;
}

export interface StudentChapterBreakdownRow {
  chapterName: string;
  subjectName: string;
  className: string;
  sectionName: string;
  academicYearId: string;
  academicYearLabel: string;
  assignmentUuid: string;
  rowKey: string;
  topicsTaught: number;
  subtopicsTaught: number;
  understandingRate: number | null;
  doubtsRaised: number;
  doubtsResolved: number;
  activeDoubts: number;
  doubtClosureRate: number;
}

export interface StudentChapterBreakdownSnapshot {
  rows: StudentChapterBreakdownRow[];
  generatedAt: string;
}
