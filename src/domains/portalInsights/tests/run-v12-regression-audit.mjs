import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { buildDoubtAging, buildFeedbackRecord, buildStudentInsightsModel, buildTeacherInsightsModel, buildSchoolInsightsModel, summarizeInsightFeedbackGroup, buildWeeklyInsightTrend, buildDailyInsightTrend, insightTupleKey, insightPairKey, firstNonEmptyInsightLabel, buildInsightDateWindow, filterInsightChaptersByAssignment } = await import(process.argv[2]);

const asOf = '2026-12-13';
const makeDoubt = (id, days, extra = {}) => ({
  id, studentUuid: `s-${id}`, studentName: `Student ${id}`, teacherUuid: 't1', teacherAssignmentUuid: 'a1', dailyLogUuid: `l-${id}`,
  className: '8', sectionName: 'A', subjectName: 'Mathematics', topicName: 'Algebra', conceptName: 'Linear equations',
  canonicalDate: new Date(Date.parse(`${asOf}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10),
  isUnresolved: true, source: 'loop2', sourceFeedbackId: null, pendingDoubtId: id, liveRowId: null, ...extra,
});
const makeFeedback = (id, {student='s1',assignment='a1',cls='8',section='A',subject='Mathematics',chapter='Algebra',topic='Linear equations',level='I completely understood.',subtopics=[],date='2026-12-01'}={}) => buildFeedbackRecord({
  id, dailyLogUuid:`log-${id}`, studentUuid:student, studentName:`Name ${student}`, assignmentUuid:assignment, className:cls, sectionName:section,
  subjectName:subject, chapterName:chapter, topicName:topic, date, understandingLevel:level, difficultSubtopics:subtopics,
});

// Age boundaries: mutually exclusive, exhaustive buckets with day 60 in 31–60 and day 61 in 61+.
const boundaries = [0,5,6,10,11,30,31,59,60,61];
const bucketed = buildDoubtAging(boundaries.map((d,i)=>makeDoubt(`b${i}`,d)), asOf);
assert.deepEqual(bucketed.buckets.map(b=>b.count), [2,2,2,3,1,0]);
assert.equal(bucketed.records.length, 10);
assert.equal(bucketed.buckets.reduce((n,b)=>n+b.count,0), bucketed.records.length);
const invalid = buildDoubtAging([
  makeDoubt('bad', 1, { canonicalDate: '2026-02-30' }),
  makeDoubt('bad-timestamp', 1, { canonicalDate: '2026-02-30T12:00:00Z' }),
  makeDoubt('future', 0, { canonicalDate: '2026-12-14' }),
  makeDoubt('empty', 0, { canonicalDate: '' }),
], asOf);
assert.equal(invalid.unaged, 4);
assert.equal(invalid.allRecords.length, 4, 'unaged doubts remain available in the complete doubt list');
assert.equal(invalid.buckets.reduce((n,b)=>n+b.count,0),4);
assert.equal(invalid.buckets.find(b=>b.key==='unaged').records.length,4);

const feedback = [
  makeFeedback('f1',{student:'s1'}),
  makeFeedback('f2',{student:'s2',level:'I partially understood.',subtopics:['Transposition',' transposition '],date:'2026-12-02'}),
  makeFeedback('f3',{student:'s2',level:"I didn't understand.",subtopics:['Transposition'],date:'2026-12-03'}),
  makeFeedback('f4',{student:'s3',level:'I was absent.',date:'2026-12-04'}),
  makeFeedback('f5',{student:'s4',assignment:'a2',subject:'Science',chapter:'Physics',topic:'Electricity',level:"I didn't understand.",subtopics:['Transposition'],date:'2026-12-05'}),
  makeFeedback('f6',{student:'s5',chapter:'Geometry',topic:'Linear equations',date:'2026-12-06'}),
  makeFeedback('f7',{student:'s6',chapter:'Geometry',topic:'',date:'2026-12-07'}),
];
const linkedDoubts = [makeDoubt('rd1',10,{studentUuid:'s2',dailyLogUuid:'log-f2',subjectName:'Mathematics',topicName:'Linear equations',conceptName:'Transposition'}),makeDoubt('rd2',12,{studentUuid:'s5',dailyLogUuid:'log-f6',subjectName:'Mathematics',topicName:'Linear equations',conceptName:'Transposition'})];
const student = buildStudentInsightsModel({asOfDate:asOf,feedback,doubts:linkedDoubts,chapters:[]});
assert.equal(student.subjects.length,2);
assert.equal(student.subjects.find(g=>g.label==='Mathematics').distribution.responses,5, 'subject chart still includes valid subject-only feedback');
assert.equal(student.topics.length,3, 'same topic name in different chapters must remain separate; subject-only feedback must not create a fake topic bar');
assert.equal(student.topics.filter(g=>g.subjectName==='Mathematics').length,2);
assert.equal(student.topics.find(g=>g.chapterName==='Algebra').distribution.responses,3);
assert.equal(student.topics.find(g=>g.chapterName==='Algebra').distribution.unclassified,1);
assert.equal(student.subtopics.length,2, 'same subtopic label in different subject contexts must remain separate');
assert.equal(student.subtopics.find(g=>g.subjectName==='Mathematics').distinctStudents,1);
assert.equal(student.subtopics.find(g=>g.subjectName==='Mathematics').relatedOpenDoubts,1, 'subtopic doubt links require the same student, lesson and concept; same-named concepts elsewhere are not counted');
assert.equal(student.trends.reduce((n,p)=>n+p.responses,0),6, 'absent/unclassified response excluded from understanding trend');
assert.equal(buildWeeklyInsightTrend(feedback.filter(r=>r.subjectName==='Mathematics')).reduce((n,p)=>n+p.responses,0),5, 'student trend recalculates after subject filtering');
assert.equal(buildWeeklyInsightTrend(feedback).reduce((n,p)=>n+(p.unclassified??0),0),1, 'weekly trend exposes absent/other rows excluded from the bars');
assert.equal(buildDailyInsightTrend(feedback.filter(r=>r.subjectName==='Mathematics')).reduce((n,p)=>n+p.responses,0),5, 'school daily trend recalculates after subject filtering');
assert.equal(buildDailyInsightTrend(feedback).reduce((n,p)=>n+(p.unclassified??0),0),1, 'daily trend exposes absent/other rows excluded from the bars');
assert.equal(student.subtopics.find(g=>g.subjectName==='Mathematics').attentionLabel,'Needs attention');

// Teacher includes zero-feedback assignments and only labels a topic when its sample is adequate.
const teacher = buildTeacherInsightsModel({asOfDate:asOf,academicYearLabel:'2026–27',feedback,doubts:[],assignments:[
  {id:'a1',teacherUuid:'t1',teacherName:'T',className:'8',sectionName:'A',subjectName:'Mathematics',totalStudents:30,responseRate:50},
  {id:'a2',teacherUuid:'t1',teacherName:'T',className:'8',sectionName:'A',subjectName:'Science',totalStudents:28,responseRate:25},
  {id:'a3',teacherUuid:'t1',teacherName:'T',className:'9',sectionName:'A',subjectName:'English',totalStudents:25,responseRate:0},
],chapters:[]});
assert.equal(teacher.subjects.length,3, 'teacher view includes assignments even when no feedback has been submitted');
assert.equal(teacher.subjects.find(g=>g.key==='a3').distribution.responses,0);
assert.equal(teacher.topics.length,3);
assert.equal(teacher.topics.find(g=>g.chapterName==='Algebra').attentionLabel,'Limited feedback', 'teacher label requires 5 responses from 3 students');
assert.equal(teacher.subjects.reduce((n,g)=>n+g.records.length,0),feedback.length, 'classroom drilldown totals reconcile with feedback records');

// Status thresholds: student 25% and 50%; teacher and school minimum sample gates.
const quarter = [makeFeedback('q1',{level:'I partially understood.'}),makeFeedback('q2'),makeFeedback('q3'),makeFeedback('q4')];
const quarterModel = buildStudentInsightsModel({asOfDate:asOf,feedback:quarter,doubts:[],chapters:[]});
assert.equal(quarterModel.topics[0].difficultyPercent,25);
assert.equal(quarterModel.topics[0].attentionLabel,'Worth revisiting');
const good = [makeFeedback('g1'),makeFeedback('g2')];
assert.equal(buildStudentInsightsModel({asOfDate:asOf,feedback:good,doubts:[],chapters:[]}).topics[0].attentionLabel,'Going well');
const teacherSample = Array.from({length:5},(_,i)=>makeFeedback(`ts${i}`,{student:`ts-${i%3}`,level:i<3?'I partially understood.':'I completely understood.'}));
const teacherSampleModel = buildTeacherInsightsModel({asOfDate:asOf,academicYearLabel:'2026–27',feedback:teacherSample,doubts:[],assignments:[{id:'a1',teacherUuid:'t1',teacherName:'T',className:'8',sectionName:'A',subjectName:'Mathematics'}],chapters:[]});
assert.equal(teacherSampleModel.topics[0].attentionLabel,'Needs attention');
const schoolSample = Array.from({length:10},(_,i)=>makeFeedback(`ss${i}`,{student:`ss-${i%5}`,level:i<5?'I didn\'t understand.':'I completely understood.'}));
const schoolSampleModel = buildSchoolInsightsModel({asOfDate:asOf,academicYearLabel:'2026–27',feedback:schoolSample,doubts:[],classrooms:[],trends:[],students:[]});
assert.equal(schoolSampleModel.topics[0].attentionLabel,'Needs attention');

// School attention counts unique students, not one row per doubt or class-subject.
const school = buildSchoolInsightsModel({asOfDate:asOf,academicYearLabel:'2026–27',feedback,doubts:[],classrooms:[],trends:[],students:[
  {studentUuid:'s1',studentName:'A',className:'8',sectionName:'A',subjectName:'Maths',unresolvedDoubts:1,topics:['Algebra']},
  {studentUuid:'s2',studentName:'B',className:'8',sectionName:'A',subjectName:'Maths',unresolvedDoubts:3,topics:['Algebra']},
  {studentUuid:'s3',studentName:'C',className:'8',sectionName:'A',subjectName:'Science',unresolvedDoubts:6,topics:['Electricity']},
]});
assert.deepEqual(school.studentAttention.map(g=>g.count),[1,1,1]);
assert.equal(school.topics.find(g=>g.subjectName==='Mathematics').attentionLabel,'Limited feedback', 'school label requires 10 responses from 5 students');
assert.equal(school.subjects.reduce((n,g)=>n+g.records.length,0),feedback.length, 'school subject groups retain subject-only feedback for class details and trends');
const filteredGroup = summarizeInsightFeedbackGroup(feedback.filter(r=>r.className==='8' && r.subjectName==='Mathematics' && r.chapterName==='Algebra'), 'math-algebra', 'Mathematics · Algebra · Linear equations', 'school');
assert.equal(filteredGroup.distribution.responses,3, 'school chart recalculation honours the selected class and subject filters');


const withUnaged = buildStudentInsightsModel({asOfDate:asOf,feedback:[],doubts:[makeDoubt('unaged',0,{canonicalDate:'2026-02-30'})],chapters:[]});
assert.equal(withUnaged.totalUnresolvedDoubts,1, 'total unresolved doubts includes records without a valid age');
assert.equal(withUnaged.doubtBuckets.reduce((n,b)=>n+b.count,0),1, 'date-review bucket preserves unaged records');
assert.equal(withUnaged.unagedDoubts,1);


// V1–V3 collision-safety regression: delimiter characters inside labels must not merge contexts.
const collisionRows = [
  makeFeedback('collision-1',{student:'cx1',subject:'A|B',cls:'C',chapter:'C',topic:'D',subtopics:['Sub|topic']}),
  makeFeedback('collision-2',{student:'cx2',subject:'A',cls:'B|C',chapter:'B|C',topic:'D',subtopics:['Sub|topic']}),
];
const collisionStudent = buildStudentInsightsModel({asOfDate:asOf,feedback:collisionRows,doubts:[],chapters:[]});
assert.equal(collisionStudent.topics.length,2,'student topic keys must be collision-safe when labels contain delimiters');
const subtopicCollisionRows = [
  makeFeedback('sub-collision-1',{student:'sc1',subject:'A|B',cls:'C',chapter:'Chapter',topic:'Topic',subtopics:['Subtopic']}),
  makeFeedback('sub-collision-2',{student:'sc2',subject:'A',cls:'B|C',chapter:'Chapter',topic:'Topic',subtopics:['Subtopic']}),
];
const subtopicCollisionModel = buildStudentInsightsModel({asOfDate:asOf,feedback:subtopicCollisionRows,doubts:[],chapters:[]});
assert.equal(subtopicCollisionModel.subtopics.length,2,'subtopic keys must preserve every context dimension without delimiter collisions');
const collisionTeacher = buildTeacherInsightsModel({asOfDate:asOf,academicYearLabel:'2026–27',feedback:collisionRows.map((r,i)=>({...r,assignmentUuid:i===0?'a|b':'a'})),doubts:[],assignments:[{id:'a|b',teacherUuid:'t1',teacherName:'T',className:'8',sectionName:'A',subjectName:'Mathematics'},{id:'a',teacherUuid:'t1',teacherName:'T',className:'9',sectionName:'A',subjectName:'Mathematics'}],chapters:[]});
assert.equal(collisionTeacher.topics.length,2,'teacher topic keys must be collision-safe');
const collisionSchool = buildSchoolInsightsModel({asOfDate:asOf,academicYearLabel:'2026–27',feedback:collisionRows,doubts:[],classrooms:[],trends:[],students:[]});
assert.equal(collisionSchool.topics.length,2,'school topic keys must be collision-safe');
assert.notEqual(insightTupleKey(['A|B','C','D']),insightTupleKey(['A','B|C','D']));
assert.notEqual(insightPairKey('lesson|part','student'),insightPairKey('lesson','part|student'));

// Teacher chapter filtering must use the explicit assignment identity, not a delimiter prefix.
const chapterFilterRows = [
  { key: insightPairKey('assignment-1','algebra'), assignmentUuid:'assignment-1', chapterName:'Algebra' },
  { key: insightPairKey('assignment-2','algebra'), assignmentUuid:'assignment-2', chapterName:'Algebra' },
];
assert.deepEqual(filterInsightChaptersByAssignment(chapterFilterRows,'assignment-1'),[chapterFilterRows[0]],'selecting one teacher assignment must retain only its chapter rows');
assert.deepEqual(filterInsightChaptersByAssignment(chapterFilterRows,'assignment-2'),[chapterFilterRows[1]],'a second assignment must not leak into the selected chapter results');
assert.deepEqual(filterInsightChaptersByAssignment(chapterFilterRows,'ALL'),chapterFilterRows,'the all-assignments view must retain every chapter row');


// Teacher subtopic identity and its denominator must remain inside the exact assignment.
// Two assignments may share a classroom/subject/chapter/topic while representing
// different teacher-assignment records; one assignment's feedback must not dilute
// or leak into the other assignment's subtopic chart or drill-down.
const sameClassAssignments = [
  {id:'assignment-1',teacherUuid:'t1',teacherName:'T',className:'8',sectionName:'A',subjectName:'Mathematics'},
  {id:'assignment-2',teacherUuid:'t1',teacherName:'T',className:'8',sectionName:'A',subjectName:'Mathematics'},
];
const assignmentScopedRows = [
  ...Array.from({length:5},(_,i)=>makeFeedback(`as1-${i}`,{assignment:'assignment-1',student:`as1-student-${i%3}`,subtopics:['Transposition']})),
  ...Array.from({length:5},(_,i)=>makeFeedback(`as2-${i}`,{assignment:'assignment-2',student:`as2-student-${i%3}`,subtopics:[]})),
];
const assignmentScopedModel = buildTeacherInsightsModel({asOfDate:asOf,academicYearLabel:'2026–27',feedback:assignmentScopedRows,doubts:[],assignments:sameClassAssignments,chapters:[]});
assert.equal(assignmentScopedModel.subtopics.length,1,'a subtopic reported only in assignment 1 must not be diluted by assignment 2');
assert.equal(assignmentScopedModel.subtopics[0].records.length,5,'assignment 1 subtopic drilldown must contain only assignment 1 records');
assert.ok(assignmentScopedModel.subtopics[0].records.every(r=>r.assignmentUuid==='assignment-1'),'teacher subtopic records must stay within the selected assignment');
assert.equal(assignmentScopedModel.subtopics[0].topicFeedbackResponses,5,'teacher subtopic denominator must use only its own assignment');
assert.equal(assignmentScopedModel.subtopics[0].distinctStudents,3);
assert.equal(assignmentScopedModel.subtopics[0].difficultySharePercent,100,'assignment 1 difficulty share must be 100%, not diluted by another assignment');
const bothAssignmentSubtopics = [
  ...Array.from({length:5},(_,i)=>makeFeedback(`both1-${i}`,{assignment:'assignment-1',student:`both1-student-${i%3}`,subtopics:['Transposition']})),
  ...Array.from({length:5},(_,i)=>makeFeedback(`both2-${i}`,{assignment:'assignment-2',student:`both2-student-${i%3}`,subtopics:['Transposition']})),
];
const bothAssignmentModel = buildTeacherInsightsModel({asOfDate:asOf,academicYearLabel:'2026–27',feedback:bothAssignmentSubtopics,doubts:[],assignments:sameClassAssignments,chapters:[]});
assert.equal(bothAssignmentModel.subtopics.length,2,'the same subtopic in two assignments must remain two independently filterable groups');
assert.deepEqual(bothAssignmentModel.subtopics.map(g=>g.records.every(r=>r.assignmentUuid===g.records[0].assignmentUuid)),[true,true]);
assert.deepEqual(bothAssignmentModel.subtopics.map(g=>g.topicFeedbackResponses),[5,5]);
assert.deepEqual(bothAssignmentModel.subtopics.map(g=>g.difficultySharePercent),[100,100]);


// V11 regression: the teacher subtopic chart must not silently truncate after 14 groups.
const manySubtopicFeedback = Array.from({length:20},(_,i)=>makeFeedback(`many-subtopic-${i}`,{assignment:'assignment-1',student:`many-student-${i}`,subtopics:[`Distinct subtopic ${i+1}`]}));
const manySubtopicModel = buildTeacherInsightsModel({asOfDate:asOf,academicYearLabel:'2026–27',feedback:manySubtopicFeedback,doubts:[],assignments:sameClassAssignments,chapters:[]});
assert.equal(manySubtopicModel.subtopics.length,20,'the teacher analytics model must retain every distinct reported subtopic');
assert.equal(new Set(manySubtopicModel.subtopics.map(g=>g.key)).size,20,'all distinct teacher subtopics must retain unique identities');
const teacherComponentSource = await readFile(new URL('../components/TeacherClassroomInsightsPage.tsx', import.meta.url), 'utf8');
const teacherStylesSource = await readFile(new URL('../styles/teacherClassroomInsights.css', import.meta.url), 'utf8');
assert.match(teacherComponentSource,/const selectedSubtopics = useMemo\(\(\) => allSelectedSubtopics, \[allSelectedSubtopics\]\);/,'teacher subtopic chart input must not be truncated');
assert.match(teacherStylesSource,/\.tci-chart\{overflow-y:auto/,'teacher chart container must keep large subtopic charts scrollable');

// Whitespace-only source topic must fall through to a valid feedback-row topic.
assert.equal(firstNonEmptyInsightLabel('   ','Electricity'), 'Electricity');
assert.equal(firstNonEmptyInsightLabel('  ','  '), '');
assert.deepEqual(buildInsightDateWindow('2026-12-13',30),{startDate:'2026-11-14',endDate:'2026-12-13'},'school reporting window must end on the India-local date passed by the repository');
assert.deepEqual(buildInsightDateWindow('2026-12-13',1),{startDate:'2026-12-13',endDate:'2026-12-13'});

// Large deterministic permutation run: every valid doubt must land in exactly one bucket.
let seed = 123456789;
const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const generated = [];
for (let i=0;i<100000;i++) generated.push(makeDoubt(`g${i}`, Math.floor(random()*181)));
const large = buildDoubtAging(generated,asOf);
assert.equal(large.records.length,100000);
assert.equal(large.buckets.reduce((n,b)=>n+b.count,0),100000);
assert.equal(new Set(large.buckets.flatMap(b=>b.records.map(r=>r.id))).size,100000);

console.log(JSON.stringify({status:'PASS',targetedAssertions:69,generatedDoubts:100000,bucketBoundaryCases:boundaries.length,invalidDateCases:4,attentionThresholdCases:4}));
