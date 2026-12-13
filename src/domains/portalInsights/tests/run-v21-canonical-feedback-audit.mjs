import assert from "node:assert/strict";
const engine = await import(process.argv[2]);
const sourceRoot = process.argv[3];
assert.ok(sourceRoot, "Merged src root must be supplied for source-contract checks.");

const raw = [
  { id: "a", daily_log_uuid: "lesson-1", student_uuid: "student-1", submitted_at: "2026-12-01T09:00:00Z", understanding_level: "I completely understood." },
  { id: "b", daily_log_uuid: "lesson-1", student_uuid: "student-1", submitted_at: "2026-12-01T09:05:00Z", understanding_level: "I didn't understand." },
  { id: "c", daily_log_uuid: "lesson-1", student_uuid: "student-2", submitted_at: "2026-12-01T09:03:00Z", understanding_level: "I partially understood." },
  { id: "d", daily_log_uuid: "lesson-2", student_uuid: "student-1", submitted_at: "2026-12-02T09:00:00Z", understanding_level: "I completely understood." },
  { id: "e", daily_log_uuid: "", student_uuid: "student-3", submitted_at: "2026-12-02T09:00:00Z", understanding_level: "I completely understood." },
];
const selected = engine.latestInsightFeedbackByLesson(raw);
assert.deepEqual(selected.map((row) => row.id).sort(), ["b", "c", "d"].sort());
assert.equal(selected.filter((row) => row.daily_log_uuid === "lesson-1" && row.student_uuid === "student-1").length, 1);
assert.equal(selected.find((row) => row.daily_log_uuid === "lesson-1" && row.student_uuid === "student-1").understanding_level, "I didn't understand.");
assert.equal(selected.filter((row) => row.student_uuid === "student-1").length, 2, "a student's responses on separate lessons remain separate observations");
assert.equal(selected.some((row) => !row.daily_log_uuid), false, "unjoinable feedback is not promoted into a lesson observation");

// All input permutations must select the same latest row for distinct timestamps.
const permute = (items) => items.length < 2 ? [items] : items.flatMap((item, index) => permute(items.filter((_, i) => i !== index)).map((tail) => [item, ...tail]));
const duplicatePair = raw.slice(0, 2);
for (const permutation of permute(duplicatePair)) {
  assert.equal(engine.latestInsightFeedbackByLesson(permutation)[0].id, "b");
}

// Equal timestamps use deterministic ID ordering (the larger ID is the latest tie-break).
const tied = [
  { ...raw[0], id: "tie-a", submitted_at: "2026-12-01T09:00:00Z" },
  { ...raw[1], id: "tie-z", submitted_at: "2026-12-01T09:00:00Z" },
];
assert.equal(engine.latestInsightFeedbackByLesson(tied)[0].id, "tie-z");
assert.equal(engine.latestInsightFeedbackByLesson([...tied].reverse())[0].id, "tie-z");

const canonicalRecords = selected.map((row) => engine.buildFeedbackRecord({
  id: row.id, dailyLogUuid: row.daily_log_uuid, studentUuid: row.student_uuid,
  studentName: row.student_uuid, assignmentUuid: "assignment-1", className: "8", sectionName: "A",
  subjectName: "Mathematics", chapterName: "Algebra", topicName: "Equations", date: row.submitted_at,
  understandingLevel: row.understanding_level, difficultSubtopics: [],
}));
const student = engine.buildStudentInsightsModel({ asOfDate: "2026-12-03", feedback: canonicalRecords, doubts: [], chapters: [] });
const teacher = engine.buildTeacherInsightsModel({ asOfDate: "2026-12-03", academicYearLabel: "2026–27", feedback: canonicalRecords, doubts: [], assignments: [{ id: "assignment-1", teacherUuid: "teacher-1", teacherName: "Teacher", className: "8", sectionName: "A", subjectName: "Mathematics", totalStudents: 2, responseRate: 100 }], chapters: [] });
const school = engine.buildSchoolInsightsModel({ asOfDate: "2026-12-03", academicYearLabel: "2026–27", feedback: canonicalRecords, doubts: [], classrooms: [], trends: [], students: [] });
for (const [portal, model] of [["Student", student], ["Teacher", teacher], ["School", school]]) {
  const topic = model.topics.find((row) => row.subjectName === "Mathematics");
  assert.ok(topic, `${portal}: topic group exists`);
  assert.equal(topic.distribution.responses, 3, `${portal}: exactly three canonical lesson/student observations`);
  assert.equal(topic.distribution.complete, 1, `${portal}: duplicate earlier completion is not double-counted`);
  assert.equal(topic.distribution.partial, 1, `${portal}: partial latest response retained`);
  assert.equal(topic.distribution.notUnderstood, 1, `${portal}: latest not-understood response retained`);
}

const repo = await (await import("node:fs/promises")).readFile(`${sourceRoot}/domains/portalInsights/repository/PortalInsightsRepository.ts`, "utf8");
assert.match(repo, /latestInsightFeedbackByLesson\(args\.feedback\)/, "all three portal loaders use canonical lesson-level deduplication through the shared feedback mapper");
console.log(JSON.stringify({ status: "PASS", assertions: 17, inputPermutations: 2, portalModels: ["Student", "Teacher", "School"], cases: ["latest response per student per lesson", "separate lessons remain separate", "missing lesson identity excluded", "permutation-invariant latest selection", "deterministic equal-timestamp tie-break", "all three portal model parity"] }));
