import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const engine = await import(process.argv[2]);
const { buildFeedbackRecord, buildStudentInsightsModel, buildTeacherInsightsModel, buildSchoolInsightsModel, buildDoubtAging } = engine;
const asOfDate = '2026-12-13';
const blankSubject = buildFeedbackRecord({
  id: 'blank-subject-feedback', dailyLogUuid: 'lesson-blank-subject', studentUuid: 'student-1',
  studentName: 'Student One', assignmentUuid: 'assignment-1', className: '8', sectionName: 'A',
  subjectName: '   \t ', chapterName: 'Algebra', topicName: 'Linear equations', date: '2026-12-12',
  understandingLevel: 'I partially understood.', difficultSubtopics: ['Transposition'],
});
assert.equal(blankSubject.subjectName, 'Subject unavailable', 'blank/whitespace subject is normalized to an explicit unavailable label');
const student = buildStudentInsightsModel({ asOfDate, feedback: [blankSubject], doubts: [], chapters: [] });
assert.equal(student.subjects.length, 1, 'student subject group must retain feedback with missing subject metadata');
assert.equal(student.subjects[0].label, 'Subject unavailable');
assert.equal(student.subjects[0].records.length, 1, 'student subject-group drilldown must retain the source feedback');
assert.equal(student.subjects.flatMap((g) => g.records).length, 1, 'student page feedback collection derived from subject groups must retain the record');
assert.equal(student.topics.length, 1, 'topic-level evidence must remain available when subject metadata is missing');
assert.equal(student.topics[0].subjectName, 'Subject unavailable');
assert.equal(student.subtopics.length, 1, 'subtopic evidence must remain available when subject metadata is missing');
assert.equal(student.subtopics[0].subjectName, 'Subject unavailable');
assert.equal(student.trends.reduce((n, p) => n + p.responses, 0), 1, 'engine trend retains the usable feedback row');

const school = buildSchoolInsightsModel({ asOfDate, academicYearLabel: '2026–27', feedback: [blankSubject], doubts: [], classrooms: [], trends: [], students: [] });
assert.equal(school.subjects.length, 1, 'school subject group must retain feedback with missing subject metadata');
assert.equal(school.subjects[0].records.length, 1);
assert.equal(school.subjects.flatMap((g) => g.records).length, 1, 'school page feedback collection derived from subject groups must retain the record');
assert.equal(school.topics.length, 1);
assert.equal(school.subtopics.length, 1);

const teacher = buildTeacherInsightsModel({
  asOfDate, academicYearLabel: '2026–27', feedback: [blankSubject], doubts: [],
  assignments: [{ id: 'assignment-1', teacherUuid: 'teacher-1', teacherName: 'Teacher', className: '8', sectionName: 'A', subjectName: '   ' }],
  chapters: [],
});
assert.equal(teacher.subjects.length, 1);
assert.equal(teacher.subjects[0].subjectName, 'Subject unavailable', 'teacher classroom label must not display an empty subject');
assert.match(teacher.subjects[0].label, /Subject unavailable/);

const doubt = buildDoubtAging([{
  id: 'doubt-blank-subject', studentUuid: 'student-1', studentName: 'Student One', teacherUuid: 'teacher-1',
  teacherAssignmentUuid: 'assignment-1', dailyLogUuid: 'lesson-blank-subject', className: '8', sectionName: 'A',
  subjectName: ' ', topicName: 'Linear equations', conceptName: 'Transposition', canonicalDate: '2026-12-12', source: 'loop2',
}], asOfDate);
assert.equal(doubt.allRecords[0].subjectName, 'Subject unavailable', 'doubt filtering must retain a stable label when subject metadata is absent');

const mixed = [blankSubject, buildFeedbackRecord({ ...blankSubject, id: 'known-subject', dailyLogUuid: 'lesson-known', subjectName: 'Mathematics' })];
const mixedStudent = buildStudentInsightsModel({ asOfDate, feedback: mixed, doubts: [], chapters: [] });
assert.equal(mixedStudent.subjects.length, 2, 'missing-subject records must not merge with a known subject');
assert.deepEqual(mixedStudent.subjects.map((g) => g.label).sort(), ['Mathematics', 'Subject unavailable']);

const repoSource = await readFile(new URL('../repository/PortalInsightsRepository.ts', import.meta.url), 'utf8');
assert.match(repoSource, /subject_name: clean\(a\.subjectName\)/, 'teacher repository preserves blank subject provenance for the engine');
assert.match(repoSource, /clean\(r\.subjectName\) \|\| "Subject unavailable"/, 'school classroom projection uses the explicit missing-subject label');
console.log(JSON.stringify({ status: 'PASS', targetedAssertions: 23, cases: ['blank', 'whitespace', 'student', 'teacher', 'school', 'topic', 'subtopic', 'doubt', 'mixed known/missing subject'] }));
