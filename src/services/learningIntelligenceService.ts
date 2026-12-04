import {
    getStudentFeedbackHistory,
} from "../data/studentDailyFeedbackRepository";
import { requireIdentity } from "./identityService";
import {
    getCanonicalExamPreparationRows,
} from "../domains/examPreparationIntelligence/canonical/ExamPreparationCanonicalService";
import {
    isExamPreparationDateInRange,
    shiftExamPreparationDate,
    todayExamPreparationDate,
} from "../domains/examPreparationIntelligence/canonical/ExamPreparationDate";

import {
    buildLearningIntelligence,
    type LearningFeedbackRecord,
    type LearningIntelligenceProfile,
    type SubjectLearningChallenge,
} from "../engines/learningIntelligenceEngine";

import {
    getStudentLiveDoubtRows,
    mergeFeedbackUnderstandingLevels,
    syncStudentLiveDoubtLedger,
    type LiveDoubtRow,
} from "../domains/liveDoubtIntelligence/repository/LiveDoubtReconciliationRepository";

/*
 * Base learning intelligence remains unchanged.
 * The live function below is an additive outer overlay used only by the
 * Student Talent Passport Classroom Understanding section.
 *
 * It does NOT write to student_daily_feedback and does NOT alter the
 * existing learning-intelligence calculation contract.
 */

function buildLearningReportingRange(periodDays: number) {
    const today = todayExamPreparationDate();
    const days = Number.isFinite(periodDays)
        ? Math.max(1, Math.floor(periodDays))
        : 30;

    return {
        startDate: shiftExamPreparationDate(today, -(days - 1)),
        endDateExclusive: shiftExamPreparationDate(today, 1),
    };
}

function filterLearningFeedbackForPeriod(
    rows: LearningFeedbackRecord[],
    range: { startDate: string; endDateExclusive: string }
): LearningFeedbackRecord[] {
    return rows.filter(row =>
        isExamPreparationDateInRange(
            row.submitted_at,
            range.startDate,
            range.endDateExclusive
        )
    );
}

export async function getStudentLearningIntelligence(
    periodDays = 30
): Promise<LearningIntelligenceProfile> {
    const rows =
        await getStudentFeedbackHistory() as LearningFeedbackRecord[];

    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - periodDays);
    cutoff.setHours(0, 0, 0, 0);

    const recentRows = rows.filter(row => {
        if (!row.submitted_at) return false;

        const submittedAt = new Date(row.submitted_at);

        return (
            !Number.isNaN(submittedAt.getTime()) &&
            submittedAt >= cutoff
        );
    });

    return buildLearningIntelligence(
        recentRows,
        periodDays
    );
}

function normalize(value: unknown): string {
    return String(value ?? "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
}

function canonicalChallengeMap(
    rows: Awaited<ReturnType<typeof getCanonicalExamPreparationRows>>
): Map<string, SubjectLearningChallenge[]> {
    const bySubject = new Map<
        string,
        Map<string, { label: string; signals: number }>
    >();

    for (const row of rows) {
        const subjectLabel = String(row.subjectName ?? "").trim() || "Other";
        const conceptLabel = String(row.conceptName ?? "").trim();
        if (!conceptLabel) continue;

        const subjectKey = normalize(subjectLabel);
        const conceptKey = normalize(conceptLabel);
        if (!conceptKey) continue;

        const subjectMap = bySubject.get(subjectKey) ?? new Map<
            string,
            { label: string; signals: number }
        >();
        const existing = subjectMap.get(conceptKey);
        subjectMap.set(conceptKey, {
            label: existing?.label ?? conceptLabel,
            signals: (existing?.signals ?? 0) + 1,
        });
        bySubject.set(subjectKey, subjectMap);
    }

    const result = new Map<string, SubjectLearningChallenge[]>();
    for (const [subjectKey, conceptMap] of bySubject.entries()) {
        result.set(
            subjectKey,
            Array.from(conceptMap.values())
                .map(item => ({ concept: item.label, signals: item.signals }))
                .sort((a, b) =>
                    b.signals - a.signals || a.concept.localeCompare(b.concept)
                )
        );
    }
    return result;
}

/**
 * Live outer overlay:
 *
 * 1. Keeps the existing first-loop feedback records as the base.
 * 2. Uses the live ledger only to reinterpret feedback whose doubt state has
 *    subsequently been reconciled.
 * 3. A feedback row becomes "completely understood" only when the live
 *    reconciliation layer confirms all of its doubt concepts are resolved.
 * 4. "Concepts Needing Attention" comes from the same Exam Preparation
 *    canonical Loop-2 + Live result used by Student Exam Preparation. The
 *    canonical service reconciles complete source populations before applying
 *    the shared reporting-period boundary and returns only current unresolved
 *    canonical rows.
 *
 * If Live feedback reinterpretation is unavailable, base Learning Canonical
 * metrics are preserved. If the Exam Preparation canonical doubt read is
 * unavailable, the doubt projection is explicitly marked unavailable and no
 * feedback-derived challenges are presented as canonical unresolved doubts.
 */
// The Passport page requests this profile directly while its ViewModel also
// requests it for the Personal Growth Action Plan. Share an in-flight request
// for the same reporting period so one page load does not execute duplicate
// Live ledger synchronization RPCs concurrently.
const inFlightLiveLearningProfiles = new Map<
    string,
    Promise<LearningIntelligenceProfile>
>();

export async function getStudentLearningIntelligenceWithLiveLayer(
    periodDays = 30,
    options: { forceRefresh?: boolean } = {}
): Promise<LearningIntelligenceProfile> {
    const identity = requireIdentity();
    const requestKey = `${identity.studentUuid}:${periodDays}`;
    const existing = inFlightLiveLearningProfiles.get(requestKey);

    // Initial page and ViewModel consumers may share the same in-flight read.
    // An explicit post-reconciliation refresh is different: it must not reuse
    // a request that may have read Live state before the submitted change.
    // Wait for that request to settle, then perform a fresh sync and Live read.
    const request = existing
        ? options.forceRefresh
            ? existing.catch(() => undefined).then(() =>
                loadStudentLearningIntelligenceWithLiveLayer(periodDays)
            )
            : existing
        : loadStudentLearningIntelligenceWithLiveLayer(periodDays);

    if (existing && !options.forceRefresh) return existing;

    inFlightLiveLearningProfiles.set(requestKey, request);

    void request.finally(() => {
        if (inFlightLiveLearningProfiles.get(requestKey) === request) {
            inFlightLiveLearningProfiles.delete(requestKey);
        }
    }).catch(() => {
        // The original request remains responsible for propagating failures.
    });

    return request;
}

async function loadStudentLearningIntelligenceWithLiveLayer(
    periodDays: number
): Promise<LearningIntelligenceProfile> {
    /*
     * Refresh the current Live ledger before taking the single Loop 1 read.
     * This ordering prevents a feedback submission that lands while Live
     * synchronization is running from being omitted from the profile built
     * immediately afterward. Reconcile against the complete current Live
     * state before applying the reporting-period boundary so a current
     * resolution can correctly update its original feedback occurrence.
     */
    let syncAvailable = false;
    let liveRows: LiveDoubtRow[] = [];

    try {
        syncAvailable = await syncStudentLiveDoubtLedger();
        if (syncAvailable) {
            liveRows = await getStudentLiveDoubtRows();
        }
    } catch (error) {
        console.error(
            "LIVE LEARNING INTELLIGENCE OVERLAY FAILED — ORIGINAL LEARNING INTELLIGENCE PRESERVED",
            error
        );
    }

    // Read Loop 1 after the Live synchronization/read completes. This is one
    // read for both the base and reconciled profile, not a pre-sync stale copy.
    const rawRows =
        await getStudentFeedbackHistory() as LearningFeedbackRecord[];
    const reportingRange = buildLearningReportingRange(periodDays);
    const recentRows =
        filterLearningFeedbackForPeriod(rawRows, reportingRange);
    const base = buildLearningIntelligence(recentRows, periodDays);

    let effectiveProfile = base;

    // Feedback reinterpretation is optional. If the Live feedback merge fails,
    // retain the valid base Learning Canonical metrics and still attempt the
    // independent Exam Preparation canonical doubt read.
    if (syncAvailable && liveRows.length > 0) {
        try {
            const reconciledFeedbackRows =
                mergeFeedbackUnderstandingLevels(
                    rawRows as any[],
                    liveRows
                ) as LearningFeedbackRecord[];
            const effectiveRows = filterLearningFeedbackForPeriod(
                reconciledFeedbackRows,
                reportingRange
            );
            effectiveProfile = buildLearningIntelligence(effectiveRows, periodDays);
        } catch (feedbackReconciliationError) {
            console.error(
                "LIVE FEEDBACK RECONCILIATION FAILED — BASE LEARNING METRICS PRESERVED",
                feedbackReconciliationError
            );
        }
    }

    let canonicalExamRows: Awaited<ReturnType<typeof getCanonicalExamPreparationRows>>;
    try {
        // Use the exact same Exam Preparation canonical row source and
        // India-calendar reporting range as Student Exam Preparation.
        canonicalExamRows = await getCanonicalExamPreparationRows({
            scope: "student",
            startDate: reportingRange.startDate,
            endDateExclusive: reportingRange.endDateExclusive,
        });
    } catch (canonicalError) {
        // A failed canonical read is not an empty result. Keep valid Learning
        // Intelligence metrics, but never present feedback-derived challenges
        // as if they were Exam Canonical unresolved doubts.
        console.error(
            "EXAM PREPARATION CANONICAL DOUBT READ FAILED — ATTENTION DATA UNAVAILABLE",
            canonicalError
        );
        return {
            ...effectiveProfile,
            subjectUnderstanding: effectiveProfile.subjectUnderstanding.map(subject => ({
                ...subject,
                challenges: [],
            })),
            persistentChallenges: [],
            canonicalAttentionStatus: "unavailable" as const,
        };
    }

    try {
        const canonicalChallenges = canonicalChallengeMap(canonicalExamRows);

        const subjectUnderstanding =
            effectiveProfile.subjectUnderstanding.map(subject => ({
                ...subject,
                challenges: canonicalChallenges.get(normalize(subject.subject)) ?? [],
            }));

        const knownSubjects = new Set(
            subjectUnderstanding.map(subject => normalize(subject.subject))
        );

        for (const [subjectKey, challenges] of canonicalChallenges.entries()) {
            if (challenges.length === 0 || knownSubjects.has(subjectKey)) {
                continue;
            }

            const subjectLabel = String(
                canonicalExamRows.find(row => normalize(row.subjectName) === subjectKey)?.subjectName ?? "Other"
            ).trim() || "Other";
            subjectUnderstanding.push({
                subject: subjectLabel,
                feedbackCount: 0,
                fullyUnderstood: 0,
                partiallyUnderstood: 0,
                didntUnderstand: 0,
                fullyUnderstoodPercent: 0,
                partiallyUnderstoodPercent: 0,
                didntUnderstandPercent: 0,
                understandingScore: 0,
                challenges,
            });
        }

        subjectUnderstanding.sort(
            (a, b) =>
                a.understandingScore - b.understandingScore ||
                b.feedbackCount - a.feedbackCount ||
                a.subject.localeCompare(b.subject)
        );

        const persistentChallenges =
            Array.from(canonicalChallenges.entries())
                .flatMap(([subjectKey, challenges]) => {
                    const subject = String(
                        canonicalExamRows.find(row => normalize(row.subjectName) === subjectKey)?.subjectName ?? "Other"
                    ).trim() || "Other";
                    return challenges.map(challenge => ({
                        concept: challenge.concept,
                        signals: challenge.signals,
                        subjects: [subject],
                    }));
                })
                .sort(
                    (a, b) =>
                        b.signals - a.signals ||
                        a.concept.localeCompare(b.concept) ||
                        a.subjects[0].localeCompare(b.subjects[0])
                );

        return {
            ...effectiveProfile,
            subjectUnderstanding,
            persistentChallenges,
            canonicalAttentionStatus: "available" as const,
        };
    } catch (projectionError) {
        console.error(
            "CANONICAL ATTENTION PROJECTION FAILED — ATTENTION DATA UNAVAILABLE",
            projectionError
        );
        return {
            ...effectiveProfile,
            subjectUnderstanding: effectiveProfile.subjectUnderstanding.map(subject => ({
                ...subject,
                challenges: [],
            })),
            persistentChallenges: [],
            canonicalAttentionStatus: "unavailable" as const,
        };
    }
}
