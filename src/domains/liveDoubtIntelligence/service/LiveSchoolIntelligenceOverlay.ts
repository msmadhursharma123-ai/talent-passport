import type { SchoolIntelligenceRawData } from "../../schoolIntelligence/repository/SchoolIntelligenceRepository";
import type { SchoolIntelligenceSnapshot } from "../../schoolIntelligence/types/SchoolIntelligenceModels";
import { buildSchoolIntelligenceSnapshot } from "../../schoolIntelligence/analytics/SchoolIntelligenceEngine";
import {
  filterLiveRowsForCurrentState,
  getLiveDoubtsForSchool,
  mergeFeedbackUnderstandingLevels,
  mergePendingDoubtsWithLiveLedgerForReportingPeriod,
} from "../repository/LiveDoubtReconciliationRepository";

/**
 * Returns the exact raw school-intelligence evidence after the existing Live
 * reconciliation overlay has been applied. This is deliberately kept as a
 * pure data-layer companion to the existing snapshot overlay so a detail view
 * can reuse the same evidence snapshot instead of issuing a second,
 * independently-timed database read.
 */
export async function getLiveOverlayRawData(
  raw: SchoolIntelligenceRawData,
  startDate?: string,
  endDateInclusive?: string
): Promise<SchoolIntelligenceRawData> {
  try {
    // V8: read the complete school-scoped Live population once. The active
    // assignment list is already part of this exact School Intelligence raw
    // snapshot (loaded with school_uuid + is_active=true), so do not issue a
    // second assignment lookup and a second assignment-scoped Live count/page
    // sequence. Derive the current-state subset in memory while retaining the
    // same active-assignment boundary.
    const activeAssignmentIds = new Set(
      (raw.assignments ?? [])
        .map((assignment: any) => String(assignment?.id ?? "").trim())
        .filter(Boolean),
    );

    // Match the previous repository contract: when there are no active
    // assignments, do not issue a school-wide Live count/page read at all.
    // The raw snapshot already carries the authoritative active-assignment
    // scope for the logs and Loop-2 evidence being reconciled here.
    if (activeAssignmentIds.size === 0) return raw;

    const schoolLiveRows = await getLiveDoubtsForSchool(raw.schoolUuid);
    const liveRows = schoolLiveRows.filter((row: any) =>
      activeAssignmentIds.has(
        String(row?.teacher_assignment_uuid ?? "").trim(),
      ),
    );

    // Preserve the previous early-return contract: if there are no current
    // Live rows for active assignments, neither feedback nor doubt evidence is
    // overlaid. This also keeps an empty/failed Live read fail-soft.
    if (!liveRows.length) return raw;

    // Feedback's period scope is unchanged. It is now derived from the same
    // complete school Live read rather than issuing a second exact-count and
    // paginated read of the same table.
    const feedbackLiveRows = filterLiveRowsForCurrentState(schoolLiveRows, {
      startDate,
      endDateInclusive,
    });

    return {
      ...raw,
      feedback: mergeFeedbackUnderstandingLevels(raw.feedback, feedbackLiveRows),
      doubts: mergePendingDoubtsWithLiveLedgerForReportingPeriod(
        raw.doubts,
        liveRows,
        { startDate, endDateInclusive },
      ),
    };
  } catch (error) {
    console.error(
      "LIVE SCHOOL INTELLIGENCE OVERLAY FAILED — ORIGINAL DATA PRESERVED",
      error
    );
    return raw;
  }
}

export async function applyLiveSchoolIntelligenceOverlay(
  raw: SchoolIntelligenceRawData,
  baseSnapshot: SchoolIntelligenceSnapshot,
  startDate?: string,
  endDateInclusive?: string
): Promise<SchoolIntelligenceSnapshot> {
  try {
    const overlayRaw = await getLiveOverlayRawData(
      raw,
      startDate,
      endDateInclusive
    );

    if (overlayRaw === raw) return baseSnapshot;
    return buildSchoolIntelligenceSnapshot(overlayRaw);
  } catch (error) {
    console.error(
      "LIVE SCHOOL INTELLIGENCE OVERLAY FAILED — ORIGINAL SNAPSHOT PRESERVED",
      error
    );
    return baseSnapshot;
  }
}
