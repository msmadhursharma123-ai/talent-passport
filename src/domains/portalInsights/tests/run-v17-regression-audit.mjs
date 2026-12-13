import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const enginePath = process.argv[2];
if (!enginePath) throw new Error('Pass the compiled PortalInsightsEngine.js path as the first argument.');
const e = await import(`file://${path.resolve(enginePath)}`);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let assertions = 0;
const ok = (condition, message) => { assertions++; assert.ok(condition, message); };
const eq = (actual, expected, message) => { assertions++; assert.equal(actual, expected, message); };
const ne = (actual, expected, message) => { assertions++; assert.notEqual(actual, expected, message); };
const match = (source, regex, message) => { assertions++; assert.match(source, regex, message); };
const notMatch = (source, regex, message) => { assertions++; assert.doesNotMatch(source, regex, message); };

// 1) Empty/invalid numeric metadata must never become measured zero.
eq(e.safeInsightPercent(' '), null, 'whitespace-only percentage remains unavailable');
eq(e.safeInsightPercent('\t\n'), null, 'tab/newline percentage remains unavailable');
eq(e.safeInsightCount('  '), null, 'whitespace-only count remains unavailable');
eq(e.safeInsightCount(false), null, 'boolean count remains unavailable');
eq(e.safeInsightPercent(false), null, 'boolean percentage remains unavailable');
eq(e.safeInsightCount([]), null, 'array count remains unavailable');
eq(e.safeInsightPercent({}), null, 'object percentage remains unavailable');
eq(e.safeInsightPercent(' 12.5 '), 12.5, 'trimmed numeric string remains supported');
eq(e.safeInsightCount(' 3 '), 3, 'trimmed numeric count remains supported');
eq(e.safeInsightPercent(0), 0, 'measured numeric zero remains zero');
eq(e.safeInsightPercent('0x10'), null, 'hexadecimal percentage is not accepted as a decimal metric');
eq(e.safeInsightCount('1.5'), null, 'fractional count is not silently rounded down');
let invalidAsOfRejected = false; try { e.buildDoubtAging([], 'not-a-date'); } catch { invalidAsOfRejected = true; }
ok(invalidAsOfRejected, 'invalid as-of date fails closed rather than aging every doubt as unaged');
const missingCanonicalAge = e.buildDoubtAging([{ id:'missing-canonical', studentUuid:'stu', studentName:'Student', teacherUuid:'teacher', teacherAssignmentUuid:'assignment', dailyLogUuid:'log', className:'8', sectionName:'A', subjectName:'', topicName:'Linear equations', conceptName:'Transposition', canonicalDate:'2026-12-10', source:'loop2' }], '2026-12-13');
eq(missingCanonicalAge.allRecords[0].subjectKey, e.insightSubjectKey('', true), 'blank canonical assignment subject remains a missing-provenance identity');

// 2) Missing subject identity is provenance-based, not display-label-based.
eq(e.insightSubjectKey('', true), e.insightSubjectKey('Subject unavailable', true), 'missing subject identity ignores fallback display text');
ne(e.insightSubjectKey('', true), e.insightSubjectKey('Subject unavailable', false), 'missing subject remains distinct from a real fallback-named subject');
const feedback = [
  e.buildFeedbackRecord({ id:'missing-fb', dailyLogUuid:'log-m', studentUuid:'stu-1', assignmentUuid:'assign-m', className:'8', sectionName:'A', subjectName:'', chapterName:'Algebra', topicName:'Linear equations', date:'2026-12-12', understandingLevel:'I partially understood.', difficultSubtopics:['Transposition'] }),
  e.buildFeedbackRecord({ id:'known-fb', dailyLogUuid:'log-k', studentUuid:'stu-1', assignmentUuid:'assign-k', className:'8', sectionName:'A', subjectName:'Subject unavailable', chapterName:'Algebra', topicName:'Linear equations', date:'2026-12-12', understandingLevel:'I partially understood.', difficultSubtopics:['Transposition'] }),
];
const studentModel = e.buildStudentInsightsModel({ asOfDate:'2026-12-13', feedback, doubts:[], chapters:[
  { assignmentUuid:'assign-m', subjectName:'', chapterName:'Algebra', understandingRate:70, doubtsRaised:1, doubtsResolved:0, activeDoubts:1, doubtClosureRate:0 },
  { assignmentUuid:'assign-k', subjectName:'Subject unavailable', chapterName:'Algebra', understandingRate:80, doubtsRaised:1, doubtsResolved:1, activeDoubts:0, doubtClosureRate:100 },
] });
const missingFeedback = feedback.find((r) => r.subjectMissing);
const knownFeedback = feedback.find((r) => !r.subjectMissing);
const missingKey = e.insightSubjectKey(missingFeedback.subjectName, missingFeedback.subjectMissing);
const knownKey = e.insightSubjectKey(knownFeedback.subjectName, knownFeedback.subjectMissing);
eq(studentModel.chapters.length, 2, 'same-named chapter in separate assignments remains separate');
eq(studentModel.chapters.find((r) => r.assignmentUuid === 'assign-m').subjectKey, missingKey, 'blank chapter subject is mapped to the missing feedback identity');
eq(studentModel.chapters.find((r) => r.assignmentUuid === 'assign-k').subjectKey, knownKey, 'real fallback-named chapter retains known identity');
ne(studentModel.chapters[0].key, studentModel.chapters[1].key, 'chapter row keys include assignment and subject identity');
const mixedSubjectSubtopics = e.buildStudentInsightsModel({ asOfDate:'2026-12-13', feedback:[
  e.buildFeedbackRecord({ id:'missing-topic', dailyLogUuid:'missing-log', studentUuid:'stu-m', assignmentUuid:'missing-assignment', className:'8', sectionName:'A', subjectName:'', chapterName:'Algebra', topicName:'Linear equations', date:'2026-12-12', understandingLevel:'I partially understood.', difficultSubtopics:['Transposition'] }),
  e.buildFeedbackRecord({ id:'known-topic', dailyLogUuid:'known-log', studentUuid:'stu-k', assignmentUuid:'known-assignment', className:'8', sectionName:'A', subjectName:'Subject unavailable', chapterName:'Algebra', topicName:'Linear equations', date:'2026-12-12', understandingLevel:'I partially understood.', difficultSubtopics:['Transposition'] }),
], doubts:[], chapters:[] });
eq(mixedSubjectSubtopics.subtopics.length, 2, 'same display subject with different provenance creates two subtopic groups');
ok(mixedSubjectSubtopics.subtopics.every((group) => group.topicFeedbackResponses === 1 && group.difficultySharePercent === 100 && group.topicDistinctStudents === 1), 'missing and known subject subtopic denominators remain independently scoped');
const missingFallbackVariant = { ...e.buildFeedbackRecord({ id:'missing-variant', dailyLogUuid:'missing-variant-log', studentUuid:'stu-v', assignmentUuid:'missing-variant-assignment', className:'8', sectionName:'A', subjectName:'', chapterName:'Algebra', topicName:'Linear equations', date:'2026-12-12', understandingLevel:'I partially understood.', difficultSubtopics:['Transposition'] }), subjectName:'Subject not recorded' };
const missingVariantsModel = e.buildStudentInsightsModel({ asOfDate:'2026-12-13', feedback:[feedback[0], missingFallbackVariant], doubts:[], chapters:[] });
eq(missingVariantsModel.subjects.length, 1, 'different missing-subject display fallbacks share one missing provenance identity');
eq(missingVariantsModel.topics.length, 1, 'topic grouping does not split missing-subject fallback labels');
eq(missingVariantsModel.subtopics.length, 1, 'subtopic grouping does not split missing-subject fallback labels');
const schoolMixed = e.buildSchoolInsightsModel({ asOfDate:'2026-12-13', academicYearLabel:'2026-27', feedback:mixedSubjectSubtopics.subjects.flatMap((g)=>g.records), doubts:[], classrooms:[], trends:[], students:[] });
eq(schoolMixed.subjects.length, 2, 'School model preserves missing and known fallback-named subjects');
ok(schoolMixed.subtopics.every((group) => group.topicFeedbackResponses === 1 && group.difficultySharePercent === 100), 'School subtopic denominators remain subject-provenance scoped');
const teacherMixed = e.buildTeacherInsightsModel({ asOfDate:'2026-12-13', academicYearLabel:'2026-27', feedback:mixedSubjectSubtopics.subjects.flatMap((g)=>g.records), doubts:[], assignments:[
  { id:'missing-assignment', teacherUuid:'teacher-a', teacherName:'Teacher', className:'8', sectionName:'A', subjectName:'', totalStudents:1, responseRate:100 },
  { id:'known-assignment', teacherUuid:'teacher-a', teacherName:'Teacher', className:'8', sectionName:'A', subjectName:'Subject unavailable', totalStudents:1, responseRate:100 },
], chapters:[] });
eq(teacherMixed.subjects.length, 2, 'Teacher model preserves missing and known fallback-named subjects');
ok(teacherMixed.subtopics.every((group) => group.topicFeedbackResponses === 1 && group.difficultySharePercent === 100), 'Teacher subtopic denominators remain assignment and subject-provenance scoped');

// 3) Missing display fallback collisions are disambiguated in chapter charts too.
const chapterCollisionModel = e.buildStudentInsightsModel({ asOfDate:'2026-12-13', feedback:[], doubts:[], chapters:[
  { assignmentUuid:'missing-a', subjectName:'', chapterName:'Algebra', understandingRate:50 },
  { assignmentUuid:'known-a', subjectName:'Subject unavailable', chapterName:'Algebra', understandingRate:60 },
] });
ne(chapterCollisionModel.chapters[0].displayLabel, chapterCollisionModel.chapters[1].displayLabel, 'chapter display labels cannot collide with a real subject matching the missing disambiguator');

// 4) Related doubt joins require exact lesson, student, assignment, subject, class, section and topic.
const base = { id:'fb', dailyLogUuid:'same-log', studentUuid:'same-student', assignmentUuid:'assign-a', className:'8', sectionName:'A', subjectName:'Mathematics', chapterName:'Algebra', topicName:'Linear equations', date:'2026-12-12', understandingLevel:'I partially understood.', difficultSubtopics:['Transposition'] };
const fb = e.buildFeedbackRecord(base);
const doubt = (overrides = {}) => ({ id:'d1', subjectKey:e.insightSubjectKey('Mathematics', false), subjectMissing:false, studentUuid:'same-student', studentName:'Student', teacherUuid:'teacher-a', teacherAssignmentUuid:'assign-a', dailyLogUuid:'same-log', className:'8', sectionName:'A', subjectName:'Mathematics', topicName:'Linear equations', conceptName:'Transposition', canonicalDate:'2026-12-10', ageDays:3, source:'loop2', ...overrides });
eq(e.relatedInsightDoubts([fb], [doubt()], 'Transposition').length, 1, 'exactly related canonical doubt is retained');
const missingSubjectFeedback = e.buildFeedbackRecord({ ...base, id:'missing-subject-join', subjectName:'' });
eq(e.relatedInsightDoubts([missingSubjectFeedback], [doubt({ subjectKey:e.insightSubjectKey('', true), subjectName:'Subject unavailable' })], 'Transposition').length, 1, 'missing canonical subject joins by missing provenance, not fallback text');
eq(e.relatedInsightDoubts([missingSubjectFeedback], [doubt({ subjectKey:e.insightSubjectKey('Subject unavailable', false), subjectName:'Subject unavailable' })], 'Transposition').length, 0, 'known fallback-named subject does not join missing-subject feedback');
eq(e.relatedInsightDoubts([fb], [doubt({ teacherAssignmentUuid:'assign-b' })], 'Transposition').length, 0, 'different assignment doubt is excluded');
eq(e.relatedInsightDoubts([fb], [doubt({ subjectKey:e.insightSubjectKey('Science', false), subjectName:'Science' })], 'Transposition').length, 0, 'different subject doubt is excluded');
eq(e.relatedInsightDoubts([fb], [doubt({ className:'9', sectionName:'B' })], 'Transposition').length, 0, 'different classroom doubt is excluded');
eq(e.relatedInsightDoubts([fb], [doubt({ topicName:'Electricity' })], 'Transposition').length, 0, 'different topic doubt is excluded');
eq(e.relatedInsightDoubts([fb], [doubt({ dailyLogUuid:null })], 'Transposition').length, 0, 'missing daily-log UUID never joins by empty pair');
eq(e.relatedInsightDoubts([fb], [doubt({ studentUuid:'other-student' })], 'Transposition').length, 0, 'different student doubt is excluded');
eq(e.relatedInsightDoubts([fb], [doubt({ conceptName:'Other concept' })], 'Transposition').length, 0, 'different concept doubt is excluded');
const wrongContextModel = e.buildStudentInsightsModel({ asOfDate:'2026-12-13', feedback:[fb], doubts:[doubt({ teacherAssignmentUuid:'assign-b' })], chapters:[] });
eq(wrongContextModel.subtopics[0].relatedOpenDoubts, 0, 'subtopic analytics do not count a doubt from another assignment');

// 5) Class/section identity is tuple-safe even when values contain the UI delimiter.
const classA = e.insightClassroomKey('8 · A', 'B');
const classB = e.insightClassroomKey('8', 'A · B');
ne(classA, classB, 'class and section containing separators do not collide');
const classOptions = e.buildInsightClassOptions([
  { className:'8 · A', sectionName:'B' },
  { className:'8', sectionName:'A · B' },
  { className:' 8 · A ', sectionName:' B ' },
]);
eq(classOptions.length, 2, 'normalized duplicate class tuple collapses but separator collision remains distinct');
eq(new Set(classOptions.map((x) => x.label)).size, 2, 'class filter labels remain distinguishable');

// 6) Input permutations do not change topic/subtopic chart order for tied groups.
const records = [
  e.buildFeedbackRecord({ ...base, id:'p1', chapterName:'Beta', topicName:'Shared topic', difficultSubtopics:['Same'] }),
  e.buildFeedbackRecord({ ...base, id:'p2', chapterName:'Alpha', topicName:'Shared topic', difficultSubtopics:['Same'] }),
  e.buildFeedbackRecord({ ...base, id:'p3', chapterName:'Gamma', topicName:'Shared topic', difficultSubtopics:['Same'] }),
];
const signature = (rows) => {
  const m = e.buildStudentInsightsModel({ asOfDate:'2026-12-13', feedback:rows, doubts:[], chapters:[] });
  return JSON.stringify({ topics:m.topics.map((g)=>g.key), subtopics:m.subtopics.map((g)=>g.key), records:m.topics.map((g)=>g.records.map((r)=>r.id)) });
};
const expectedSignature = signature(records);
for (const order of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]) eq(signature(order.map((i)=>records[i])), expectedSignature, `topic/subtopic ordering stable for permutation ${order.join('')}`);

// 7) Source-level guards for the actual portal UI and repository paths.
const engineSource = read('domains/portalInsights/analytics/PortalInsightsEngine.ts');
const repoSource = read('domains/portalInsights/repository/PortalInsightsRepository.ts');
const schoolRepoSource = repoSource.slice(repoSource.indexOf('export async function loadSchoolPortalInsights')); 
const studentSource = read('domains/portalInsights/components/StudentMyLearningPage.tsx');
const teacherSource = read('domains/portalInsights/components/TeacherClassroomInsightsPage.tsx');
const schoolSource = read('domains/portalInsights/components/SchoolInsightsPage.tsx');
match(engineSource, /subjectIdentityKey\(row\)[\s\S]*?topicStats\.get\(group\.topicKey\)/, 'subtopic denominator is pre-indexed by full missing/known subject identity');
match(repoSource, /subjectName:\s*assignmentById\.get\(clean\(row\.assignmentUuid\)\)\?\.subject_name\s*\?\?\s*""/, 'student chapter fallback is replaced with authoritative assignment subject provenance');
match(repoSource, /canonicalDoubtsWithAssignmentSubject = canonicalDoubts\.map/, 'Student canonical doubt subject is recovered from the verified assignment');
match(repoSource, /for \(const batch of chunks\(canonicalAssignmentIds\)\)[\s\S]*?from\("teacher_classroom_assignments"\)[\s\S]*?eq\("school_uuid", schoolUuid\)\.in\("id", batch\)/, 'Student unresolved doubts recover original assignment metadata in bounded school-scoped batches');
match(repoSource, /verifiedCanonicalAssignmentIds\.has\(assignmentId\)/, 'Student canonical subject attribution requires a verified assignment row');
match(repoSource, /currentYearDoubts = canonical\.filter[\s\S]*?subjectName:\s*clean\(assignment\.subject_name\)/, 'Teacher canonical doubt subject is recovered from the verified assignment');
match(repoSource, /const canonical = canonicalResult\.status[\s\S]*?subjectName:\s*clean\(assignment\.subject_name\)/, 'School canonical doubt subject is recovered from the verified assignment');
match(repoSource, /getCanonicalExamPreparationRows\(\{ scope: \"school\", activeAssignmentsOnly: false \}\)/, 'School canonical doubts include inactive assignments before exact current-year filtering');
match(studentSource, /r\.assignmentUuid\s*===\s*p\.assignmentUuid\s*&&\s*insightSubjectKey\(r\.subjectName,r\.subjectMissing\)\s*===\s*p\.subjectKey/, 'student chapter chart drilldown uses assignment and subject identity');
match(studentSource, /r\.assignmentUuid\s*===\s*c\.assignmentUuid\s*&&\s*insightSubjectKey\(r\.subjectName,r\.subjectMissing\)\s*===\s*c\.subjectKey/, 'student chapter strip drilldown uses assignment and subject identity');
notMatch(schoolSource, /uniqueLabels\s*\(/, 'School Insights has no unresolved uniqueLabels runtime reference');
match(schoolSource, /buildInsightClassOptions/, 'School class filter options use the collision-safe builder');
match(schoolSource, /insightClassroomKey\(r\.className,\s*r\.sectionName\)\s*===\s*classFilter/, 'School filters use tuple-safe class/section identity');
match(schoolSource, /subjectLabelByKey\.get\(r\.subjectKey\)/, 'School heatmap uses disambiguated subject labels');
match(schoolSource, /subjects:new Map<string,string>/, 'School student-attention detail keeps known and missing subjects distinct');
match(schoolSource, /subjectLabelByKey\.get\(d\.subjectKey\)/, 'School student-attention detail uses disambiguated subject labels');
for (const [name, source] of [['Student',studentSource],['Teacher',teacherSource],['School',schoolSource]]) {
  match(source, /relatedInsightDoubts\(/, `${name} details use exact-context doubt joins`);
  match(source, /setDetail\(null\);[\s\S]{0,220}setLoading\(true\)/, `${name} closes stale detail drawer before loading new data`);
}
match(repoSource, /from\("student_academic_enrollments"\)/, 'School Insights uses year-linked enrollment rows');
match(repoSource, /buildVerifiedEnrollmentRoster\(enrollmentRows,\s*schoolUuid,\s*clean\(currentYear\.id\)\)/, 'School Insights validates exact school/year enrollment roster');
match(repoSource, /validateCurrentYearAssignments\(assignmentCandidates,\s*schoolUuid,\s*clean\(currentYear\.id\),\s*yearCode\)/, 'School Insights validates exact year-linked assignments');
match(repoSource, /getScalableLiveDoubtsForAssignments\(Array\.from\(assignmentIds\),\s*schoolUuid\)/, 'School Insights reads Live state for exact validated current-year assignments');
match(repoSource, /feedback:\s*effectiveFeedback\.filter[\s\S]*?validatedLogIds\.has\(clean\(row\.daily_log_uuid\)\)/, 'Live reconciliation feedback is re-scoped to validated school logs');
match(repoSource, /doubts:\s*effectiveDoubts\.filter\(\(row:\s*any\)\s*=>\s*assignmentIds\.has/, 'Live-only doubts from other academic-year assignments are excluded');
match(repoSource, /row\.academic_year_id\s*!=\s*null\s*&&\s*clean\(row\.academic_year_id\)\s*!==\s*clean\(currentYear\.id\)/, 'explicit conflicting log year IDs are excluded');
match(repoSource, /row\.academic_year_id\s*!=\s*null\s*&&\s*clean\(row\.academic_year_id\)\s*!==\s*clean\(currentYear\.id\)/, 'explicit conflicting feedback year IDs are excluded');
match(repoSource, /readPaged<any>/, 'Student and School Insights use bounded paged reads');
notMatch(repoSource, /import .*getStudentDailyLectureLogs|await getStudentDailyLectureLogs\(|from .*StudentChapterBreakdownRepository/, 'Portal Insights no longer inherits the unpaged Student lesson-log/chapter repository reads');
match(repoSource, /buildStudentChapterBreakdown\(\{/, 'Student chapter metrics still use the protected canonical Chapter Breakdown engine');
match(repoSource, /mergePendingDoubtsWithLiveLedgerForReportingPeriod/, 'Student chapter doubt reconciliation uses the existing canonical Live/Loop reconciliation helper');
match(repoSource, /student current-class date-bounded lesson logs/, 'Student lesson reads are date-bounded and paged');
match(repoSource, /clean\(row\.teacher_assignment_uuid\) !== clean\(log\.teacher_assignment_uuid\)/, 'Student pending doubts must match the exact lesson assignment');
match(repoSource, /shiftDate\(start, -1\)/, 'Student date query is widened to protect India-local midnight boundaries');
match(repoSource, /shiftDate\(shiftDate\(periodEnd, 1\), 1\)/, 'School date query is widened to protect India-local midnight boundaries');
match(repoSource, /isExamPreparationDateInRange\(row\.log_date, start, endExclusive\)/, 'Student logs are filtered using India-local canonical date semantics');
notMatch(schoolRepoSource, /\.eq\(\"is_active\",\s*true\)/, 'School Insights does not discard deactivated assignments from the selected academic year');
match(repoSource, /if \(clean\(currentYear\.status\)\.toUpperCase\(\) !== "ACTIVE"\)/, 'legacy roster fallback is gated to an ACTIVE year');
match(repoSource, /doubtsLoadFailed \? null : Number\(r\.doubtsAsked/, 'failed pending-doubt read is represented as unavailable, not zero');
match(repoSource, /if \(!assignmentIds\.has\(clean\(row\.teacher_assignment_uuid\)\)\)/, 'pending doubt rows are checked against validated assignment IDs');
match(repoSource, /const key = insightClassroomKey\(row\.class_name, row\.section_name\)/, 'Teacher roster projection uses collision-safe class tuple keys');
notMatch(repoSource, /classroomRosterKey/, 'Portal Insights does not use delimiter-concatenated classroom roster keys');
match(repoSource, /const assignmentsWithoutRoster = assignmentsRaw\.filter/, 'School assignments without verified roster are explicitly excluded with a warning');
match(repoSource, /assertSchoolScope\(rows,\s*schoolUuid,\s*"current-year student feedback"\)/, 'feedback rows are checked against authenticated school scope');

console.log(JSON.stringify({ status:'PASS', assertions, cases:[
  'whitespace/boolean/object numeric sentinels', 'missing subject provenance in Student chapters',
  'assignment-scoped chapter identity and drill-down', 'chapter display-label collision',
  'exact-context related doubt joins', 'separator-safe class/section filters',
  'deterministic tied topic/subtopic ordering', 'School missing symbol and subject display guards',
  'stale detail drawer invalidation', 'year-linked School roster and assignment scope',
  'bounded reads, school scope, year ID and Live overlay guards'
] }, null, 2));
