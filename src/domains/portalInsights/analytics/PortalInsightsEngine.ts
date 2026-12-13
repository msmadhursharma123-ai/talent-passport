import type {
  InsightAssignmentRecord,
  InsightChapterRecord,
  InsightClassroomRecord,
  InsightDoubtBucket,
  InsightDoubtRecord,
  InsightFeedbackRecord,
  InsightGroup,
  InsightStudentAttentionGroup,
  InsightSubtopicGroup,
  InsightTrendPoint,
  PortalInsightsModel,
  UnderstandingBand,
  InsightAttentionLabel,
} from "../types/PortalInsightsTypes";
import type { CanonicalExamPreparationRow } from "../../examPreparationIntelligence/canonical/ExamPreparationTypes";
import { latestFeedbackByStudent } from "../../learningAnalytics/canonical/LearningAnalyticsCanonicalService";

const COMPLETE = "i completely understood.";
const PARTIAL = "i partially understood.";
const NONE = "i didn't understand.";
const clean = (value: unknown) => String(value ?? "").trim();
const norm = (value: unknown) => clean(value).toLocaleLowerCase("en").replace(/\s+/g, " ");
const compareText = (a: unknown, b: unknown) => { const left = String(a ?? ""); const right = String(b ?? ""); return left < right ? -1 : left > right ? 1 : 0; };
const MISSING_SUBJECT_LABEL = "Subject unavailable";
const subjectDisplayName = (row: Pick<InsightFeedbackRecord, "subjectName" | "subjectMissing">) => row.subjectMissing ? MISSING_SUBJECT_LABEL : row.subjectName;
export function insightSubjectKey(subjectName: unknown, subjectMissing = !clean(subjectName)): string {
  return insightTupleKey([subjectMissing ? "missing" : "known", subjectMissing ? "" : norm(subjectName)]);
}
export function buildInsightSubjectOptions(items: Array<{ key: string; label: string; missing: boolean }>): Array<{ key: string; label: string; missing: boolean }> {
  const byKey = new Map<string, { key: string; label: string; missing: boolean }>();
  for (const item of items) {
    const prior = byKey.get(item.key);
    if (!prior || item.label < prior.label) byKey.set(item.key, item);
  }
  const options = Array.from(byKey.values()).sort((a, b) => compareText(a.key, b.key));
  const knownLabels = new Set(options.filter((option) => !option.missing).map((option) => norm(option.label)));
  const usedLabels = new Set(knownLabels);
  const disambiguated = options.map((option) => {
    if (!option.missing || !knownLabels.has(norm(option.label))) return option;
    let label = `${option.label} · missing metadata`;
    let suffix = 2;
    while (usedLabels.has(norm(label))) label = `${option.label} · missing metadata (${suffix++})`;
    usedLabels.add(norm(label));
    return { ...option, label };
  });
  return disambiguated.sort((a, b) => compareText(a.label, b.label) || compareText(a.key, b.key));
}
const subjectIdentityKey = (row: Pick<InsightFeedbackRecord, "subjectName" | "subjectMissing">) => insightSubjectKey(row.subjectName, row.subjectMissing);
function disambiguateMissingSubjectLabels<T extends { label: string; subjectMissing: boolean }>(groups: T[]): T[] {
  const knownLabels = new Set(groups.filter((group) => !group.subjectMissing).map((group) => norm(group.label)));
  const usedLabels = new Set(groups.filter((group) => !group.subjectMissing).map((group) => norm(group.label)));
  return groups.map((group) => {
    if (!group.subjectMissing || !knownLabels.has(norm(group.label))) return group;
    let label = `${group.label} · missing metadata`;
    let suffix = 2;
    while (usedLabels.has(norm(label))) label = `${group.label} · missing metadata (${suffix++})`;
    usedLabels.add(norm(label));
    return { ...group, label };
  });
}
function disambiguateMissingDisplayLabels<T extends { displayLabel: string; subjectMissing: boolean }>(items: T[]): T[] {
  const knownLabels = new Set(items.filter((item) => !item.subjectMissing).map((item) => norm(item.displayLabel)));
  const usedLabels = new Set(knownLabels);
  return items.map((item) => {
    if (!item.subjectMissing || !knownLabels.has(norm(item.displayLabel))) return item;
    let displayLabel = `${item.displayLabel} · missing metadata`;
    let suffix = 2;
    while (usedLabels.has(norm(displayLabel))) displayLabel = `${item.displayLabel} · missing metadata (${suffix++})`;
    usedLabels.add(norm(displayLabel));
    return { ...item, displayLabel };
  });
}
export function insightTupleKey(values: unknown[]): string { return JSON.stringify(values.map((value) => String(value ?? ""))); }
export function insightPairKey(first: unknown, second: unknown): string { return insightTupleKey([first, second]); }
export function insightClassroomKey(className: unknown, sectionName: unknown): string {
  return insightTupleKey([norm(className), norm(sectionName)]);
}
export function buildInsightClassOptions(items: Array<{ className: unknown; sectionName: unknown }>): Array<{ key: string; label: string }> {
  const byKey = new Map<string, { key: string; label: string }>();
  for (const item of items) {
    const className = clean(item.className);
    const sectionName = clean(item.sectionName);
    const key = insightClassroomKey(className, sectionName);
    const label = `Class ${JSON.stringify(className || "not recorded")} · Section ${JSON.stringify(sectionName || "not recorded")}`;
    const prior = byKey.get(key);
    if (!prior || compareText(label, prior.label) < 0) byKey.set(key, { key, label });
  }
  return Array.from(byKey.values()).sort((a, b) => compareText(a.label, b.label) || compareText(a.key, b.key));
}
export function relatedInsightDoubts(
  records: InsightFeedbackRecord[],
  doubts: InsightDoubtRecord[],
  conceptName?: unknown,
): InsightDoubtRecord[] {
  const keys = new Set<string>();
  for (const row of records) {
    const dailyLogUuid = clean(row.dailyLogUuid);
    const studentUuid = clean(row.studentUuid);
    const assignmentUuid = clean(row.assignmentUuid);
    if (!dailyLogUuid || !studentUuid || !assignmentUuid) continue;
    keys.add(insightTupleKey([
      dailyLogUuid, studentUuid, assignmentUuid, subjectIdentityKey(row),
      norm(row.className), norm(row.sectionName), norm(row.topicName),
    ]));
  }
  const conceptKey = conceptName === undefined ? null : norm(conceptName);
  return doubts.filter((doubt) => {
    const dailyLogUuid = clean(doubt.dailyLogUuid);
    const studentUuid = clean(doubt.studentUuid);
    const assignmentUuid = clean(doubt.teacherAssignmentUuid);
    if (!dailyLogUuid || !studentUuid || !assignmentUuid) return false;
    const key = insightTupleKey([
      dailyLogUuid, studentUuid, assignmentUuid, doubt.subjectKey,
      norm(doubt.className), norm(doubt.sectionName), norm(doubt.topicName),
    ]);
    return keys.has(key) && (conceptKey === null || norm(doubt.conceptName) === conceptKey);
  });
}
export function filterInsightChaptersByAssignment<T extends { assignmentUuid?: string | null }>(chapters: T[], assignmentUuid: string): T[] {
  return assignmentUuid === "ALL" ? chapters : chapters.filter((chapter) => clean(chapter.assignmentUuid) === assignmentUuid);
}
export function firstNonEmptyInsightLabel(...values: unknown[]): string { for (const value of values) { const label = clean(value); if (label) return label; } return ""; }
export function buildInsightDateWindow(asOfDate: string, days: number): { startDate: string; endDate: string } {
  const endDate = dateKey(asOfDate);
  if (!endDate || endDate !== clean(asOfDate) || !Number.isInteger(days) || days < 1) throw new Error("A valid date and positive whole-day window are required.");
  const start = new Date(`${endDate}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return { startDate: start.toISOString().slice(0, 10), endDate };
}
const dateKey = (value: unknown) => {
  const raw = clean(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) { const part = raw.slice(0, 10); const check = new Date(`${part}T00:00:00Z`); if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0, 10) !== part) return ""; if (raw.length === 10) return part; }
  if (!raw) return "";
  const parsed = new Date(raw);
  if (!Number.isFinite(parsed.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(parsed);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
};
const dayNumber = (date: string) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
const bandOf = (value: unknown): UnderstandingBand => {
  const v = norm(value);
  if (v === COMPLETE) return "complete";
  if (v === PARTIAL) return "partial";
  if (v === NONE) return "not_understood";
  return "unclassified";
};
function numericInsightValue(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}
export function safeInsightPercent(value: unknown): number | null {
  const n = numericInsightValue(value);
  return n !== null && n >= 0 && n <= 100 ? n : null;
}
export function safeInsightCount(value: unknown): number | null {
  const n = numericInsightValue(value);
  return n !== null && n >= 0 && Number.isInteger(n) ? n : null;
}
const unique = (values: string[]) => {
  // Keep the first position of each normalized value so the source selection order
  // of distinct subtopics remains intact, but choose the display representative
  // deterministically when one record contains case/whitespace duplicates.
  const positions = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const value of values) {
    const label = clean(value);
    const key = norm(label);
    if (!label) continue;
    if (!positions.has(key)) positions.set(key, positions.size);
    const prior = labels.get(key);
    if (prior === undefined || label < prior) labels.set(key, label);
  }
  return Array.from(labels.entries())
    .sort(([keyA], [keyB]) => positions.get(keyA)! - positions.get(keyB)!)
    .map(([, label]) => label);
};

/**
 * Apply the Learning Analytics canonical one-response-per-student-per-lesson
 * rule before Portal Insights builds topic/subtopic distributions. Grouping is
 * per daily log (lesson), not across a student's entire reporting period.
 * Stable timestamp/ID ordering makes equal-timestamp duplicates deterministic.
 */
export function latestInsightFeedbackByLesson<T extends {
  daily_log_uuid?: unknown;
  student_uuid?: unknown;
  id?: unknown;
  submitted_at?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
}>(feedback: T[]): T[] {
  const byLesson = new Map<string, T[]>();
  for (const row of feedback ?? []) {
    const lessonId = clean(row.daily_log_uuid);
    if (!lessonId || !clean(row.student_uuid)) continue;
    const rows = byLesson.get(lessonId) ?? [];
    rows.push(row);
    byLesson.set(lessonId, rows);
  }

  const output: T[] = [];
  for (const rows of byLesson.values()) {
    rows.sort((a, b) => {
      const timestamp = (row: T) => {
        const value = row.submitted_at ?? row.created_at ?? row.updated_at ?? "";
        const parsed = new Date(value as any).getTime();
        return Number.isFinite(parsed) ? parsed : 0;
      };
      return timestamp(a) - timestamp(b) || compareText(clean(a.id), clean(b.id));
    });
    output.push(...latestFeedbackByStudent(rows));
  }
  return output;
}

export function buildFeedbackRecord(input: any): InsightFeedbackRecord {
  const rawSubjectName = clean(input.subjectName);
  return {
    id: clean(input.id), dailyLogUuid: clean(input.dailyLogUuid), studentUuid: clean(input.studentUuid),
    studentName: clean(input.studentName) || "Student", assignmentUuid: clean(input.assignmentUuid),
    className: clean(input.className), sectionName: clean(input.sectionName), subjectName: rawSubjectName || MISSING_SUBJECT_LABEL,
    subjectMissing: !rawSubjectName,
    chapterName: clean(input.chapterName) || "Chapter not recorded", topicName: clean(input.topicName),
    date: dateKey(input.date), understandingLevel: clean(input.understandingLevel), band: bandOf(input.understandingLevel),
    difficultSubtopics: unique(Array.isArray(input.difficultSubtopics) ? input.difficultSubtopics.map(clean) : []),
    note: clean(input.note),
  };
}

const stableFeedbackOrder = (a: InsightFeedbackRecord, b: InsightFeedbackRecord) =>
  compareText(a.date, b.date) || compareText(a.id, b.id) ||
  compareText(a.dailyLogUuid, b.dailyLogUuid) || compareText(a.studentUuid, b.studentUuid);

function distribution(records: InsightFeedbackRecord[]) {
  const valid = records.filter((r) => r.band !== "unclassified");
  return {
    complete: valid.filter((r) => r.band === "complete").length,
    partial: valid.filter((r) => r.band === "partial").length,
    notUnderstood: valid.filter((r) => r.band === "not_understood").length,
    unclassified: records.length - valid.length,
    responses: valid.length,
    distinctStudents: new Set(valid.map((r) => r.studentUuid).filter(Boolean)).size,
  };
}

function attentionLabel(percent: number | null, responses: number, students: number, mode: "student" | "teacher" | "school"): InsightAttentionLabel {
  const minResponses = mode === "student" ? 2 : mode === "teacher" ? 5 : 10;
  const minStudents = mode === "student" ? 1 : mode === "teacher" ? 3 : 5;
  if (percent === null || responses < minResponses || students < minStudents) return "Limited feedback";
  if (percent >= 50) return "Needs attention";
  if (percent >= 25) return "Worth revisiting";
  return "Going well";
}
function withTopicAttention(group: InsightGroup, mode: "student" | "teacher" | "school"): InsightGroup {
  const d = group.distribution;
  const percent = d.responses ? ((d.partial + d.notUnderstood) / d.responses) * 100 : null;
  return { ...group, difficultyPercent: percent, attentionLabel: attentionLabel(percent, d.responses, d.distinctStudents, mode) };
}

export function summarizeInsightFeedbackGroup(records: InsightFeedbackRecord[], key: string, label: string, mode: "student" | "teacher" | "school"): InsightGroup | null {
  const group = groupFeedback(records, () => key, () => label)[0];
  return group ? withTopicAttention(group, mode) : null;
}

function groupFeedback(records: InsightFeedbackRecord[], keyOf: (r: InsightFeedbackRecord) => string, labelOf: (r: InsightFeedbackRecord) => string) {
  const groups = new Map<string, InsightFeedbackRecord[]>();
  for (const row of records) {
    const key = keyOf(row);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  return Array.from(groups.entries()).map(([key, sourceRows]): InsightGroup => {
    const rows = sourceRows.slice().sort(stableFeedbackOrder);
    const representative = rows.slice().sort((a, b) => compareText(labelOf(a), labelOf(b)) || compareText(a.id, b.id))[0];
    return {
      key, label: labelOf(representative), subjectName: subjectDisplayName(representative), subjectKey: subjectIdentityKey(representative), subjectMissing: representative.subjectMissing, className: representative.className,
      sectionName: representative.sectionName, topicName: representative.topicName, chapterName: representative.chapterName,
      distribution: distribution(rows),
      difficultSubtopics: unique(rows.flatMap((r) => r.difficultSubtopics)).length,
      records: rows,
    };
  });
}

function buildSubtopics(records: InsightFeedbackRecord[], doubts: InsightDoubtRecord[], mode: "student" | "teacher" | "school"): InsightSubtopicGroup[] {
  type TopicStats = { responses: number; students: Set<string> };
  type IndexedDoubt = { row: InsightDoubtRecord; index: number };
  const groups = new Map<string, {
    records: InsightFeedbackRecord[];
    label: string;
    subject: string;
    subjectKey: string;
    subjectMissing: boolean;
    subjectRaw: string;
    cls: string;
    section: string;
    chapter: string;
    topic: string;
    assignmentUuid: string;
    topicKey: string;
  }>();
  const topicStats = new Map<string, TopicStats>();
  const doubtIndex = new Map<string, IndexedDoubt[]>();

  const topicKeyFor = (row: InsightFeedbackRecord) => {
    const identity = [
      subjectIdentityKey(row), norm(row.className), norm(row.sectionName),
      norm(row.chapterName), norm(row.topicName),
    ];
    return mode === "teacher"
      ? insightTupleKey([row.assignmentUuid, ...identity])
      : insightTupleKey(identity);
  };

  // Build topic denominators once. The previous implementation rescanned every
  // feedback row for every subtopic group, which became quadratic for broad reports.
  for (const row of records) {
    if (row.band === "unclassified") continue;
    const topicKey = topicKeyFor(row);
    const stats = topicStats.get(topicKey) ?? { responses: 0, students: new Set<string>() };
    stats.responses += 1;
    if (row.studentUuid) stats.students.add(row.studentUuid);
    topicStats.set(topicKey, stats);

    for (const subtopic of row.difficultSubtopics) {
      const identity = [
        subjectIdentityKey(row), norm(row.className), norm(row.sectionName),
        norm(row.chapterName), norm(row.topicName), norm(subtopic),
      ];
      const key = mode === "teacher"
        ? insightTupleKey([row.assignmentUuid, ...identity])
        : insightTupleKey(identity);
      const group = groups.get(key) ?? {
        records: [], label: subtopic, subject: subjectDisplayName(row),
        subjectKey: subjectIdentityKey(row), subjectMissing: row.subjectMissing,
        subjectRaw: row.subjectName, cls: row.className, section: row.sectionName,
        chapter: row.chapterName, topic: row.topicName,
        assignmentUuid: row.assignmentUuid, topicKey,
      };
      if (subtopic < group.label) group.label = subtopic;
      group.records.push(row);
      groups.set(key, group);
    }
  }

  // Index doubt evidence by the exact same lesson/student/assignment/subject/
  // classroom/topic/concept identity used by relatedInsightDoubts().
  // This avoids scanning the complete doubt population once per subtopic.
  for (const [index, doubt] of doubts.entries()) {
    const dailyLogUuid = clean(doubt.dailyLogUuid);
    const studentUuid = clean(doubt.studentUuid);
    const assignmentUuid = clean(doubt.teacherAssignmentUuid);
    if (!dailyLogUuid || !studentUuid || !assignmentUuid) continue;
    const key = insightTupleKey([
      dailyLogUuid, studentUuid, assignmentUuid, doubt.subjectKey,
      norm(doubt.className), norm(doubt.sectionName), norm(doubt.topicName),
      norm(doubt.conceptName),
    ]);
    const list = doubtIndex.get(key) ?? [];
    list.push({ row: doubt, index });
    doubtIndex.set(key, list);
  }

  const built = Array.from(groups.entries()).map(([key, group]) => {
    const orderedRecords = group.records.slice().sort(stableFeedbackOrder);
    const representative = orderedRecords.slice().sort((a, b) =>
      compareText(subjectDisplayName(a), subjectDisplayName(b)) ||
      compareText(a.className, b.className) || compareText(a.sectionName, b.sectionName) ||
      compareText(a.chapterName, b.chapterName) || compareText(a.topicName, b.topicName) ||
      compareText(a.id, b.id)
    )[0];
    const students = new Set(orderedRecords.map((r) => r.studentUuid).filter(Boolean));
    const topic = topicStats.get(group.topicKey);
    const topicRows = topic?.responses ?? 0;
    const topicStudents = topic?.students ?? new Set<string>();
    const share = mode === "student"
      ? (topicRows ? group.records.length / topicRows * 100 : null)
      : (topicStudents.size ? students.size / topicStudents.size * 100 : null);
    const attention = attentionLabel(share, topicRows, topicStudents.size, mode);
    const label = attention === "Going well" ? "Lower reported difficulty" : attention;

    const relatedKeys = new Set<string>();
    for (const row of orderedRecords) {
      const dailyLogUuid = clean(row.dailyLogUuid);
      const studentUuid = clean(row.studentUuid);
      const assignmentUuid = clean(row.assignmentUuid);
      if (!dailyLogUuid || !studentUuid || !assignmentUuid) continue;
      relatedKeys.add(insightTupleKey([
        dailyLogUuid, studentUuid, assignmentUuid, subjectIdentityKey(row),
        norm(row.className), norm(row.sectionName), norm(row.topicName), norm(group.label),
      ]));
    }
    const relatedIndexed: IndexedDoubt[] = [];
    for (const relatedKey of relatedKeys) {
      relatedIndexed.push(...(doubtIndex.get(relatedKey) ?? []));
    }
    relatedIndexed.sort((a, b) => a.index - b.index);
    const related = relatedIndexed.map((item) => item.row);

    return {
      key, label: group.label,
      // Keep chart labels compact; hierarchy remains available in the detail drawer.
      displayLabel: `${group.label} · ${subjectDisplayName(representative)}`,
      subjectName: subjectDisplayName(representative), subjectKey: group.subjectKey,
      subjectMissing: group.subjectMissing, className: representative.className,
      sectionName: representative.sectionName, topicName: representative.topicName,
      chapterName: representative.chapterName, feedbackResponses: orderedRecords.length,
      distinctStudents: students.size, topicFeedbackResponses: topicRows,
      topicDistinctStudents: topicStudents.size, difficultySharePercent: share,
      attentionLabel: label, relatedOpenDoubts: related.length, records: orderedRecords,
    };
  });
  const knownDisplayLabels = new Set(built.filter((group) => !group.subjectMissing).map((group) => norm(group.displayLabel)));
  const usedDisplayLabels = new Set(knownDisplayLabels);
  const disambiguated = built.map((group) => {
    if (!group.subjectMissing || !knownDisplayLabels.has(norm(group.displayLabel))) return group;
    let displayLabel = `${group.displayLabel} · missing metadata`;
    let suffix = 2;
    while (usedDisplayLabels.has(norm(displayLabel))) displayLabel = `${group.displayLabel} · missing metadata (${suffix++})`;
    usedDisplayLabels.add(norm(displayLabel));
    return { ...group, displayLabel };
  });
  return disambiguated.sort((a, b) =>
    b.distinctStudents - a.distinctStudents || b.feedbackResponses - a.feedbackResponses ||
    compareText(a.displayLabel, b.displayLabel) || compareText(a.key, b.key)
  );
}

export function buildDoubtAging(rows: CanonicalExamPreparationRow[], asOfDate: string): { buckets: InsightDoubtBucket[]; unaged: number; records: InsightDoubtRecord[]; allRecords: InsightDoubtRecord[] } {
  const definitions = [
    { key: "0-5", label: "0–5 days", min: 0, max: 5 },
    { key: "6-10", label: "6–10 days", min: 6, max: 10 },
    { key: "11-30", label: "11–30 days", min: 11, max: 30 },
    { key: "31-60", label: "31–60 days", min: 31, max: 60 },
    { key: "61+", label: "61+ days", min: 61, max: Number.POSITIVE_INFINITY },
  ];
  const normalizedAsOfDate = dateKey(asOfDate);
  if (!normalizedAsOfDate || normalizedAsOfDate !== clean(asOfDate)) throw new Error("Doubt aging requires a valid YYYY-MM-DD as-of date.");
  const today = dayNumber(normalizedAsOfDate);
  const allRecords: InsightDoubtRecord[] = [];
  const records: InsightDoubtRecord[] = [];
  let unaged = 0;
  for (const row of rows) {
    const date = dateKey(row.canonicalDate);
    const age = date && Number.isFinite(dayNumber(date)) && Number.isFinite(today) && dayNumber(date) <= today ? today - dayNumber(date) : null;
    const rawSubjectName = clean(row.subjectName);
    const subjectMissing = !rawSubjectName;
    const record: InsightDoubtRecord = { id: clean(row.id), subjectKey: insightSubjectKey(rawSubjectName, subjectMissing), subjectMissing, studentUuid: clean(row.studentUuid), studentName: clean(row.studentName) || "Student",
      teacherUuid: row.teacherUuid ?? null, teacherAssignmentUuid: clean(row.teacherAssignmentUuid), dailyLogUuid: row.dailyLogUuid ?? null,
      className: clean(row.className), sectionName: clean(row.sectionName), subjectName: rawSubjectName || MISSING_SUBJECT_LABEL, topicName: clean(row.topicName),
      conceptName: clean(row.conceptName), canonicalDate: date, ageDays: age, source: row.source };
    allRecords.push(record);
    if (age === null) { unaged += 1; continue; }
    records.push(record);
  }
  const buckets = definitions.map((d) => {
    const bucketRecords = records.filter((r) => r.ageDays !== null && r.ageDays >= d.min && r.ageDays <= d.max);
    return { key: d.key, label: d.label, count: bucketRecords.length, records: bucketRecords };
  });
  const unagedRecords = allRecords.filter((r) => r.ageDays === null);
  buckets.push({ key: "unaged", label: "Date needs review", count: unagedRecords.length, records: unagedRecords });
  const stableRecordOrder = (a: InsightDoubtRecord, b: InsightDoubtRecord) =>
    compareText(a.canonicalDate, b.canonicalDate) || compareText(a.id, b.id) || compareText(a.studentUuid, b.studentUuid);
  allRecords.sort(stableRecordOrder);
  records.sort(stableRecordOrder);
  for (const bucket of buckets) bucket.records.sort(stableRecordOrder);
  return { buckets, unaged, records, allRecords };
}

export function buildTrend(records: InsightFeedbackRecord[]): InsightTrendPoint[] {
  const byWeek = new Map<string, InsightFeedbackRecord[]>();
  for (const row of records) {
    if (!row.date) continue;
    const day = new Date(`${row.date}T00:00:00Z`);
    const weekday = (day.getUTCDay() + 6) % 7;
    day.setUTCDate(day.getUTCDate() - weekday);
    const week = day.toISOString().slice(0, 10);
    const list = byWeek.get(week) ?? [];
    list.push(row);
    byWeek.set(week, list);
  }
  return Array.from(byWeek.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([date, rows]) => {
    const d = distribution(rows);
    return { date, label: new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
      complete: d.complete, partial: d.partial, notUnderstood: d.notUnderstood, responses: d.responses, unclassified: rows.filter((r) => r.band === "unclassified").length,
      understandingRate: d.responses ? (d.complete / d.responses) * 100 : null };
  });
}

export function buildWeeklyInsightTrend(records: InsightFeedbackRecord[]): InsightTrendPoint[] { return buildTrend(records); }
export function buildDailyInsightTrend(records: InsightFeedbackRecord[]): InsightTrendPoint[] {
  const groups = new Map<string, InsightFeedbackRecord[]>();
  for (const row of records) { const date = dateKey(row.date); if (!date) continue; const list = groups.get(date) ?? []; list.push(row); groups.set(date, list); }
  return Array.from(groups.entries()).sort(([a],[b])=>a.localeCompare(b)).map(([date, rows]) => { const d = distribution(rows); return { date, label: date.slice(5), complete: d.complete, partial: d.partial, notUnderstood: d.notUnderstood, responses: d.responses, unclassified: rows.filter((r) => r.band === "unclassified").length, understandingRate: null }; });
}

export function buildStudentInsightsModel(input: {
  asOfDate: string; feedback: InsightFeedbackRecord[]; doubts: CanonicalExamPreparationRow[]; chapters: any[];
}): PortalInsightsModel {
  const aging = buildDoubtAging(input.doubts, input.asOfDate);
  const subjects = disambiguateMissingSubjectLabels(groupFeedback(input.feedback, (r) => subjectIdentityKey(r), (r) => subjectDisplayName(r))).sort((a,b) => compareText(a.label, b.label) || compareText(a.key, b.key));
  const topics = disambiguateMissingSubjectLabels(groupFeedback(input.feedback.filter((r) => Boolean(clean(r.topicName))), (r) => insightTupleKey([subjectIdentityKey(r), norm(r.chapterName), norm(r.topicName)]), (r) => `${r.topicName || "Topic not recorded"} · ${subjectDisplayName(r)}`)).map((g) => withTopicAttention(g, "student")).sort((a,b) =>
    (b.distribution.notUnderstood + b.distribution.partial) - (a.distribution.notUnderstood + a.distribution.partial) || compareText(a.label, b.label) || compareText(a.key, b.key)
  );
  const chapters: InsightChapterRecord[] = input.chapters.map((r: any) => {
    const rawSubjectName = clean(r.subjectName);
    const subjectMissing = r.subjectMissing === true || !rawSubjectName;
    const subjectName = rawSubjectName || MISSING_SUBJECT_LABEL;
    const subjectKey = insightSubjectKey(rawSubjectName, subjectMissing);
    const assignmentUuid = clean(r.assignmentUuid);
    const chapterName = clean(r.chapterName);
    return { key: insightTupleKey([assignmentUuid, subjectKey, norm(chapterName)]), assignmentUuid, chapterName, subjectName, subjectKey, subjectMissing,
      displayLabel: `${subjectName} · ${chapterName}`,
      understandingRate: safeInsightPercent(r.understandingRate), doubtsRaised: safeInsightCount(r.doubtsRaised), doubtsResolved: safeInsightCount(r.doubtsResolved),
      activeDoubts: safeInsightCount(r.activeDoubts), doubtClosureRate: safeInsightPercent(r.doubtClosureRate) };
  }).sort((a, b) => compareText(a.displayLabel, b.displayLabel) || compareText(a.key, b.key));
  const displayChapters = disambiguateMissingDisplayLabels(chapters).sort((a, b) => compareText(a.displayLabel, b.displayLabel) || compareText(a.key, b.key));
  return { mode: "student", asOfDate: input.asOfDate, academicYearLabel: "Your current classes", periodLabel: "Last 90 days", feedbackAvailable: input.feedback.length > 0,
    doubtsAvailable: true, warnings: [], subjects, topics, subtopics: buildSubtopics(input.feedback, aging.allRecords, "student"), chapters: displayChapters, classrooms: [], trends: buildTrend(input.feedback),
    doubtBuckets: aging.buckets, allDoubts: aging.allRecords, totalUnresolvedDoubts: aging.allRecords.length, unagedDoubts: aging.unaged, studentAttention: [] };
}

export function buildTeacherInsightsModel(input: {
  asOfDate: string; academicYearLabel: string; feedback: InsightFeedbackRecord[]; doubts: CanonicalExamPreparationRow[];
  assignments: InsightAssignmentRecord[]; chapters: Array<{ assignmentUuid: string; rows: any[] }>;
}): PortalInsightsModel {
  const aging = buildDoubtAging(input.doubts, input.asOfDate);
  const classrooms: InsightGroup[] = input.assignments.map((a) => {
    const records = input.feedback.filter((r) => r.assignmentUuid === a.id);
    return { key: a.id, label: `Class ${a.className} · ${a.sectionName} · ${clean(a.subjectName) || MISSING_SUBJECT_LABEL}`, subjectName: clean(a.subjectName) || MISSING_SUBJECT_LABEL, subjectKey: insightSubjectKey(a.subjectName), subjectMissing: !clean(a.subjectName), className: a.className, sectionName: a.sectionName, topicName: "", chapterName: "", distribution: distribution(records), difficultSubtopics: unique(records.flatMap((r) => r.difficultSubtopics)).length, records, responseCoveragePercent: a.responseRate ?? null, eligibleStudents: a.totalStudents ?? null };
  }).sort((a,b) => compareText(a.label, b.label) || compareText(a.key, b.key));
  const disambiguatedClassrooms = disambiguateMissingSubjectLabels(classrooms);
  const assignmentById = new Map(input.assignments.map((a) => [a.id, a]));
  const topics = disambiguateMissingSubjectLabels(groupFeedback(input.feedback.filter((r) => Boolean(clean(r.topicName))), (r) => insightTupleKey([r.assignmentUuid, subjectIdentityKey(r), norm(r.chapterName), norm(r.topicName)]), (r) => `${r.topicName || "Topic not recorded"} · ${subjectDisplayName(r)}`)).map((g) => withTopicAttention(g, "teacher")).sort((a,b) =>
    (b.distribution.notUnderstood + b.distribution.partial) - (a.distribution.notUnderstood + a.distribution.partial) || compareText(a.label, b.label) || compareText(a.key, b.key)
  );
  const chapters: InsightChapterRecord[] = disambiguateMissingDisplayLabels(input.chapters.flatMap((assignment) => assignment.rows.map((r: any) => { const a = assignmentById.get(assignment.assignmentUuid); const subjectMissing = !clean(a?.subjectName); return { key: insightPairKey(assignment.assignmentUuid, norm(r.chapterName)), assignmentUuid: assignment.assignmentUuid, chapterName: clean(r.chapterName), subjectName: clean(a?.subjectName) || MISSING_SUBJECT_LABEL, subjectKey: insightSubjectKey(a?.subjectName), subjectMissing, className: a?.className ?? "", sectionName: a?.sectionName ?? "", displayLabel: `${a ? `Class ${a.className} · ${a.sectionName} · ${clean(a.subjectName) || MISSING_SUBJECT_LABEL} · ` : ""}${clean(r.chapterName)}`, understandingRate: safeInsightPercent(r.understandingRate), doubtsRaised: safeInsightCount(r.doubtsRaised), doubtsResolved: safeInsightCount(r.doubtsResolved), activeDoubts: safeInsightCount(r.activeDoubts), doubtClosureRate: safeInsightPercent(r.doubtClosureRate) }; })).sort((a, b) => compareText(a.displayLabel, b.displayLabel) || compareText(a.key, b.key)));
  return { mode: "teacher", asOfDate: input.asOfDate, academicYearLabel: input.academicYearLabel, periodLabel: "Last 90 days", feedbackAvailable: input.feedback.length > 0,
    doubtsAvailable: true, warnings: [], subjects: disambiguatedClassrooms, topics, subtopics: buildSubtopics(input.feedback, aging.allRecords, "teacher"), chapters: chapters.sort((a, b) => compareText(a.displayLabel, b.displayLabel) || compareText(a.key, b.key)), classrooms: [], trends: buildTrend(input.feedback),
    doubtBuckets: aging.buckets, allDoubts: aging.allRecords, totalUnresolvedDoubts: aging.allRecords.length, unagedDoubts: aging.unaged, studentAttention: [] };
}

export function buildSchoolInsightsModel(input: {
  asOfDate: string; academicYearLabel: string; feedback: InsightFeedbackRecord[]; doubts: CanonicalExamPreparationRow[];
  classrooms: InsightClassroomRecord[]; trends: InsightTrendPoint[]; students: Array<{ studentUuid: string; studentName: string; className: string; sectionName: string; subjectName: string; unresolvedDoubts: number; topics: string[] }>;
}): PortalInsightsModel {
  const aging = buildDoubtAging(input.doubts, input.asOfDate);
  const topics = disambiguateMissingSubjectLabels(groupFeedback(input.feedback.filter((r) => Boolean(clean(r.topicName))), (r) => insightTupleKey([subjectIdentityKey(r), norm(r.chapterName), norm(r.topicName)]), (r) => `${r.topicName || "Topic not recorded"} · ${subjectDisplayName(r)}`)).map((g) => withTopicAttention(g, "school")).sort((a,b) =>
    (b.distribution.notUnderstood + b.distribution.partial) - (a.distribution.notUnderstood + a.distribution.partial) || compareText(a.label, b.label) || compareText(a.key, b.key)
  );
  const groups: InsightStudentAttentionGroup[] = [
    { key: "1-2", label: "1–2 unresolved doubts", count: 0, students: [] },
    { key: "3-5", label: "3–5 unresolved doubts", count: 0, students: [] },
    { key: "6+", label: "6+ unresolved doubts", count: 0, students: [] },
  ];
  for (const student of input.students.slice().sort((a, b) => compareText(a.studentName, b.studentName) || compareText(a.studentUuid, b.studentUuid))) {
    const target = student.unresolvedDoubts <= 2 ? groups[0] : student.unresolvedDoubts <= 5 ? groups[1] : groups[2];
    target.students.push(student);
  }
  groups.forEach((g) => { g.count = g.students.length; });
  const subjects = disambiguateMissingSubjectLabels(groupFeedback(input.feedback, (r) => subjectIdentityKey(r), (r) => subjectDisplayName(r))).sort((a,b)=>compareText(a.label, b.label) || compareText(a.key, b.key));
  const classrooms = input.classrooms.slice().sort((a, b) => compareText(a.className, b.className) || compareText(a.sectionName, b.sectionName) || compareText(a.subjectName, b.subjectName) || compareText(a.assignmentUuid, b.assignmentUuid));
  return { mode: "school", asOfDate: input.asOfDate, academicYearLabel: input.academicYearLabel, periodLabel: "Last 30 days", feedbackAvailable: input.feedback.length > 0,
    doubtsAvailable: true, warnings: [], subjects, topics, subtopics: buildSubtopics(input.feedback, aging.allRecords, "school"), chapters: [], classrooms,
    trends: input.trends.slice().sort((a, b) => compareText(a.date, b.date)), doubtBuckets: aging.buckets, allDoubts: aging.allRecords, totalUnresolvedDoubts: aging.allRecords.length, unagedDoubts: aging.unaged, studentAttention: groups };
}

export function classifyUnderstanding(value: unknown): UnderstandingBand { return bandOf(value); }
