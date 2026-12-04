import React, {
    useEffect,
    useRef,
    useState
} from "react";

import LiveDoubtReconciliationGate from "../domains/liveDoubtIntelligence/components/LiveDoubtReconciliationGate";

import {
    requireIdentity,
    clearStudentIdentity
} from "../services/identityService";

import {
    getPassportViewModel,
    PassportViewModel,
    PassportDimension,
    PassportProjection,
    PercentileRow,
    RarityRow
} from "../viewmodels/passportViewModel";

import {
    getStudentLearningIntelligenceWithLiveLayer
} from "../services/learningIntelligenceService";

import type {
    LearningIntelligenceProfile
} from "../engines/learningIntelligenceEngine";

import { useAcademicYearContext } from "../domains/academicYear/context/AcademicYearContext";
import AcademicYearSelector from "../domains/academicYear/components/AcademicYearSelector";
import { getStudentAcademicYearSnapshot, captureStudentAcademicYearSnapshot } from "../domains/academicYear/repositories/AcademicYearRepository";

interface Props {

    onStartDNA?: () => void;
    liveGateManagedByStudentPortal?: boolean;

}

export default function TalentPassport({

    onStartDNA,
    liveGateManagedByStudentPortal = false

}: Props) {

    /* ==========================================
       Identity Kernel
    ========================================== */

    const identity =
        requireIdentity();

    const studentId =
        identity.studentUuid;

    if (!studentId) {

        throw new Error(
            "Student identity missing."
        );

    }

    /* ==========================================
       Passport ViewModel
    ========================================== */

    const [

        loading,

        setLoading

    ] = useState(true);

    const [

        passportModel,

        setPassportModel

    ] = useState<PassportViewModel | null>(null);

    /*
     * The Passport ViewModel remains the authoritative source for the
     * existing page. Classroom Understanding gets a separate additive live
     * overlay so the rest of the Passport does not change.
     */
    const [
        liveLearningIntelligence,
        setLiveLearningIntelligence
    ] = useState<LearningIntelligenceProfile | null>(null);

    const studentName =
        identity.studentName ?? "";

    const { academicYear, isHistorical, loading: academicYearLoading, years, selectAcademicYear } = useAcademicYearContext();
    const academicYearContextRef = useRef({
        id: academicYear?.id ?? null,
        isHistorical,
        isCurrent: academicYear?.isCurrent ?? false,
    });
    academicYearContextRef.current = {
        id: academicYear?.id ?? null,
        isHistorical,
        isCurrent: academicYear?.isCurrent ?? false,
    };
    // One request generation owns both initial page loads and explicit Live
    // refreshes. A result may publish only while its academic-year context
    // and generation are still current.
    const learningLoadGenerationRef = useRef(0);


    /* ==========================================
       Logout
    ========================================== */

    const handleLogout = () => {

        clearStudentIdentity();

        localStorage.removeItem(
            "studentPassport"
        );

        localStorage.removeItem(
            "studentAnswers"
        );

        window.location.reload();

    };

    async function loadLiveLearningIntelligence() {
        const targetAcademicYearId = academicYear?.id ?? null;
        if (isHistorical || !academicYear?.isCurrent || !targetAcademicYearId) return;

        const requestGeneration = ++learningLoadGenerationRef.current;
        const requestIsCurrent = () => {
            const latestContext = academicYearContextRef.current;
            return (
                learningLoadGenerationRef.current === requestGeneration &&
                !latestContext.isHistorical &&
                latestContext.isCurrent &&
                latestContext.id === targetAcademicYearId
            );
        };

        try {
            const live = await getStudentLearningIntelligenceWithLiveLayer(30, { forceRefresh: true });
            if (!requestIsCurrent()) return;

            // Rebuild the ViewModel with this exact refreshed profile. This
            // updates Personal Growth Action Plan without starting a second
            // Live synchronization/read from inside the ViewModel.
            const model = await getPassportViewModel(live);
            if (!requestIsCurrent()) return;

            setLiveLearningIntelligence(live);
            setPassportModel(model);
        } catch (error) {
            if (requestIsCurrent()) {
                console.error(
                    "LIVE CLASSROOM LEARNING INTELLIGENCE LOAD FAILED",
                    error
                );
            }
        }
    }

    useEffect(() => {
        let active = true;
        const requestGeneration = ++learningLoadGenerationRef.current;
        const targetAcademicYearId = academicYear?.id ?? null;
        const requestIsCurrent = () => {
            const latestContext = academicYearContextRef.current;
            return (
                active &&
                learningLoadGenerationRef.current === requestGeneration &&
                latestContext.id === targetAcademicYearId &&
                latestContext.isHistorical === isHistorical &&
                latestContext.isCurrent === (academicYear?.isCurrent ?? false)
            );
        };

        // The provider resolves the selected academic year asynchronously.
        // Do not start a Live synchronization against an unknown year and then
        // start it again when the provider publishes the current-year context.
        if (academicYearLoading) {
            setLoading(true);
            return () => {
                active = false;
                learningLoadGenerationRef.current += 1;
            };
        }

        async function loadPassportModel() {
            try {
                setLoading(true);

                if (isHistorical && academicYear) {
                    const snapshot = await getStudentAcademicYearSnapshot(academicYear.id);
                    if (!requestIsCurrent()) return;
                    const historicalModel = snapshot?.passport_view_model as PassportViewModel | null | undefined;
                    setPassportModel(historicalModel ?? null);
                    setLiveLearningIntelligence(null);
                    return;
                }

                // If the academic-year feature is unavailable or no context
                // could be resolved, preserve the original base-only Passport
                // load. Live reconciliation is reserved for a confirmed
                // current academic year.
                if (!academicYear || !academicYear.isCurrent) {
                    const model = await getPassportViewModel();
                    if (!requestIsCurrent()) return;
                    setPassportModel(model);
                    setLiveLearningIntelligence(null);
                    return;
                }

                // Start one Live learning pipeline and pass the same promise
                // into the ViewModel. The ViewModel may spend time loading the
                // growth foundation before it reaches its learning input; it
                // must still consume this exact result rather than starting a
                // second sync/read after the first request has settled.
                const liveLearningPromise =
                    getStudentLearningIntelligenceWithLiveLayer(30);
                const [modelResult, liveLearningResult] = await Promise.allSettled([
                    getPassportViewModel(liveLearningPromise),
                    liveLearningPromise
                ]);

                if (!requestIsCurrent()) return;

                if (modelResult.status === "fulfilled") {
                    const model = modelResult.value;
                    setPassportModel(model);

                    // Preserve the baseline's existing initial snapshot capture.
                    // Do not add refresh-time snapshot writes: V3's broader
                    // capture behavior was part of its stale-write failure.
                    if (academicYear?.isCurrent && academicYear?.id && model) {
                        void captureStudentAcademicYearSnapshot(studentId, academicYear.id, model).catch((error) => {
                            console.error("CURRENT ACADEMIC YEAR PASSPORT SNAPSHOT CAPTURE FAILED", error);
                        });
                    }
                } else {
                    console.error("Passport ViewModel", modelResult.reason);
                    setPassportModel(null);
                }

                if (liveLearningResult.status === "fulfilled") {
                    setLiveLearningIntelligence(liveLearningResult.value);
                } else {
                    console.error("LIVE CLASSROOM LEARNING INTELLIGENCE", liveLearningResult.reason);
                }
            } catch (error) {
                if (!requestIsCurrent()) return;
                console.error("Passport ViewModel", error);
                setPassportModel(null);
            } finally {
                if (requestIsCurrent()) setLoading(false);
            }
        }

        void loadPassportModel();
        return () => {
            active = false;
            learningLoadGenerationRef.current += 1;
        };
    }, [academicYear?.id, academicYear?.isCurrent, academicYearLoading, isHistorical]);

    useEffect(() => {
        if (!liveGateManagedByStudentPortal) return;

        const handleLiveReconciliationSubmitted = () => {
            void loadLiveLearningIntelligence();
        };

        window.addEventListener(
            "student-live-doubt-reconciliation-submitted",
            handleLiveReconciliationSubmitted
        );

        return () => {
            window.removeEventListener(
                "student-live-doubt-reconciliation-submitted",
                handleLiveReconciliationSubmitted
            );
        };
    }, [liveGateManagedByStudentPortal, academicYear?.id, academicYear?.isCurrent, isHistorical]);

    /* ==========================================
       ViewModel Data
    ========================================== */

    const passport =
        passportModel?.passport;

    const dimensions =
        passportModel?.dimensions ?? [];

    const topStrengths =
        passportModel?.topStrengths ?? [];

    const growthGaps =
        passportModel?.growthGaps ?? [];

    const projections =
        passportModel?.projections ?? [];

    const percentileRows =
        passportModel?.percentileRows ?? [];

    const rarityRows =
        passportModel?.rarityRows ?? [];

    const recommendedCompetitions =
        passportModel?.competitions ?? [];

    const dnaAverage =
        passportModel?.dnaAverage ?? 0;

    const reliability =
        passportModel?.reliability ?? 0;

    const participationReadiness =
        passportModel?.participationReadiness ?? 0;

    const futureReadiness =
        passportModel?.futureReadiness ?? 0;

    const dnaConfidence =
        passportModel?.confidence ?? "Low";

    const strongestSkill =
        passportModel?.strongestSkill ?? "";

    const weakestSkill =
        passportModel?.weakestSkill ?? "";

    const growthIntelligence =
        passportModel?.growthIntelligence ?? null;

    const learningIntelligence =
        liveLearningIntelligence ??
        passportModel?.learningIntelligence ??
        null;

    const canonicalAttentionUnavailable =
        learningIntelligence?.canonicalAttentionStatus === "unavailable";

    // Historical snapshots and base-only profiles intentionally do not run the
    // current Exam Canonical attention query. Undefined is therefore a distinct
    // "not requested" state, not a failed query and not a verified empty result.
    const canonicalAttentionNotRequested =
        Boolean(learningIntelligence) &&
        learningIntelligence?.canonicalAttentionStatus === undefined;

    const hasLiveLearningAttention =
        learningIntelligence?.canonicalAttentionStatus === "available" &&
        Boolean(
            learningIntelligence.subjectUnderstanding?.some(
                subject => subject.challenges.length > 0
            )
        );

    const personalGrowthPlan =
        passportModel?.personalGrowthPlan ?? null;

    const baselineOverall =
        growthIntelligence?.baselineOverall ?? null;

    const currentOverall =
        growthIntelligence?.currentOverall ?? dnaAverage;

    const overallGrowth =
        growthIntelligence?.overallChange ?? null;

    const growthDirection =
        growthIntelligence?.overallDirection ?? "No History";

    const growthProfileConfidence =
        growthIntelligence?.profileConfidence ??
        passportModel?.evidenceCoverage ??
        0;

    const growthProfileConfidenceLabel =
        growthIntelligence?.profileConfidenceLabel ??
        "Early Profile";

    const formatSigned = (value: number | null) => {
        if (value === null) return "—";
        const rounded = Math.round(value * 100) / 100;
        return rounded > 0 ? `+${rounded}` : `${rounded}`;
    };

    const growthDimensionRows =
        dimensions.map((dimension: PassportDimension) => {
            const dimensionName =
                dimension.label === "Critical Thinking"
                    ? "CriticalThinking"
                    : dimension.label;

            const growthDimension =
                growthIntelligence?.dimensions?.[
                    dimensionName as keyof NonNullable<
                        PassportViewModel["growthIntelligence"]
                    >["dimensions"]
                ];

            return {
                ...dimension,
                baseline: growthDimension?.baseline ?? null,
                current: growthDimension?.current ?? dimension.value,
                change: growthDimension?.change ?? null,
                direction: growthDimension?.direction ?? "No History"
            };
        });

    const dimensionColors: Record<string, string> = {
        creativity: "#F97316",
        communication: "#2563EB",
        leadership: "#7C3AED",
        confidence: "#E11D48",
        collaboration: "#16A34A",
        criticalThinking: "#A855F7"
    };

    const dimensionIcons: Record<string, string> = {
        creativity: "🎨",
        communication: "📢",
        leadership: "👑",
        confidence: "🎯",
        collaboration: "🤝",
        criticalThinking: "🧠"
    };

    /* ==========================================
       LIVE ATTENTION TABLE — SUBJECT GROUPING ONLY

       Presentation-only projection. The live learning intelligence source,
       reconciliation gate, popup, and all Passport calculations remain
       untouched. One subject is rendered as exactly one table row.
    ========================================== */
    const groupedAttentionRows = (() => {
        const bySubject = new Map<
            string,
            { subject: string; challenges: Array<{ concept: string; signals: number }> }
        >();

        for (const subject of (
            learningIntelligence?.canonicalAttentionStatus === "available"
                ? learningIntelligence.subjectUnderstanding
                : []
        )) {
            const displaySubject = String(subject.subject ?? "Other").trim() || "Other";
            const normalizedSubject = displaySubject.toLowerCase().replace(/\s+/g, " " );

            const existing = bySubject.get(normalizedSubject) ?? {
                subject: displaySubject,
                challenges: [],
            };

            for (const challenge of subject.challenges ?? []) {
                const concept = String(challenge.concept ?? "").trim();
                if (!concept) continue;

                const normalizedConcept = concept.toLowerCase().replace(/\s+/g, " " );
                const existingConcept = existing.challenges.find(
                    item => item.concept.toLowerCase().replace(/\s+/g, " " ) === normalizedConcept
                );

                if (existingConcept) {
                    existingConcept.signals += Number(challenge.signals ?? 0);
                } else {
                    existing.challenges.push({
                        concept,
                        signals: Number(challenge.signals ?? 0),
                    });
                }
            }

            bySubject.set(normalizedSubject, existing);
        }

        return Array.from(bySubject.values())
            .filter(row => row.challenges.length > 0)
            .sort((a, b) => a.subject.localeCompare(b.subject))
            .map(row => ({
                ...row,
                challenges: [...row.challenges].sort(
                    (a, b) =>
                        b.signals - a.signals ||
                        a.concept.localeCompare(b.concept)
                ),
                totalSignals: row.challenges.reduce(
                    (sum, item) => sum + item.signals,
                    0
                ),
            }));
    })();

    /* ==========================================
       Loading
    ========================================== */

    if (loading) {

        return (

            <div className="min-h-[70vh] bg-[#F7F9FC] px-4 py-6 sm:px-6 lg:px-8">

                <div className="mx-auto flex min-h-[60vh] max-w-[1600px] items-center justify-center">

                    <div className="rounded-[24px] border border-slate-200 bg-white px-8 py-7 text-center shadow-sm">

                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50 text-xl">
                            ◈
                        </div>

                        <p className="mt-4 text-sm font-black text-[#07142D]">
                            Loading Talent Passport...
                        </p>

                        <p className="mt-1 text-xs font-semibold text-slate-400">
                            Preparing your talent intelligence.
                        </p>

                    </div>

                </div>

            </div>

        );

    }

    /* ==========================================
       Empty Passport
    ========================================== */

    if (!passportModel || !passport) {

        return (

            <div className="min-h-[70vh] bg-[#F7F9FC] px-4 py-6 sm:px-6 lg:px-8">

                <div className="mx-auto flex min-h-[60vh] max-w-[1600px] items-center justify-center">

                    <div className="w-full max-w-[520px] rounded-[28px] border border-slate-200 bg-white p-7 text-center shadow-sm sm:p-9">

                        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-orange-100 bg-orange-50 text-2xl">
                            ◈
                        </div>

                        <p className="mt-5 text-[10px] font-black uppercase tracking-[0.2em] text-orange-500">
                            Talent Passport
                        </p>

                        <h2 className="mt-2 text-2xl font-black tracking-tight text-[#07142D]">
                            Talent Passport Not Found
                        </h2>

                        <p className="mx-auto mt-3 max-w-md text-sm font-medium leading-6 text-slate-500">
                            This student has not completed the DNA Assessment yet.
                        </p>

                        <button

                            type="button"

                            onClick={() => {

                                if (isHistorical) return;

                                localStorage.removeItem(
                                    "studentPassport"
                                );

                                localStorage.removeItem(
                                    "talentScores"
                                );

                                localStorage.removeItem(
                                    "studentCalibration"
                                );

                                localStorage.removeItem(
                                    "studentAnswers"
                                );

                                onStartDNA?.();

                            }}

                            disabled={isHistorical}
                            className="mt-6 rounded-xl bg-orange-500 px-5 py-3 text-sm font-black text-white shadow-sm transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50"
                        >

                            Complete DNA Assessment

                        </button>

                    </div>

                </div>

            </div>

        );

    }

    /* ==========================================
       PAGE
    ========================================== */

    return (

        <div className="min-h-screen bg-[#F7F9FC] px-2.5 py-3 sm:px-4 sm:py-4 lg:px-6 lg:py-5">

            {!liveGateManagedByStudentPortal ? (
                <LiveDoubtReconciliationGate
                    onSubmitted={() => {
                        void loadLiveLearningIntelligence();
                    }}
                />
            ) : null}

            <div className="mx-auto max-w-[1600px] space-y-2.5 sm:space-y-3 lg:space-y-3">
                {years.length > 1 && academicYear ? <div className="tp-academic-year-control" style={{display:"flex",alignItems:"center",justifyContent:"flex-end",minHeight:30,minWidth:0}}>
                    <AcademicYearSelector years={years} value={academicYear.id} onChange={(id)=>void selectAcademicYear(id)} />
                </div> : null}
            <style>{`
                .tp-academic-year-control { min-height: 30px; }
                @media (max-width: 600px) {
                    .tp-academic-year-control { justify-content: flex-start; }
                    .tp-academic-year-control select { max-width: 58vw !important; min-width: 100px !important; }
                }

                /*
                 * Responsive learning-intelligence containment:
                 * the two learning cards must always shrink to the available
                 * viewport width. Only the Concepts table is allowed to
                 * become horizontally scrollable.
                 */
                .tp-learning-section {
                    width: 100%;
                    min-width: 0;
                    max-width: 100%;
                    box-sizing: border-box;
                    overflow-x: clip;
                }

                .tp-learning-intelligence-grid {
                    width: 100%;
                    min-width: 0;
                    max-width: 100%;
                }

                .tp-learning-subject-card,
                .tp-learning-consistency-card {
                    width: 100%;
                    min-width: 0;
                    max-width: 100%;
                }

                .tp-learning-subject-list {
                    width: 100%;
                    min-width: 0;
                    max-width: 100%;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                }

                .tp-learning-subject-item {
                    min-width: 0;
                    max-width: 100%;
                }

                .tp-learning-attention-scroll {
                    display: block;
                    width: 100%;
                    max-width: 100%;
                    min-width: 0;
                    overflow-x: auto !important;
                    overflow-y: hidden;
                    -webkit-overflow-scrolling: touch;
                    overscroll-behavior-x: contain;
                    touch-action: pan-x;
                    scrollbar-width: thin;
                }

                .tp-learning-attention-table {
                    width: max-content;
                    min-width: 560px;
                    border-spacing: 0;
                }

                .tp-learning-attention-table th:first-child,
                .tp-learning-attention-table td:first-child {
                    width: 104px;
                    min-width: 104px;
                    max-width: 104px;
                }

                .tp-learning-attention-table th:nth-child(2),
                .tp-learning-attention-table td:nth-child(2) {
                    width: 360px;
                    min-width: 360px;
                }

                .tp-learning-attention-table th:nth-child(3),
                .tp-learning-attention-table td:nth-child(3) {
                    width: 82px;
                    min-width: 82px;
                }

                @media (max-width: 1024px) {
                    /* Tablet: stack the two learning cards and let each one
                       fully occupy the available width. */
                    .tp-learning-intelligence-grid {
                        grid-template-columns: minmax(0, 1fr) !important;
                    }

                    .tp-learning-subject-list {
                        grid-template-columns: minmax(0, 1fr) !important;
                    }

                    .tp-learning-attention-table { min-width: 560px; }
                    .tp-learning-attention-table th:first-child,
                    .tp-learning-attention-table td:first-child {
                        width: 104px; min-width: 104px; max-width: 104px;
                    }
                    .tp-learning-attention-table th:nth-child(2),
                    .tp-learning-attention-table td:nth-child(2) {
                        width: 360px; min-width: 360px;
                    }
                    .tp-learning-attention-table th:nth-child(3),
                    .tp-learning-attention-table td:nth-child(3) {
                        width: 82px; min-width: 82px;
                    }
                }

                @media (max-width: 600px) {
                    /* Mobile: Subject Understanding is intentionally NOT a
                       scroll region. Every subject row fits the card. */
                    .tp-learning-subject-card > div:first-child,
                    .tp-learning-consistency-card > div:first-child {
                        flex-wrap: wrap;
                    }

                    .tp-learning-subject-card > div:first-child > div,
                    .tp-learning-consistency-card > div:first-child > div {
                        min-width: 0;
                        flex: 1 1 180px;
                    }

                    .tp-learning-subject-list {
                        grid-template-columns: minmax(0, 1fr) !important;
                    }

                    .tp-learning-attention-scroll {
                        border-radius: 10px;
                    }
                    .tp-learning-attention-table { min-width: 540px; }
                    .tp-learning-attention-table th:first-child,
                    .tp-learning-attention-table td:first-child {
                        width: 92px; min-width: 92px; max-width: 92px;
                    }
                    .tp-learning-attention-table th:nth-child(2),
                    .tp-learning-attention-table td:nth-child(2) {
                        width: 350px; min-width: 350px;
                    }
                    .tp-learning-attention-table th:nth-child(3),
                    .tp-learning-attention-table td:nth-child(3) {
                        width: 78px; min-width: 78px;
                    }
                }
            `}</style>



                {/* =========================================================
                    HERO / TALENT PASSPORT OVERVIEW
                ========================================================= */}

                <section className="relative overflow-hidden rounded-[18px] border border-slate-200 bg-gradient-to-br from-white via-white to-[#F7F9FF] shadow-sm sm:rounded-[20px] lg:rounded-[22px]">

                    <div className="pointer-events-none absolute -right-20 -top-28 h-[300px] w-[300px] rounded-full bg-orange-50/80" />

                    <div className="pointer-events-none absolute right-[17%] -top-24 hidden h-[170px] w-[170px] rounded-full bg-orange-50/40 sm:block" />

                    <div className="pointer-events-none absolute -bottom-36 right-[13%] h-[250px] w-[250px] rounded-full bg-indigo-50/70" />

                    <div className="relative z-10 px-3.5 py-3.5 sm:px-5 sm:py-4 lg:px-6 lg:py-5">

                        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">

                            <div className="min-w-0 max-w-3xl">

                                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-orange-500 sm:text-xs sm:tracking-[0.24em]">
                                    Live Talent Passport
                                </p>

                                <h1 className="mt-3 text-[24px] font-black leading-[1.08] tracking-tight text-[#07142D] sm:text-[28px] lg:text-[34px]">
                                    Talent Growth Intelligence
                                </h1>

                                <p className="mt-3 text-sm font-bold text-slate-500">
                                    {studentName}
                                </p>

                                <p className="mt-2 max-w-2xl text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs sm:leading-5">
                                    This is your child's live growth record. The questionnaire shows where they started on Day 0; new meaningful evidence shows where they are today, how they are growing, and how they compare with similar students.
                                </p>



                            </div>

                            <div className="w-full rounded-2xl bg-orange-500 p-4 text-white shadow-sm sm:w-auto sm:min-w-[220px] lg:min-w-[235px]">

                                <div className="flex items-center justify-between gap-5 sm:block sm:text-center">

                                    <div>

                                        <p className="text-[10px] font-black uppercase tracking-[0.16em] text-orange-100">
                                            Current Talent DNA
                                        </p>

                                        <div className="mt-2 flex items-end gap-1 sm:justify-center">

                                            <span className="text-3xl font-black leading-none sm:text-4xl">
                                                {currentOverall}
                                            </span>

                                            <span className="pb-1 text-xs font-bold text-orange-100">
                                                /100
                                            </span>

                                        </div>

                                    </div>

                                    <div className="rounded-xl bg-white/15 px-3 py-2 text-right sm:mt-3 sm:text-center">

                                        <p className="text-[9px] font-black uppercase tracking-wider text-orange-100">
                                            Day 0 Baseline
                                        </p>

                                        <p className="mt-1 text-lg font-black">
                                            {baselineOverall !== null
                                                ? `${baselineOverall}/100`
                                                : "Recorded"}
                                        </p>

                                    </div>

                                </div>

                            </div>

                        </div>

                        {/* SUMMARY METRICS */}

                        <div className="mt-3.5 grid grid-cols-2 gap-3 lg:grid-cols-4">

                            <div className="rounded-2xl border border-blue-100 bg-blue-50/70 p-3.5 sm:p-4">

                                <p className="text-[9px] font-black uppercase tracking-wider text-blue-700 sm:text-[10px]">
                                    Profile Confidence
                                </p>

                                <p className="mt-2 text-2xl font-black text-[#07142D] sm:text-3xl">
                                    {growthProfileConfidence}%
                                </p>

                                <p className="mt-1 text-[10px] font-semibold text-blue-600">
                                    {growthProfileConfidenceLabel}
                                </p>

                            </div>

                            <div className="rounded-2xl border border-purple-100 bg-purple-50/70 p-3.5 sm:p-4">

                                <p className="text-[9px] font-black uppercase tracking-wider text-purple-700 sm:text-[10px]">
                                    Growth Momentum
                                </p>

                                <p className="mt-2 text-2xl font-black text-[#07142D] sm:text-3xl">
                                    {formatSigned(overallGrowth)}
                                </p>

                                <p className="mt-1 text-[10px] font-semibold text-purple-600">
                                    {growthDirection}
                                </p>

                            </div>

                            <div className="rounded-2xl border border-green-100 bg-green-50/70 p-3.5 sm:p-4">

                                <p className="text-[9px] font-black uppercase tracking-wider text-green-700 sm:text-[10px]">
                                    Strongest Skill
                                </p>

                                <p className="mt-2 break-words text-base font-black leading-5 text-[#07142D] sm:text-lg">
                                    {strongestSkill || "—"}
                                </p>

                                <p className="mt-1 text-[10px] font-semibold text-green-600">
                                    The capability currently supported by your child's strongest score and evidence.
                                </p>

                            </div>

                            <div className="rounded-2xl border border-orange-100 bg-orange-50/70 p-3.5 sm:p-4">

                                <p className="text-[9px] font-black uppercase tracking-wider text-orange-700 sm:text-[10px]">
                                    DNA Confidence
                                </p>

                                <p className="mt-2 text-base font-black text-[#07142D] sm:text-lg">
                                    {dnaConfidence}
                                </p>

                                <p className="mt-1 text-[10px] font-semibold text-orange-600">
                                    How reliable the live profile is based on the evidence available so far.
                                </p>

                            </div>

                        </div>

                    </div>

                </section>

                {/* =========================================================
                    DNA PROFILE
                ========================================================= */}

                <section className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4 sm:rounded-[20px] sm:p-5 lg:rounded-[22px] lg:p-6">

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">

                        <div>

                            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-orange-500 sm:text-xs">
                                Talent DNA Intelligence
                            </p>

                            <h2 className="mt-2 text-lg font-black text-[#07142D] sm:text-xl">
                                Current Talent DNA
                            </h2>

                            <p className="mt-1 max-w-2xl text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs sm:leading-5">
                                These six scores show your child's current strengths across creativity, communication, leadership, confidence, collaboration and critical thinking. They change only when new meaningful evidence is added.
                            </p>

                        </div>

                        <div className="w-fit rounded-full bg-slate-100 px-4 py-2 text-[10px] font-black uppercase tracking-wider text-slate-600">
                            6 Talent Dimensions
                        </div>

                    </div>

                    <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">

                        {dimensions.map((dimension: PassportDimension) => {

                            const color =
                                dimensionColors[dimension.key] || "#2563EB";

                            const icon =
                                dimensionIcons[dimension.key] || "✦";

                            return (

                                <article
                                    key={dimension.key}
                                    className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 sm:p-4"
                                >

                                    <div className="flex items-start justify-between gap-3">

                                        <div className="flex min-w-0 items-center gap-3">

                                            <div
                                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-lg shadow-sm"
                                            >
                                                {icon}
                                            </div>

                                            <div className="min-w-0">

                                                <p className="truncate text-sm font-black text-[#07142D]">
                                                    {dimension.label}
                                                </p>

                                                <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                                    DNA Dimension
                                                </p>

                                            </div>

                                        </div>

                                        <span className="text-xl font-black text-[#07142D]">
                                            {dimension.value}
                                        </span>

                                    </div>

                                    <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-200">

                                        <div
                                            style={{
                                                width: `${dimension.value}%`,
                                                background: color
                                            }}
                                            className="h-full rounded-full"
                                        />

                                    </div>

                                    <div className="mt-2 flex items-center justify-between text-[10px] font-bold text-slate-400">

                                        <span>0</span>

                                        <span>100</span>

                                    </div>

                                </article>

                            );

                        })}

                    </div>

                </section>

                {/* =========================================================
                    STRENGTHS + GROWTH GAPS
                ========================================================= */}

                <div className="grid gap-2.5 lg:grid-cols-2 lg:gap-3">

                    <section className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4 sm:rounded-[20px] sm:p-4 lg:p-5">

                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-green-600">
                            Strength Intelligence
                        </p>

                        <h2 className="mt-2 text-lg font-black text-[#07142D] sm:text-xl">
                            Top Strengths
                        </h2>

                        <p className="mt-1 text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs">
                            The capabilities where your child currently shows the strongest evidence. Use these strengths to choose activities where they can build confidence, depth and real-world experience.
                        </p>

                        <div className="mt-3 space-y-2.5">

                            {topStrengths.map((dimension: PassportDimension, index: number) => (

                                <div
                                    key={dimension.key}
                                    className="flex items-center justify-between gap-4 rounded-2xl border border-green-100 bg-green-50/60 p-3.5"
                                >

                                    <div className="flex min-w-0 items-center gap-3">

                                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-sm font-black text-green-700 shadow-sm">
                                            {index + 1}
                                        </div>

                                        <div className="min-w-0">

                                            <p className="truncate text-sm font-black text-[#07142D]">
                                                {dimension.label}
                                            </p>

                                            <p className="mt-0.5 text-[10px] font-bold text-green-700">
                                                Leading strength
                                            </p>

                                        </div>

                                    </div>

                                    <div className="text-right">

                                        <p className="text-xl font-black text-green-700">
                                            {dimension.value}
                                        </p>

                                        <p className="text-[9px] font-bold text-slate-400">
                                            /100
                                        </p>

                                    </div>

                                </div>

                            ))}

                        </div>

                    </section>

                    <section className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4 sm:rounded-[20px] sm:p-4 lg:p-5">

                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-orange-500">
                            Growth Intelligence
                        </p>

                        <h2 className="mt-2 text-lg font-black text-[#07142D] sm:text-xl">
                            Development Opportunities
                        </h2>

                        <p className="mt-1 text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs">
                            These are not weaknesses. They are capabilities with more room to grow, helping you choose the right practice, projects or opportunities for your child.
                        </p>

                        <div className="mt-3 space-y-2.5">

                            {growthGaps.map((dimension: PassportDimension, index: number) => (

                                <div
                                    key={dimension.key}
                                    className="flex items-center justify-between gap-4 rounded-2xl border border-orange-100 bg-orange-50/60 p-3.5"
                                >

                                    <div className="flex min-w-0 items-center gap-3">

                                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-sm font-black text-orange-600 shadow-sm">
                                            {index + 1}
                                        </div>

                                        <div className="min-w-0">

                                            <p className="truncate text-sm font-black text-[#07142D]">
                                                {dimension.label}
                                            </p>

                                            <p className="mt-0.5 text-[10px] font-bold text-orange-600">
                                                Development opportunity
                                            </p>

                                        </div>

                                    </div>

                                    <div className="text-right">

                                        <p className="text-xl font-black text-orange-600">
                                            {dimension.value}
                                        </p>

                                        <p className="text-[9px] font-bold text-slate-400">
                                            /100
                                        </p>

                                    </div>

                                </div>

                            ))}

                        </div>

                    </section>

                </div>

                {/* =========================================================
                    GROWTH INTELLIGENCE — DAY 0 → CURRENT
                ========================================================= */}

                <section className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4 sm:rounded-[20px] sm:p-5 lg:rounded-[22px] lg:p-6">

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">

                        <div>
                            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-purple-600">
                                Growth Intelligence
                            </p>

                            <h2 className="mt-2 text-lg font-black text-[#07142D] sm:text-xl">
                                Growth Since Day 0
                            </h2>

                            <p className="mt-1 max-w-2xl text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs sm:leading-5">
                                This shows how your child has changed since joining. Day 0 is the questionnaire baseline; Current is the latest evidence-backed profile; Growth is the difference between the two.
                            </p>
                        </div>

                        <div className="w-fit rounded-full bg-purple-50 px-4 py-2 text-[10px] font-black uppercase tracking-wider text-purple-700">
                            {growthDirection}
                        </div>

                    </div>

                    <div className="mt-3.5 grid gap-3 sm:grid-cols-3">

                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                            <p className="text-[9px] font-black uppercase tracking-wider text-slate-500">
                                Day 0 Talent DNA
                            </p>
                            <p className="mt-2 text-2xl font-black text-[#07142D]">
                                {baselineOverall ?? "—"}
                            </p>
                        </div>

                        <div className="rounded-2xl border border-blue-100 bg-blue-50/70 p-4">
                            <p className="text-[9px] font-black uppercase tracking-wider text-blue-700">
                                Current Talent DNA
                            </p>
                            <p className="mt-2 text-2xl font-black text-[#07142D]">
                                {currentOverall}
                            </p>
                        </div>

                        <div className="rounded-2xl border border-purple-100 bg-purple-50/70 p-4">
                            <p className="text-[9px] font-black uppercase tracking-wider text-purple-700">
                                Overall Growth
                            </p>
                            <p className="mt-2 text-2xl font-black text-[#07142D]">
                                {formatSigned(overallGrowth)}
                            </p>
                        </div>

                    </div>

                    <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">

                        {growthDimensionRows.map((dimension) => (

                            <div
                                key={dimension.key}
                                className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5"
                            >

                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-sm font-black text-[#07142D]">
                                        {dimension.label}
                                    </span>

                                    <span className="text-xs font-black text-purple-700">
                                        {formatSigned(dimension.change)}
                                    </span>
                                </div>

                                <div className="mt-3 flex items-center justify-between text-[10px] font-bold text-slate-500">
                                    <span>
                                        Day 0: {dimension.baseline ?? "—"}
                                    </span>

                                    <span>
                                        Current: {dimension.current}
                                    </span>
                                </div>

                                <p className="mt-2 text-[10px] font-black uppercase tracking-wider text-slate-400">
                                    {dimension.direction}
                                </p>

                            </div>

                        ))}

                    </div>

                    {!growthIntelligence && (
                        <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4">
                            <p className="text-xs font-bold text-slate-500">
                                Growth history is still building. Current Talent DNA remains available while baseline-to-current history becomes available.
                            </p>
                        </div>
                    )}

                </section>

                {/* =========================================================
                    LEARNING INTELLIGENCE
                ========================================================= */}

                <section className="tp-learning-section rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:rounded-[20px] sm:p-4 lg:rounded-[22px] lg:p-5">

                    <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                        <div>
                            <p className="text-[9px] font-black uppercase tracking-[0.18em] text-cyan-600">
                                Learning Intelligence
                            </p>

                            <h2 className="mt-1.5 text-lg font-black text-[#07142D] sm:text-xl">
                                Classroom Understanding
                            </h2>

                            <p className="mt-1 max-w-3xl text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs sm:leading-5">
                                Shows how well your child has understood recent classroom lessons from the feedback they submitted. It helps parents see understanding patterns, subjects needing attention and concepts that may need revision.
                            </p>
                        </div>

                        <div className="w-fit rounded-full bg-cyan-50 px-3 py-1.5 text-[9px] font-black uppercase tracking-wider text-cyan-700">
                            Last {learningIntelligence?.periodDays ?? 30} Days
                        </div>
                    </div>

                    {!learningIntelligence ||
                    (
                        learningIntelligence.recordedLectures === 0 &&
                        !hasLiveLearningAttention
                    ) ? (
                        <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3">
                            <p className="text-[11px] font-bold text-slate-500">
                                Learning intelligence will appear after classroom feedback is submitted.
                            </p>
                            {canonicalAttentionUnavailable && (
                                <p role="status" className="mt-1 text-[10px] font-semibold text-amber-700">
                                    Current unresolved concepts could not be verified. Please try again later.
                                </p>
                            )}
                        </div>
                    ) : (
                        <>
                            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                                <div className="rounded-xl border border-cyan-100 bg-cyan-50/60 p-2.5">
                                    <p className="text-[8px] font-black uppercase tracking-wider text-cyan-700">Understanding</p>
                                    <p className="mt-1 text-xl font-black text-[#07142D]">{learningIntelligence.understandingScore}%</p>
                                    <p className="mt-0.5 text-[9px] font-semibold text-slate-500">Overall recent learning</p>
                                </div>

                                <div className="rounded-xl border border-green-100 bg-green-50/60 p-2.5">
                                    <p className="text-[8px] font-black uppercase tracking-wider text-green-700">Fully Understood</p>
                                    <p className="mt-1 text-xl font-black text-[#07142D]">{learningIntelligence.fullyUnderstoodPercent}%</p>
                                    <p className="mt-0.5 text-[9px] font-semibold text-slate-500">Lessons understood clearly</p>
                                </div>

                                <div className="rounded-xl border border-amber-100 bg-amber-50/60 p-2.5">
                                    <p className="text-[8px] font-black uppercase tracking-wider text-amber-700">Partly Understood</p>
                                    <p className="mt-1 text-xl font-black text-[#07142D]">{learningIntelligence.partiallyUnderstoodPercent}%</p>
                                    <p className="mt-0.5 text-[9px] font-semibold text-slate-500">Lessons needing some revision</p>
                                </div>

                                <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-2.5">
                                    <p className="text-[8px] font-black uppercase tracking-wider text-rose-700">Needs Attention</p>
                                    <p className="mt-1 text-xl font-black text-[#07142D]">{learningIntelligence.didntUnderstandPercent}%</p>
                                    <p className="mt-0.5 text-[9px] font-semibold text-slate-500">Lessons not yet understood</p>
                                </div>
                            </div>

                            <div className="tp-learning-intelligence-grid mt-2.5 grid min-w-0 max-w-full gap-2.5 lg:grid-cols-2">
                                <div className="tp-learning-subject-card min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <p className="text-xs font-black text-[#07142D]">Subject Understanding</p>
                                            <p className="mt-0.5 text-[9px] font-medium text-slate-500">
                                                Recent understanding score by subject.
                                            </p>
                                        </div>
                                        <span className="text-[9px] font-black text-cyan-700">
                                            {learningIntelligence.recordedLectures} responses
                                        </span>
                                    </div>

                                    <div className="tp-learning-subject-list mt-2 grid min-w-0 gap-1.5">
                                        {learningIntelligence.subjectUnderstanding.slice(0, 6).map((subject) => (
                                            <div key={subject.subject} className="tp-learning-subject-item flex min-w-0 max-w-full items-center justify-between rounded-lg bg-white px-2.5 py-2">
                                                <span className="truncate pr-2 text-[10px] font-bold text-slate-600">{subject.subject}</span>
                                                <span className="shrink-0 text-[10px] font-black text-cyan-700">{subject.understandingScore}%</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="tp-learning-consistency-card min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <p className="text-xs font-black text-[#07142D]">Learning Consistency</p>
                                            <p className="mt-0.5 text-[9px] font-medium text-slate-500">
                                                How often your child understood at least part of the lesson.
                                            </p>
                                        </div>
                                        <span className="text-lg font-black text-purple-700">{learningIntelligence.consistencyScore}%</span>
                                    </div>

                                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                                        <div
                                            className="h-full rounded-full bg-purple-500"
                                            style={{ width: `${learningIntelligence.consistencyScore}%` }}
                                        />
                                    </div>

                                    <div className="mt-3 flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                            <p className="text-xs font-black text-[#07142D]">Concepts Needing Attention</p>
                                            <p className="mt-0.5 text-[9px] font-medium text-slate-500">
                                                Current unresolved concepts, grouped by subject.
                                            </p>
                                        </div>

                                        <span className="shrink-0 rounded-full bg-orange-50 px-2 py-1 text-[7px] font-black uppercase tracking-wider text-orange-700">
                                            Live
                                        </span>
                                    </div>

                                    <p className="mt-1 text-[7px] font-bold text-slate-400">
                                        Scroll left & right →
                                    </p>

                                    <div
                                        data-live-attention-layout="subject-grouped-v3"
                                        className="tp-learning-attention-scroll mt-1.5 min-w-0 max-w-full overflow-x-auto rounded-lg border border-slate-200 bg-white"
                                    >
                                        <table className="tp-learning-attention-table border-collapse text-left">
                                            <thead>
                                                <tr className="bg-slate-50">
                                                    <th className="sticky left-0 z-[3] border-b border-r border-slate-200 bg-slate-50 px-2 py-1.5 text-[7px] font-black uppercase tracking-wider text-slate-400">
                                                        Subject
                                                    </th>
                                                    <th className="border-b border-slate-200 px-2 py-1.5 text-[7px] font-black uppercase tracking-wider text-slate-400">
                                                        Doubts / Concepts
                                                    </th>
                                                    <th className="border-b border-slate-200 px-2 py-1.5 text-right text-[7px] font-black uppercase tracking-wider text-slate-400">
                                                        Signals
                                                    </th>
                                                </tr>
                                            </thead>

                                            <tbody>
                                                {groupedAttentionRows.map((row) => (
                                                    <tr key={row.subject}>
                                                        <td className="sticky left-0 z-[2] border-b border-r border-slate-100 bg-white px-2 py-1.5 align-top text-[8px] font-black text-[#07142D]">
                                                            {row.subject}
                                                        </td>
                                                        <td className="border-b border-slate-100 px-2 py-1.5 align-top text-[8px] font-semibold leading-3.5 text-slate-600">
                                                            {row.challenges.map((challenge, index) => (
                                                                <span key={`${row.subject}-${challenge.concept}`}>
                                                                    {index > 0 && <span className="px-1 text-slate-300">•</span>}
                                                                    {challenge.concept}
                                                                    {challenge.signals > 1 && (
                                                                        <span className="ml-0.5 font-black text-orange-600">({challenge.signals})</span>
                                                                    )}
                                                                </span>
                                                            ))}
                                                        </td>
                                                        <td className="border-b border-slate-100 px-2 py-1.5 text-right align-top text-[8px] font-black text-orange-600">
                                                            {row.totalSignals}
                                                        </td>
                                                    </tr>
                                                ))}

                                                {canonicalAttentionUnavailable && (
                                                    <tr>
                                                        <td
                                                            colSpan={3}
                                                            role="status"
                                                            className="px-2 py-2 text-center text-[8px] font-bold text-amber-700"
                                                        >
                                                            Current unresolved concepts could not be verified. Please try again later.
                                                        </td>
                                                    </tr>
                                                )}

                                                {canonicalAttentionNotRequested && (
                                                    <tr>
                                                        <td
                                                            colSpan={3}
                                                            role="status"
                                                            className="px-2 py-2 text-center text-[8px] font-bold text-slate-500"
                                                        >
                                                            Live unresolved concepts are not included in this snapshot.
                                                        </td>
                                                    </tr>
                                                )}

                                                {learningIntelligence?.canonicalAttentionStatus === "available" && groupedAttentionRows.length === 0 && (
                                                    <tr>
                                                        <td
                                                            colSpan={3}
                                                            className="px-2 py-2 text-center text-[8px] font-bold text-green-700"
                                                        >
                                                            No current unresolved concept
                                                        </td>
                                                    </tr>
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                        </>
                    )}

                </section>

                {/* =========================================================
                    BENCHMARK + SCHOOL POSITIONING
                ========================================================= */}

                <div className="grid gap-2.5 lg:grid-cols-2 lg:gap-3">

                    <section className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4 sm:rounded-[20px] sm:p-4 lg:p-5">

                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-600">
                            Comparative Intelligence
                        </p>

                        <h2 className="mt-2 text-lg font-black text-[#07142D] sm:text-xl">
                            Benchmark Analysis
                        </h2>

                        <p className="mt-1 text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs">
                            Shows whether your child's actual score is above or below the average score of participating students in the same school and class. A + number means above the benchmark; a − number means below it.
                        </p>

                        <div className="mt-3.5 divide-y divide-slate-100">

                            {dimensions.map((dimension: PassportDimension) => {

                                const delta =
                                    Math.round(
                                        dimension.value -
                                        dimension.average
                                    );

                                return (

                                    <div
                                        key={dimension.key}
                                        className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                                    >

                                        <div className="flex min-w-0 items-center gap-3">

                                            <span className="text-base">
                                                {dimensionIcons[dimension.key] || "✦"}
                                            </span>

                                            <span className="truncate text-sm font-bold text-slate-600">
                                                {dimension.label}
                                            </span>

                                        </div>

                                        <span
                                            className={`rounded-full px-3 py-1.5 text-xs font-black ${
                                                delta >= 0
                                                    ? "bg-green-50 text-green-700"
                                                    : "bg-red-50 text-red-700"
                                            }`}
                                        >
                                            {delta >= 0
                                                ? `+${delta}`
                                                : delta}
                                        </span>

                                    </div>

                                );

                            })}

                        </div>

                    </section>

                    <section className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4 sm:rounded-[20px] sm:p-4 lg:p-5">

                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-purple-600">
                            School Benchmark
                        </p>

                        <h2 className="mt-2 text-lg font-black text-[#07142D] sm:text-xl">
                            School Positioning
                        </h2>

                        <p className="mt-1 text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs">
                            Shows where your child stands among participating students in the same school and class. For example, 80th percentile means the score is higher than about 80% of that comparison group.
                        </p>

                        <div className="mt-3 space-y-2.5">

                            {dimensions.map((dimension: PassportDimension) => (

                                <div
                                    key={dimension.key}
                                    className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5"
                                >

                                    <div className="flex items-center justify-between gap-4">

                                        <span className="text-sm font-black text-[#07142D]">
                                            {dimension.label}
                                        </span>

                                        <span className="text-sm font-black text-purple-700">
                                            {dimension.schoolPercentile}%
                                        </span>

                                    </div>

                                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">

                                        <div
                                            className="h-full rounded-full bg-purple-500"
                                            style={{
                                                width: `${dimension.schoolPercentile}%`
                                            }}
                                        />

                                    </div>

                                </div>

                            ))}

                        </div>

                    </section>

                </div>

                {/* =========================================================
                    RARITY + PERCENTILES
                ========================================================= */}

                <div className="grid gap-2.5 lg:grid-cols-2 lg:gap-3">

                    <section className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4 sm:rounded-[20px] sm:p-4 lg:p-5">

                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-orange-500">
                            Profile Distinctiveness
                        </p>

                        <h2 className="mt-2 text-lg font-black text-[#07142D] sm:text-xl">
                            Talent Distinctiveness
                        </h2>

                        <p className="mt-1 text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs">
                            Shows how unusual your child's overall combination of the six Talent DNA capabilities is compared with students in the same class across the platform. A higher score means the overall profile is less common; it does not mean better or worse.
                        </p>

                        <div className="mt-3 grid gap-3 sm:grid-cols-2">

                            {rarityRows.map((row: RarityRow) => (

                                <div
                                    key={row.label}
                                    className="rounded-2xl border border-orange-100 bg-orange-50/60 p-3.5"
                                >

                                    <p className="text-xs font-bold text-slate-500">
                                        {row.label}
                                    </p>

                                    <p className="mt-2 text-xl font-black text-orange-600">
                                        {row.value}
                                    </p>

                                </div>

                            ))}

                        </div>

                    </section>

                    <section className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4 sm:rounded-[20px] sm:p-4 lg:p-5">

                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-600">
                            Relative Standing
                        </p>

                        <h2 className="mt-2 text-lg font-black text-[#07142D] sm:text-xl">
                            Class Peer Position
                        </h2>

                        <p className="mt-1 text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs">
                            Shows where your child's score stands against participating students in the same class across all schools on Talent Passport. For example, 82nd percentile means the score is higher than about 82% of comparable peers.
                        </p>

                        <div className="mt-3 space-y-2.5">

                            {percentileRows.map((row: PercentileRow, index: number) => {

                                const value = Math.max(0, Math.min(100, Math.round(row.percentile)));
                                const mod100 = value % 100;
                                const percentileLabel =
                                    mod100 >= 11 && mod100 <= 13 ? `${value}th Percentile` :
                                    value % 10 === 1 ? `${value}st Percentile` :
                                    value % 10 === 2 ? `${value}nd Percentile` :
                                    value % 10 === 3 ? `${value}rd Percentile` :
                                    `${value}th Percentile`;

                                const styles = [
                                    { card: "border-cyan-100 bg-cyan-50/65", bar: "bg-cyan-500", text: "text-cyan-700" },
                                    { card: "border-blue-100 bg-blue-50/65", bar: "bg-blue-500", text: "text-blue-700" },
                                    { card: "border-violet-100 bg-violet-50/65", bar: "bg-violet-500", text: "text-violet-700" },
                                    { card: "border-emerald-100 bg-emerald-50/65", bar: "bg-emerald-500", text: "text-emerald-700" },
                                    { card: "border-orange-100 bg-orange-50/65", bar: "bg-orange-500", text: "text-orange-700" },
                                    { card: "border-fuchsia-100 bg-fuchsia-50/65", bar: "bg-fuchsia-500", text: "text-fuchsia-700" }
                                ][index % 6];

                                return (
                                    <div key={row.label} className={`rounded-2xl border p-3.5 ${styles.card}`}>
                                        <div className="flex items-center justify-between gap-4">
                                            <span className="min-w-0 text-sm font-black text-[#07142D]">
                                                {row.label}
                                            </span>
                                            <span className={`shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-black shadow-sm ${styles.text}`}>
                                                {percentileLabel}
                                            </span>
                                        </div>
                                        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/90">
                                            <div
                                                className={`h-full rounded-full ${styles.bar}`}
                                                style={{ width: `${value}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}

                        </div>

                    </section>

                </div>

                {/* =========================================================
                    PARTICIPATION + RECOMMENDATIONS
                ========================================================= */}

                <section className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:rounded-[20px] sm:p-4 lg:rounded-[22px] lg:p-5">

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                        <div>
                            <p className="text-[9px] font-black uppercase tracking-[0.18em] text-orange-600">
                                Personal Growth Action Plan
                            </p>

                            <h2 className="mt-1.5 text-lg font-black text-[#07142D] sm:text-xl">
                                What To Do Next
                            </h2>

                            <p className="mt-1 max-w-3xl text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs sm:leading-5">
                                Your Passport now turns scores, growth, evidence and classroom learning into practical next steps. The plan updates as new evidence is added.
                            </p>
                        </div>

                        <div className="w-fit rounded-full bg-orange-50 px-3 py-1.5 text-[9px] font-black uppercase tracking-wider text-orange-700">
                            {personalGrowthPlan
                                ? `${personalGrowthPlan.primaryFocus} First`
                                : "Building Plan"}
                        </div>
                    </div>

                    {personalGrowthPlan && (
                        <>
                            <div className="mt-3 rounded-xl border border-orange-100 bg-orange-50/60 p-3">
                                <p className="text-xs font-black text-[#07142D]">
                                    {personalGrowthPlan.headline}
                                </p>
                                <p className="mt-1 text-[10px] font-medium leading-4 text-slate-600">
                                    {personalGrowthPlan.summary}
                                </p>
                            </div>

                            <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                {personalGrowthPlan.immediatePriorities.map((item, index) => (
                                    <article
                                        key={item.id}
                                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white text-[10px] font-black text-orange-600 shadow-sm">
                                                {index + 1}
                                            </span>
                                            <span className="rounded-full bg-white px-2 py-1 text-[8px] font-black uppercase tracking-wider text-slate-500">
                                                {item.category}
                                            </span>
                                        </div>

                                        <h3 className="mt-2 text-xs font-black text-[#07142D]">
                                            {item.title}
                                        </h3>

                                        <p className="mt-1 text-[9px] font-medium leading-3.5 text-slate-500">
                                            {item.why}
                                        </p>

                                        <p className="mt-2 text-[10px] font-bold leading-4 text-slate-700">
                                            {item.instruction}
                                        </p>
                                    </article>
                                ))}
                            </div>
                        </>
                    )}

                </section>

                <section className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:rounded-[20px] sm:p-4 lg:rounded-[22px] lg:p-5">

                    <p className="text-[9px] font-black uppercase tracking-[0.18em] text-purple-600">
                        90-Day Growth Plan
                    </p>

                    <h2 className="mt-1.5 text-lg font-black text-[#07142D] sm:text-xl">
                        Build → Apply → Prove
                    </h2>

                    <p className="mt-1 max-w-3xl text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs sm:leading-5">
                        Three short stages turn development priorities into habits, real experiences and evidence that can update the Passport.
                    </p>

                    <div className="mt-3 grid gap-2.5 md:grid-cols-3">
                        {personalGrowthPlan?.months.map(month => (
                            <article
                                key={month.month}
                                className="rounded-xl border border-purple-100 bg-purple-50/40 p-3"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[9px] font-black uppercase tracking-wider text-purple-600">
                                        Month {month.month}
                                    </span>
                                    <span className="rounded-full bg-white px-2.5 py-1 text-[9px] font-black text-purple-700 shadow-sm">
                                        {month.theme}
                                    </span>
                                </div>

                                <p className="mt-2 text-[10px] font-bold leading-4 text-slate-700">
                                    {month.objective}
                                </p>

                                <div className="mt-2 space-y-1.5">
                                    {month.actions.map(item => (
                                        <div
                                            key={item.id}
                                            className="rounded-lg bg-white px-2.5 py-2"
                                        >
                                            <p className="text-[10px] font-black text-[#07142D]">
                                                {item.title}
                                            </p>
                                            <p className="mt-0.5 text-[9px] font-medium leading-3.5 text-slate-500">
                                                {item.instruction}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            </article>
                        ))}
                    </div>

                </section>

                <section className="relative overflow-hidden rounded-[18px] bg-[#071A38] p-3.5 text-white shadow-sm sm:rounded-[20px] sm:p-4 lg:rounded-[22px] lg:p-5">

                    <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-blue-400/10" />
                    <div className="pointer-events-none absolute -bottom-28 right-[28%] h-56 w-56 rounded-full bg-emerald-400/10" />

                    <div className="relative">
                        <p className="text-[9px] font-black uppercase tracking-[0.18em] text-orange-300">
                            Year-End Growth Targets
                        </p>

                        <h2 className="mt-1.5 text-lg font-black sm:text-xl">
                            Where This Plan Is Trying To Take You
                        </h2>

                        <p className="mt-1 max-w-3xl text-[11px] font-medium leading-4.5 text-slate-300 sm:text-xs sm:leading-5">
                            These are planning targets linked to the 90-day actions above, not guaranteed future scores. New evidence should continuously update both the targets and the plan.
                        </p>

                        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {personalGrowthPlan?.yearEndTargets.map(target => (
                                <div
                                    key={target.dimension}
                                    className="rounded-xl border border-white/10 bg-white/5 p-3"
                                >
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="text-[10px] font-black text-white">
                                            {target.dimension}
                                        </span>
                                        <span className="shrink-0 text-[10px] font-black text-emerald-300">
                                            {target.current} → {target.target}
                                        </span>
                                    </div>

                                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                                        <div
                                            className="h-full rounded-full bg-emerald-400"
                                            style={{ width: `${target.target}%` }}
                                        />
                                    </div>

                                    <p className="mt-1.5 text-[8px] font-bold uppercase tracking-wider text-slate-400">
                                        {target.focus}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </div>

                </section>

                <section className="rounded-[18px] border border-slate-200 bg-white p-3.5 shadow-sm sm:rounded-[20px] sm:p-4 lg:rounded-[22px] lg:p-5">

                    <div className="grid gap-3 lg:grid-cols-[1.1fr_0.9fr]">
                        <div>
                            <p className="text-[9px] font-black uppercase tracking-[0.18em] text-green-600">
                                Evidence Goals
                            </p>

                            <h2 className="mt-1.5 text-lg font-black text-[#07142D] sm:text-xl">
                                Make Growth Visible
                            </h2>

                            <p className="mt-1 text-[11px] font-medium leading-4.5 text-slate-500 sm:text-xs">
                                The plan becomes more accurate when actions create genuine evidence across the product.
                            </p>

                            <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
                                {personalGrowthPlan?.evidenceGoals.map((goal, index) => (
                                    <div
                                        key={goal}
                                        className="flex gap-2 rounded-lg border border-green-100 bg-green-50/50 px-2.5 py-2"
                                    >
                                        <span className="text-[10px] font-black text-green-700">
                                            {index + 1}.
                                        </span>
                                        <p className="text-[9px] font-bold leading-3.5 text-slate-600">
                                            {goal}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="rounded-[18px] border border-orange-200 bg-orange-500 p-3.5 text-white shadow-sm sm:rounded-[20px] sm:p-4 lg:rounded-[22px] lg:p-5">
                            <p className="text-[9px] font-black uppercase tracking-[0.18em] text-orange-100">
                                Participation Readiness
                            </p>

                            <div className="mt-1 flex items-end gap-1">
                                <span className="text-3xl font-black leading-none sm:text-4xl">
                                    {participationReadiness}
                                </span>
                                <span className="pb-0.5 text-[9px] font-black text-orange-100 sm:text-[10px]">
                                    /100
                                </span>
                            </div>

                            <p className="mt-1 text-[9px] font-medium leading-3.5 text-orange-50 sm:text-[10px]">
                                Indicates current readiness to take part in co-curricular opportunities and competitive experiences.
                            </p>

                            {recommendedCompetitions.length > 0 && (
                                <>
                                    <p className="mt-3 text-[9px] font-black uppercase tracking-wider text-orange-100">
                                        Best Current Competition Matches
                                    </p>

                                    <div className="mt-1.5 space-y-1.5">
                                        {recommendedCompetitions.slice(0, 3).map(competition => (
                                            <div
                                                key={competition.name}
                                                className="flex items-center justify-between gap-3 rounded-lg bg-white px-2.5 py-2"
                                            >
                                                <span className="text-[9px] font-black text-[#07142D] sm:text-[10px]">
                                                    {competition.name}
                                                </span>
                                                <span className="shrink-0 text-[9px] font-black text-green-700 sm:text-[10px]">
                                                    {competition.score} Match
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>

                </section>

            </div>

        </div>

    );

}
