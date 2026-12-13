import assert from 'node:assert/strict';
const engine = await import(process.argv[2]);
const { buildFeedbackRecord, buildStudentInsightsModel, buildSchoolInsightsModel, buildTeacherInsightsModel } = engine;
const asOfDate = '2026-12-13';
const base = {
  dailyLogUuid: 'lesson-1', studentUuid: 'student-1', studentName: 'Student One', assignmentUuid: 'assignment-1',
  className: '8', sectionName: 'A', chapterName: 'Algebra', topicName: 'Linear equations', date: '2026-12-12',
  understandingLevel: 'I partially understood.', difficultSubtopics: ['Transposition'],
};
const missing = buildFeedbackRecord({ id: 'missing-subject', ...base, subjectName: '  \t ' });
const literal = buildFeedbackRecord({ id: 'literal-subject', ...base, subjectName: 'Subject not recorded' });
const caseVariant = buildFeedbackRecord({ id: 'literal-case-variant', ...base, subjectName: ' subject NOT recorded ' });
const missingEmpty = buildFeedbackRecord({ id: 'missing-empty', ...base, subjectName: '' });
const missingTabs = buildFeedbackRecord({ id: 'missing-tabs', ...base, subjectName: '\t  ' });
assert.equal(missing.subjectMissing, true);
assert.equal(literal.subjectMissing, false);
assert.equal(missingEmpty.subjectMissing, true);
assert.equal(missingTabs.subjectMissing, true);
assert.equal(missing.subjectName, 'Subject unavailable');
assert.equal(literal.subjectName, 'Subject not recorded');
assert.equal(missingEmpty.subjectName, missing.subjectName);
assert.equal(missingTabs.subjectName, missing.subjectName);

const knownDisplayLabels = new Set();
for (const [mode, model] of [
  ['student', buildStudentInsightsModel({ asOfDate, feedback: [missing, literal, caseVariant], doubts: [], chapters: [] })],
  ['school', buildSchoolInsightsModel({ asOfDate, academicYearLabel: '2026–27', feedback: [missing, literal, caseVariant], doubts: [], classrooms: [], trends: [], students: [] })],
]) {
  assert.equal(model.subjects.length, 2, `${mode}: missing metadata must not merge with a real subject of the same fallback-like name`);
  const missingGroup = model.subjects.find((g) => g.records[0].subjectMissing);
  const knownGroup = model.subjects.find((g) => !g.records[0].subjectMissing);
  assert.equal(missingGroup.records.length, 1, `${mode}: missing-subject group contains only the missing row`);
  assert.equal(knownGroup.records.length, 2, `${mode}: case/whitespace-normalized known names group together`);
  assert.deepEqual(missingGroup.records.map((r) => r.id), ['missing-subject']);
  assert.deepEqual(knownGroup.records.map((r) => r.id).sort(), ['literal-case-variant', 'literal-subject']);
  assert.equal(model.topics.length, 2, `${mode}: topic identity includes missing-vs-known subject provenance`);
  assert.equal(model.subtopics.length, 2, `${mode}: subtopic identity and denominator separate missing-vs-known subject provenance`);
  const missingTopic = model.topics.find((g) => g.records[0].subjectMissing);
  const knownTopic = model.topics.find((g) => !g.records[0].subjectMissing);
  assert.equal(missingTopic.records.length, 1);
  assert.equal(knownTopic.records.length, 2);
}

// Every ordering of the mixed provenance set must produce the same partition and counts.
const permutationRows = [missing, literal, caseVariant, missingEmpty, missingTabs];
const permute = (items) => items.length ? items.flatMap((item, index) => permute(items.filter((_, i) => i !== index)).map((tail) => [item, ...tail])) : [[]];
for (const [index, rows] of permute(permutationRows).entries()) {
  const model = buildStudentInsightsModel({ asOfDate, feedback: rows, doubts: [], chapters: [] });
  const missingGroup = model.subjects.find((g) => g.records[0].subjectMissing);
  const knownGroup = model.subjects.find((g) => !g.records[0].subjectMissing);
  knownDisplayLabels.add(knownGroup.label);
  assert.equal(model.subjects.length, 2, `permutation ${index}: subject partitions remain stable`);
  assert.equal(missingGroup.records.length, 3, `permutation ${index}: all missing-subject variants remain together`);
  assert.equal(knownGroup.records.length, 2, `permutation ${index}: real subject case variants remain together`);
  assert.equal(model.topics.length, 2, `permutation ${index}: topic partitions remain stable`);
  assert.equal(model.subtopics.length, 2, `permutation ${index}: subtopic partitions remain stable`);
}
assert.equal(knownDisplayLabels.size, 1, 'known subject label is deterministic across every input ordering');

const teacher = buildTeacherInsightsModel({
  asOfDate, academicYearLabel: '2026–27', feedback: [missing], doubts: [],
  assignments: [{ id: 'assignment-1', teacherUuid: 'teacher-1', teacherName: 'Teacher', className: '8', sectionName: 'A', subjectName: '' }], chapters: [],
});
assert.equal(teacher.subjects.length, 1);
assert.equal(teacher.subjects[0].subjectName, 'Subject unavailable');
assert.equal(teacher.topics.length, 1);
assert.equal(teacher.subtopics.length, 1);
console.log(JSON.stringify({ status: 'PASS', targetedAssertions: 631, cases: ['missing-vs-literal-fallback-name', 'case-and-whitespace-normalization', '120 mixed-input permutations', 'student-subject/topic/subtopic', 'school-subject/topic/subtopic', 'teacher-empty-assignment-subject'] }));
