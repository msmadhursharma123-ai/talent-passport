import {
    calculateStudentLearningHealthPercentage,
    calculatePooledPercentage,
    isLearningUnderstandingLevel,
    COMPLETE_FEEDBACK_OPTION,
    PARTIAL_FEEDBACK_OPTION,
    DID_NOT_UNDERSTAND_FEEDBACK_OPTION,
} from "../domains/learningAnalytics/canonical/LearningAnalyticsCanonicalService";

export type LearningUnderstandingLevel =
    | "I completely understood."
    | "I partially understood."
    | "I didn't understand.";

export interface LearningFeedbackRecord {
    understanding_level?: string | null;
    subject_name?: string | null;
    topic_name?: string | null;
    concepts_not_understood?: string[] | null;
    submitted_at?: string | null;
}

export interface SubjectLearningChallenge {
    concept: string;
    signals: number;
}

export interface SubjectUnderstanding {
    subject: string;
    feedbackCount: number;
    fullyUnderstood: number;
    partiallyUnderstood: number;
    didntUnderstand: number;
    fullyUnderstoodPercent: number;
    partiallyUnderstoodPercent: number;
    didntUnderstandPercent: number;
    understandingScore: number;
    challenges: SubjectLearningChallenge[];
}

export interface PersistentLearningChallenge {
    concept: string;
    signals: number;
    subjects: string[];
}

export interface LearningIntelligenceProfile {
    periodDays: number;
    recordedLectures: number;
    fullyUnderstood: number;
    partiallyUnderstood: number;
    didntUnderstand: number;
    fullyUnderstoodPercent: number;
    partiallyUnderstoodPercent: number;
    didntUnderstandPercent: number;
    understandingScore: number;
    consistencyScore: number;
    subjectUnderstanding: SubjectUnderstanding[];
    persistentChallenges: PersistentLearningChallenge[];
    /** Present only when the Exam Preparation canonical doubt projection was attempted. */
    canonicalAttentionStatus?: "available" | "unavailable";
}

function cleanConcept(value: string): string {
    return value.trim().replace(/\s+/g, " ");
}

function buildSubjectChallenges(
    records: LearningFeedbackRecord[]
): SubjectLearningChallenge[] {
    const map = new Map<string, { label: string; signals: number }>();

    for (const record of records) {
        for (const rawConcept of record.concepts_not_understood ?? []) {
            const concept = cleanConcept(rawConcept);
            if (!concept) continue;

            const key = concept.toLowerCase();
            const existing = map.get(key);

            map.set(key, {
                label: existing?.label ?? concept,
                signals: (existing?.signals ?? 0) + 1,
            });
        }
    }

    return Array.from(map.values())
        .map(item => ({
            concept: item.label,
            signals: item.signals,
        }))
        .sort((a, b) => b.signals - a.signals || a.concept.localeCompare(b.concept));
}

export function buildLearningIntelligence(
    records: LearningFeedbackRecord[],
    periodDays = 30
): LearningIntelligenceProfile {
    // Normalize once before classification and counting. The canonical
    // classifier intentionally trims values; using the untrimmed original
    // string for category counts would otherwise admit a response into the
    // denominator while omitting it from every numerator.
    const normalizedRecords = (records ?? []).map(record => ({
        ...record,
        understanding_level: String(record.understanding_level ?? "").trim(),
    }));

    const valid = normalizedRecords.filter(record =>
        isLearningUnderstandingLevel(record.understanding_level)
    );

    const fullyUnderstood = valid.filter(
        record => record.understanding_level === COMPLETE_FEEDBACK_OPTION
    ).length;

    const partiallyUnderstood = valid.filter(
        record => record.understanding_level === PARTIAL_FEEDBACK_OPTION
    ).length;

    const didntUnderstand = valid.filter(
        record => record.understanding_level === DID_NOT_UNDERSTAND_FEEDBACK_OPTION
    ).length;

    const subjectMap = new Map<string, LearningFeedbackRecord[]>();

    for (const record of valid) {
        const subject = record.subject_name?.trim() || "Other";
        const current = subjectMap.get(subject) ?? [];
        current.push(record);
        subjectMap.set(subject, current);
    }

    const subjectUnderstanding: SubjectUnderstanding[] =
        Array.from(subjectMap.entries())
            .map(([subject, subjectRecords]) => {
                const subjectFully = subjectRecords.filter(
                    x => x.understanding_level === COMPLETE_FEEDBACK_OPTION
                ).length;

                const subjectPartially = subjectRecords.filter(
                    x => x.understanding_level === PARTIAL_FEEDBACK_OPTION
                ).length;

                const subjectDidnt = subjectRecords.filter(
                    x => x.understanding_level === DID_NOT_UNDERSTAND_FEEDBACK_OPTION
                ).length;

                return {
                    subject,
                    feedbackCount: subjectRecords.length,
                    fullyUnderstood: subjectFully,
                    partiallyUnderstood: subjectPartially,
                    didntUnderstand: subjectDidnt,
                    fullyUnderstoodPercent: calculatePooledPercentage(subjectFully, subjectRecords.length),
                    partiallyUnderstoodPercent: calculatePooledPercentage(subjectPartially, subjectRecords.length),
                    didntUnderstandPercent: calculatePooledPercentage(subjectDidnt, subjectRecords.length),
                    understandingScore: calculateStudentLearningHealthPercentage(
                        subjectRecords.map(record => record.understanding_level)
                    ),
                    challenges: buildSubjectChallenges(subjectRecords),
                };
            })
            .sort(
                (a, b) =>
                    a.understandingScore - b.understandingScore ||
                    b.feedbackCount - a.feedbackCount
            );

    const globalChallengeMap = new Map<
        string,
        { label: string; signals: number; subjects: Set<string> }
    >();

    for (const [subject, subjectRecords] of subjectMap.entries()) {
        for (const challenge of buildSubjectChallenges(subjectRecords)) {
            const key = challenge.concept.toLowerCase();
            const existing = globalChallengeMap.get(key);

            if (existing) {
                existing.signals += challenge.signals;
                existing.subjects.add(subject);
            } else {
                globalChallengeMap.set(key, {
                    label: challenge.concept,
                    signals: challenge.signals,
                    subjects: new Set([subject]),
                });
            }
        }
    }

    const persistentChallenges: PersistentLearningChallenge[] =
        Array.from(globalChallengeMap.values())
            .map(item => ({
                concept: item.label,
                signals: item.signals,
                subjects: Array.from(item.subjects).sort(),
            }))
            .sort((a, b) => b.signals - a.signals || a.concept.localeCompare(b.concept));

    const validLevels = valid.map(record => record.understanding_level);
    const understandingScore =
        calculateStudentLearningHealthPercentage(validLevels);

    const consistencyScore =
        calculatePooledPercentage(
            fullyUnderstood + partiallyUnderstood,
            valid.length
        );

    return {
        periodDays,
        recordedLectures: valid.length,
        fullyUnderstood,
        partiallyUnderstood,
        didntUnderstand,
        fullyUnderstoodPercent: calculatePooledPercentage(fullyUnderstood, valid.length),
        partiallyUnderstoodPercent: calculatePooledPercentage(partiallyUnderstood, valid.length),
        didntUnderstandPercent: calculatePooledPercentage(didntUnderstand, valid.length),
        understandingScore,
        consistencyScore,
        subjectUnderstanding,
        persistentChallenges,
    };
}
