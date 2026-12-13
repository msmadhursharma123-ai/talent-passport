import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
let assertionCount = 0;
const check = Object.fromEntries(['equal','notEqual','deepEqual','match'].map((name) => [name, (...args) => { assertionCount += 1; return assert[name](...args); }]));
const engine = await import(process.argv[2]);
const { buildFeedbackRecord, buildStudentInsightsModel, buildTeacherInsightsModel, buildSchoolInsightsModel, buildDoubtAging, insightSubjectKey, buildInsightSubjectOptions } = engine;
const asOfDate = '2026-12-13';
const base = {
  studentName: 'Student', assignmentUuid: 'assignment-1', className: '8', sectionName: 'A',
  chapterName: 'Algebra', topicName: 'Linear equations', date: '2026-12-12',
  understandingLevel: 'I partially understood.', difficultSubtopics: ['Transposition'],
};
const rows = [
  buildFeedbackRecord({ id: 'missing-a', dailyLogUuid: 'lesson-m1', studentUuid: 'student-m1', ...base, subjectName: '' }),
  buildFeedbackRecord({ id: 'missing-b', dailyLogUuid: 'lesson-m2', studentUuid: 'student-m2', ...base, subjectName: '  \t ' , difficultSubtopics: [' transposition '] }),
  buildFeedbackRecord({ id: 'known-fallback-a', dailyLogUuid: 'lesson-k1', studentUuid: 'student-k1', ...base, subjectName: 'Subject unavailable' }),
  buildFeedbackRecord({ id: 'known-fallback-b', dailyLogUuid: 'lesson-k2', studentUuid: 'student-k2', ...base, subjectName: ' subject UNAVAILABLE ' , difficultSubtopics: ['transposition '] }),
  buildFeedbackRecord({ id: 'known-marker', dailyLogUuid: 'lesson-marker', studentUuid: 'student-marker', ...base, subjectName: 'Subject unavailable · missing metadata' }),
  buildFeedbackRecord({ id: 'known-maths', dailyLogUuid: 'lesson-maths', studentUuid: 'student-maths', ...base, subjectName: 'Mathematics' }),
];

check.notEqual(insightSubjectKey('', true), insightSubjectKey('Subject unavailable', false), 'missing and literal fallback-name subject keys are distinct');
check.notEqual(insightSubjectKey('Subject unavailable · missing metadata', false), insightSubjectKey('', true), 'a literal subject matching the visible disambiguator remains a separate identity');
const permute = (items) => items.length ? items.flatMap((item, index) => permute(items.filter((_, i) => i !== index)).map((tail) => [item, ...tail])) : [[]];
const optionInputs = [
  { key: insightSubjectKey('', true), label: 'Subject unavailable', missing: true },
  { key: insightSubjectKey('Subject unavailable', false), label: 'Subject unavailable', missing: false },
  { key: insightSubjectKey('Subject unavailable · missing metadata', false), label: 'Subject unavailable · missing metadata', missing: false },
];
for (const ordered of permute(optionInputs)) {
  const options = buildInsightSubjectOptions(ordered);
  check.equal(new Set(options.map((option) => option.label.toLocaleLowerCase('en'))).size, 3, 'subject option labels remain unique even when a real subject matches the missing-metadata disambiguator');
  check.equal(options.filter((option) => option.missing).length, 1);
}

const permutations = permute(rows);
const snapshot = (model) => ({
  subjects: model.subjects.map((g) => ({ key: g.subjectKey, label: g.label, missing: g.subjectMissing, count: g.records.length })).sort((a,b) => a.key.localeCompare(b.key)),
  topics: model.topics.map((g) => ({ key: g.subjectKey, label: g.label, missing: g.subjectMissing, count: g.records.length })).sort((a,b) => a.key.localeCompare(b.key)),
  subtopics: model.subtopics.map((g) => ({ key: g.subjectKey, label: g.label, display: g.displayLabel, missing: g.subjectMissing, count: g.records.length, subject: g.subjectName })).sort((a,b) => a.key.localeCompare(b.key)),
});
let expectedStudent;
let expectedSchool;
let expectedTeacher;
for (const [index, permutation] of permutations.entries()) {
  const student = buildStudentInsightsModel({ asOfDate, feedback: permutation, doubts: [], chapters: [] });
  const school = buildSchoolInsightsModel({ asOfDate, academicYearLabel: '2026–27', feedback: permutation, doubts: [], classrooms: [], trends: [], students: [] });
  const teacher = buildTeacherInsightsModel({ asOfDate, academicYearLabel: '2026–27', feedback: permutation, doubts: [], assignments: [{ id: 'assignment-1', teacherUuid: 'teacher-1', teacherName: 'Teacher', className: '8', sectionName: 'A', subjectName: 'Mathematics' }, { id: 'assignment-missing', teacherUuid: 'teacher-1', teacherName: 'Teacher', className: '9', sectionName: 'A', subjectName: '' }, { id: 'assignment-known-fallback', teacherUuid: 'teacher-1', teacherName: 'Teacher', className: '9', sectionName: 'A', subjectName: 'Subject unavailable' }], chapters: [] });
  const s = snapshot(student), sc = snapshot(school), t = snapshot(teacher);
  if (index === 0) { expectedStudent = s; expectedSchool = sc; expectedTeacher = t; }
  check.deepEqual(s, expectedStudent, `Student projections invariant for permutation ${index}`);
  check.deepEqual(sc, expectedSchool, `School projections invariant for permutation ${index}`);
  check.deepEqual(t, expectedTeacher, `Teacher projections invariant for permutation ${index}`);
  for (const [mode, model] of [['student', student], ['school', school]]) {
    check.equal(model.subjects.length, 4, `${mode}: four subject identities remain separate`);
    check.equal(model.topics.length, 4, `${mode}: four topic identities remain separate`);
    check.equal(model.subtopics.length, 4, `${mode}: four subtopic identities remain separate`);
    check.equal(new Set(model.subjects.map((g) => g.label.toLocaleLowerCase('en'))).size, 4, `${mode}: visible subject labels are unique`);
    check.equal(new Set(model.topics.map((g) => g.label.toLocaleLowerCase('en'))).size, 4, `${mode}: visible topic labels are unique`);
    check.equal(new Set(model.subtopics.map((g) => g.displayLabel.toLocaleLowerCase('en'))).size, 4, `${mode}: visible subtopic labels are unique`);
  }
  check.equal(teacher.subtopics.length, 4, `teacher: four assignment-scoped subject identities remain separate`);
  check.equal(new Set(teacher.subtopics.map((g) => g.displayLabel.toLocaleLowerCase('en'))).size, 4, 'teacher: visible subtopic labels are unique');
  check.equal(new Set(teacher.subjects.map((g) => g.label.toLocaleLowerCase('en'))).size, 3, 'teacher classroom labels disambiguate missing and known subject names');
}

const doubtBase = { studentUuid: 's', studentName: 'S', teacherUuid: 't', teacherAssignmentUuid: 'a', dailyLogUuid: 'l', className: '8', sectionName: 'A', topicName: 'Linear equations', conceptName: 'Transposition', canonicalDate: '2026-12-12', source: 'loop2' };
const aging = buildDoubtAging([
  { id: 'missing-doubt', ...doubtBase, subjectName: '' },
  { id: 'known-doubt', ...doubtBase, subjectName: 'Subject unavailable' },
], asOfDate);
check.equal(new Set(aging.allRecords.map((d) => d.subjectKey)).size, 2, 'canonical doubt subject identity preserves missing-vs-known provenance');
check.equal(aging.allRecords.filter((d) => d.subjectMissing).length, 1);

const studentSource = await readFile(new URL('../components/StudentMyLearningPage.tsx', import.meta.url), 'utf8');
const schoolSource = await readFile(new URL('../components/SchoolInsightsPage.tsx', import.meta.url), 'utf8');
const teacherSource = await readFile(new URL('../components/TeacherClassroomInsightsPage.tsx', import.meta.url), 'utf8');
check.match(studentSource, /buildInsightSubjectOptions/, 'student subject options use the shared collision-safe builder');
check.match(studentSource, /g\.subjectKey === subject/, 'student subject/topic/subtopic filters use identity keys');
check.match(studentSource, /d\.subjectKey === subject/, 'student doubt filters use identity keys');
check.match(schoolSource, /buildInsightSubjectOptions/, 'school subject options use the shared collision-safe builder');
check.match(schoolSource, /d\.subjectKey === subjectFilter/, 'school doubt filters use identity keys');
check.match(schoolSource, /g\.subjectKey === subjectFilter/, 'school subtopic filters use identity keys');
check.match(teacherSource, /g\.displayLabel/, 'teacher subtopic details use the deterministic display label');
console.log(JSON.stringify({ status: 'PASS', targetedAssertions: assertionCount, permutations: permutations.length, modelPermutations: permutations.length * 3, modes: ['student', 'teacher', 'school'], cases: ['missing-vs-known-fallback-label', 'missing-vs-known-display-disambiguation', 'subject-identity-filtering', 'case-and-whitespace-normalization', 'subtopic-label-determinism', 'canonical-doubt-provenance'] }));
