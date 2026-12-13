import assert from 'node:assert/strict';
let assertions = 0;
const check = (condition, message) => { assertions++; assert.ok(condition, message); };
const equal = (actual, expected, message) => { assertions++; assert.deepEqual(actual, expected, message); };
const engine = await import(process.argv[2]);
const { buildFeedbackRecord, buildStudentInsightsModel, buildTeacherInsightsModel, buildSchoolInsightsModel } = engine;
const base = {
  studentName: 'Student', studentUuid: 'student-1', dailyLogUuid: 'lesson-1', assignmentUuid: 'assignment-1',
  className: '8', sectionName: 'A', subjectName: 'Mathematics', chapterName: 'Algebra', topicName: 'Linear equations',
  date: '2026-12-12', understandingLevel: 'I partially understood.',
};
const variants = ['Transposition', 'transposition', ' TRANSPOSITION ', '\tTransposition  ', ''];
const permute = (items) => items.length ? items.flatMap((item, index) => permute(items.filter((_, i) => i !== index)).map((tail) => [item, ...tail])) : [[]];
const duplicatePairs = permute(variants.slice(0, 4));
let expectedRecord;
let expectedStudent;
let expectedTeacher;
let expectedSchool;
for (const [index, values] of duplicatePairs.entries()) {
  const record = buildFeedbackRecord({ id: 'row-1', ...base, difficultSubtopics: values });
  const student = buildStudentInsightsModel({ asOfDate: '2026-12-13', feedback: [record], doubts: [], chapters: [] });
  const teacher = buildTeacherInsightsModel({ asOfDate: '2026-12-13', academicYearLabel: '2026–27', feedback: [record], doubts: [], assignments: [{ id: 'assignment-1', teacherUuid: 't1', teacherName: 'Teacher', className: '8', sectionName: 'A', subjectName: 'Mathematics' }], chapters: [] });
  const school = buildSchoolInsightsModel({ asOfDate: '2026-12-13', academicYearLabel: '2026–27', feedback: [record], doubts: [], classrooms: [], trends: [], students: [] });
  const snapshot = {
    normalizedSubtopics: record.difficultSubtopics,
    student: student.subtopics.map((g) => ({ label: g.label, displayLabel: g.displayLabel, responses: g.feedbackResponses })),
    teacher: teacher.subtopics.map((g) => ({ label: g.label, displayLabel: g.displayLabel, responses: g.feedbackResponses })),
    school: school.subtopics.map((g) => ({ label: g.label, displayLabel: g.displayLabel, responses: g.feedbackResponses })),
  };
  if (index === 0) {
    expectedRecord = record.difficultSubtopics;
    expectedStudent = snapshot.student;
    expectedTeacher = snapshot.teacher;
    expectedSchool = snapshot.school;
  }
  equal(record.difficultSubtopics, expectedRecord, `normalized labels invariant for within-record ordering ${index}`);
  equal(snapshot.student, expectedStudent, `Student subtopic labels invariant for within-record ordering ${index}`);
  equal(snapshot.teacher, expectedTeacher, `Teacher subtopic labels invariant for within-record ordering ${index}`);
  equal(snapshot.school, expectedSchool, `School subtopic labels invariant for within-record ordering ${index}`);
}
check(expectedRecord.length === 1, 'case/whitespace duplicates collapse to one normalized subtopic');
check(expectedRecord[0] === 'TRANSPOSITION', 'deterministic codepoint-minimum representative is selected after trim');

// Distinct subtopic order remains as originally selected; only duplicate representatives change.
const ordered = buildFeedbackRecord({ id: 'row-2', ...base, difficultSubtopics: ['Fractions', 'transposition', 'Geometry', 'Transposition'] });
equal(ordered.difficultSubtopics, ['Fractions', 'Transposition', 'Geometry'], 'distinct subtopic order is preserved while duplicate representative is deterministic');

// Missing/known subject identity remains intact while the same within-record duplicate correction is applied.
for (const subjectName of ['', 'Subject unavailable']) {
  const record = buildFeedbackRecord({ id: `subject-${subjectName || 'missing'}`, ...base, subjectName, difficultSubtopics: ['Transposition', 'transposition'] });
  const student = buildStudentInsightsModel({ asOfDate: '2026-12-13', feedback: [record], doubts: [], chapters: [] });
  check(student.subtopics.length === 1, `subject identity ${subjectName || '(missing)'} retains exactly one subtopic group`);
  check(student.subtopics[0].label === 'Transposition', `subject identity ${subjectName || '(missing)'} retains deterministic subtopic label`);
}
console.log(JSON.stringify({ status: 'PASS', assertions, permutations: duplicatePairs.length, portalModels: ['student','teacher','school'], cases: ['within-record-array-order', 'case-duplicates', 'whitespace-duplicates', 'distinct-selection-order-preserved', 'missing-vs-known-subject-regression'] }));
