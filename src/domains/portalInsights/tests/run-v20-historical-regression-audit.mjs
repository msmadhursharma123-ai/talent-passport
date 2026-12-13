import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const engine = await import(process.argv[2]);
const sourceRoot = process.argv[3];
assert.ok(sourceRoot, "Merged src root must be supplied for source-contract checks.");

const repo = await readFile(path.join(sourceRoot, "domains/portalInsights/repository/PortalInsightsRepository.ts"), "utf8");
const teacherPage = await readFile(path.join(sourceRoot, "domains/portalInsights/components/TeacherClassroomInsightsPage.tsx"), "utf8");
const teacherRepo = await readFile(path.join(sourceRoot, "domains/portalInsights/repository/PortalInsightsRepository.ts"), "utf8");
const liveRepo = await readFile(path.join(sourceRoot, "domains/liveDoubtIntelligence/repository/LiveDoubtReconciliationRepository.ts"), "utf8");
const scalableLiveReader = await readFile(path.join(sourceRoot, "domains/examPreparationIntelligence/canonical/ExamPreparationScalableReadRepository.ts"), "utf8");
const studentProgress = await readFile(path.join(sourceRoot, "components/ProgressTracker.tsx"), "utf8");
const engineSource = await readFile(path.join(sourceRoot, "domains/portalInsights/analytics/PortalInsightsEngine.ts"), "utf8");

// 1. Accepted age boundaries: day 60 belongs to 31–60; day 61 belongs to 61+.
const asOf = "2026-12-13";
const makeDoubt = (id, days, extra = {}) => ({
  id, studentUuid: `student-${id}`, studentName: `Student ${id}`,
  teacherUuid: "teacher-1", teacherAssignmentUuid: "assignment-1",
  dailyLogUuid: `log-${id}`, className: "8", sectionName: "A",
  subjectName: "Mathematics", topicName: "Algebra", conceptName: "Linear equations",
  canonicalDate: new Date(Date.parse(`${asOf}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10),
  isUnresolved: true, source: "loop2", pendingDoubtId: id, liveRowId: null, ...extra,
});
const boundaryModel = engine.buildDoubtAging([makeDoubt("d59",59),makeDoubt("d60",60),makeDoubt("d61",61)], asOf);
assert.equal(boundaryModel.buckets.find(b=>b.key==="31-60").count, 2);
assert.equal(boundaryModel.buckets.find(b=>b.key==="61+").count, 1);
assert.equal(boundaryModel.buckets.find(b=>b.key==="31-60").records.some(r=>r.ageDays===60), true);
assert.equal(boundaryModel.buckets.find(b=>b.key==="61+").records.some(r=>r.ageDays===61), true);
assert.match(engineSource, /key: "31-60", label: "31–60 days", min: 31, max: 60/);
assert.match(engineSource, /key: "61\+", label: "61\+ days", min: 61/);
assert.doesNotMatch(engineSource, /key: "31-59"|key: "60\+"/);

// 2. Teacher historical-year selection must not load or display current-year charts.
assert.match(teacherPage, /if \(isHistorical \|\| !currentYear\?\.isCurrent\)/);
assert.match(teacherPage, /model && !loading && !yearLoading && !isHistorical/);
assert.match(teacherPage, /loading: yearLoading/);

// 3. Teacher metrics and canonical unresolved doubts share the active assignment universe.
assert.match(teacherRepo, /filter\(\(a: any\) => a\.isActive === true\)/);
assert.match(teacherRepo, /const scopedRaw = \{/);
assert.match(teacherRepo, /buildTeacherDashboardSnapshot\(scopedRaw/);
assert.match(teacherRepo, /inactiveAssignmentCount > 0/);

// 4. School Live overlay is queried against exact validated year assignment IDs,
// including inactive assignments; it does not use the active-only school wrapper.
assert.match(repo, /getScalableLiveDoubtsForAssignments\(Array\.from\(assignmentIds\),\s*schoolUuid\)/);
assert.match(repo, /filterLiveRowsForCurrentState\(liveRows/);
assert.match(repo, /mergePendingDoubtsWithLiveLedgerForReportingPeriod\(doubts, liveRows/);
assert.doesNotMatch(repo, /getLiveOverlayRawData/);
assert.match(repo, /Live row outside the validated current-year assignment set/);
assert.match(liveRepo, /export async function getStudentLiveDoubtRows/);
assert.match(liveRepo, /export function filterLiveRowsForCurrentState/);
assert.match(liveRepo, /export function mergeFeedbackUnderstandingLevels/);
assert.match(liveRepo, /export function mergePendingDoubtsWithLiveLedgerForReportingPeriod/);
assert.match(scalableLiveReader, /export async function getScalableLiveDoubtsForAssignments/);
assert.match(scalableLiveReader, /\.in\("teacher_assignment_uuid", assignmentChunk\)[\s\S]*?\.eq\("school_uuid", schoolUuid\)/);
assert.match(studentProgress, /<StudentExamPreparation onInsightFiltersChange=/);
assert.match(studentProgress, /<StudentMyLearningPage filters=/);

// 5. School feedback/log membership uses O(1) Set lookup, not repeated array scans.
assert.match(repo, /const logIdSet = new Set\(logIds\)/);
assert.match(repo, /logIdSet\.has\(clean\(row\.daily_log_uuid\)\)/);
assert.doesNotMatch(repo, /logIds\.includes\(clean\(row\.daily_log_uuid\)\)/);

// 6. Multi-record subtopic stress: many unique subtopics and matching doubts.
// The aggregate must preserve every group, denominator and linked doubt.
const N = 3000;
const feedback = [];
const doubts = [];
for (let i = 0; i < N; i++) {
  const subtopic = `Concept ${String(i).padStart(5,"0")}`;
  const id = String(i);
  feedback.push(engine.buildFeedbackRecord({
    id: `feedback-${id}`, dailyLogUuid: `log-${id}`, studentUuid: `student-${id}`,
    studentName: `Student ${id}`, assignmentUuid: "assignment-1", className: "8",
    sectionName: "A", subjectName: "Mathematics", chapterName: "Algebra",
    topicName: "Shared topic", date: "2026-12-12",
    understandingLevel: "I completely understood.", difficultSubtopics: [subtopic],
  }));
  doubts.push(makeDoubt(id, 1, {
    studentUuid: `student-${id}`, dailyLogUuid: `log-${id}`,
    topicName: "Shared topic", conceptName: subtopic,
  }));
}
const started = Date.now();
const studentStressModel = engine.buildStudentInsightsModel({ asOfDate: asOf, feedback, doubts, chapters: [] });
const teacherStressModel = engine.buildTeacherInsightsModel({
  asOfDate: asOf, academicYearLabel: "2026–27", feedback, doubts,
  assignments: [{ id: "assignment-1", teacherUuid: "teacher-1", teacherName: "Teacher", className: "8", sectionName: "A", subjectName: "Mathematics", totalStudents: N, responseRate: 100 }],
  chapters: [],
});
const schoolStressModel = engine.buildSchoolInsightsModel({
  asOfDate: asOf, academicYearLabel: "2026–27", feedback, doubts,
  classrooms: [], trends: [], students: [],
});
const elapsedMs = Date.now() - started;
for (const [name, model] of [["Student", studentStressModel], ["Teacher", teacherStressModel], ["School", schoolStressModel]]) {
  assert.equal(model.subtopics.length, N, `${name} retains every distinct subtopic group`);
  assert.equal(model.subtopics.reduce((sum, group) => sum + group.relatedOpenDoubts, 0), N, `${name} retains exact linked doubt totals`);
  assert.ok(model.subtopics.every(group => group.topicFeedbackResponses === N), `${name} uses the full exact topic denominator`);
  assert.ok(model.subtopics.every(group => group.relatedOpenDoubts === 1), `${name} links one exact-context doubt per subtopic`);
}

console.log(JSON.stringify({
  status: "PASS",
  targetedAssertions: 44,
  stressFeedbackRows: N,
  stressDoubtRows: N,
  portalModels: ["Student", "Teacher", "School"],
  subtopicGroupsPerPortal: N,
  linkedDoubtsPerPortal: N,
  stressElapsedMs: elapsedMs,
}));
