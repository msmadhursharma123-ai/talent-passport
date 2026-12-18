import { getSchoolIntelligenceRawData, getSchoolDailyClassroomIntelligenceRawData, refreshSchoolIntelligenceRawDomains } from "../repository/SchoolIntelligenceRepository";
import type { SchoolIntelligenceRawData, SchoolIntelligenceRefreshDomain } from "../repository/SchoolIntelligenceRepository";
import { buildSchoolIntelligenceSnapshot, buildDailyClassroomIntelligence, buildTeacherLiveStatus } from "../analytics/SchoolIntelligenceEngine";
import { getLiveOverlayRawData } from "../../liveDoubtIntelligence/service/LiveSchoolIntelligenceOverlay";
import type { SchoolIntelligenceSnapshot } from "../types/SchoolIntelligenceModels";

import { getCurrentSchool } from "../../../services/identityService";
import { readSchoolPageCache, writeSchoolPageCache } from "../schoolPageCache";
import { invalidateSchoolLiveSnapshot } from "../../liveDoubtIntelligence/repository/LiveDoubtReconciliationRepository";

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function schoolCacheKey(
  schoolUuid: string | undefined,
  startDate?: string,
  endDate?: string,
) {
  if (!schoolUuid) return undefined;
  return [
    "school-intelligence-v3",
    schoolUuid,
    startDate ?? "default",
    endDate ?? "default",
  ].join("|");
}

function schoolDetailRawCacheKey(
  schoolUuid: string | undefined,
  startDate?: string,
  endDate?: string,
) {
  const snapshotKey = schoolCacheKey(schoolUuid, startDate, endDate);
  return snapshotKey ? `${snapshotKey}|detail-raw-v1` : undefined;
}

async function buildSnapshotWithOptionalLiveLayer(
  customStartDate?: string,
  customEndDate?: string
): Promise<{ snapshot: SchoolIntelligenceSnapshot; detailRaw: SchoolIntelligenceRawData }> {
  const raw = await getSchoolIntelligenceRawData(
    customStartDate,
    customEndDate
  );

  // Keep the exact overlaid raw evidence paired with its derived snapshot.
  const detailRaw = await getLiveOverlayRawData(raw, customStartDate, customEndDate);
  if (detailRaw === raw) {
    return { snapshot: { ...buildSchoolIntelligenceSnapshot(raw), doubtsLoadFailed: raw.doubtsLoadFailed }, detailRaw };
  }
  // Avoid building the full canonical snapshot twice on the successful Live
  // overlay path. The base projection is retained only as a failure fallback.
  try {
    const overlaid = { ...buildSchoolIntelligenceSnapshot(detailRaw), doubtsLoadFailed: detailRaw.doubtsLoadFailed };
    const baseTeacherLiveStatus = buildTeacherLiveStatus(raw);
    return { snapshot: {
      ...overlaid,
      teacherLiveStatus: Array.isArray(overlaid.teacherLiveStatus) && overlaid.teacherLiveStatus.length
        ? overlaid.teacherLiveStatus : baseTeacherLiveStatus,
    }, detailRaw };
  } catch (error) {
    console.warn("OPTIONAL LIVE SCHOOL INTELLIGENCE SNAPSHOT BUILD FAILED; USING BASE SCHOOL INTELLIGENCE", error);
    return { snapshot: { ...buildSchoolIntelligenceSnapshot(raw), doubtsLoadFailed: raw.doubtsLoadFailed }, detailRaw: raw };
  }
}


export async function loadSchoolIntelligenceWithDetailRaw(
  days?: 7 | 14 | 21 | 30 | 60 | 90,
  customStartDate?: string,
  customEndDate?: string,
  options?: { forceRefresh?: boolean }
): Promise<{ snapshot: SchoolIntelligenceSnapshot; detailRaw: SchoolIntelligenceRawData }> {
  let startDate = customStartDate;
  let endDate = customEndDate;

  if (!startDate && !endDate && days) {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - (days - 1));
    startDate = isoDate(start);
    endDate = isoDate(end);
  }

  const schoolUuid = getCurrentSchool()?.schoolUuid;
  if (options?.forceRefresh && schoolUuid) invalidateSchoolLiveSnapshot(schoolUuid);
  const cacheKey = schoolCacheKey(schoolUuid, startDate, endDate);
  const detailRawKey = schoolDetailRawCacheKey(schoolUuid, startDate, endDate);

  if (!options?.forceRefresh && cacheKey && detailRawKey) {
    const cached = readSchoolPageCache<SchoolIntelligenceSnapshot>(cacheKey);
    const cachedDetailRaw = readSchoolPageCache<SchoolIntelligenceRawData>(detailRawKey);
    // A snapshot without its matching raw evidence is not a valid V15 cache
    // entry for this page: rebuild both together so popup and table cannot
    // silently diverge.
    if (cached && cachedDetailRaw) return { snapshot: cached, detailRaw: cachedDetailRaw };
  }

  const { snapshot, detailRaw } = await buildSnapshotWithOptionalLiveLayer(
    startDate,
    endDate,
  );

  if (cacheKey) writeSchoolPageCache(cacheKey, snapshot);
  if (detailRawKey) writeSchoolPageCache(detailRawKey, detailRaw);
  return { snapshot, detailRaw };
}

export async function loadSchoolIntelligence(
  days?: 7 | 14 | 21 | 30 | 60 | 90,
  customStartDate?: string,
  customEndDate?: string,
  options?: { forceRefresh?: boolean }
): Promise<SchoolIntelligenceSnapshot> {
  const result = await loadSchoolIntelligenceWithDetailRaw(
    days,
    customStartDate,
    customEndDate,
    options,
  );
  return result.snapshot;
}


/** Targeted Realtime/poll refresh. Snapshot and detail evidence are returned
 * together so the table and its popup can never observe different generations. */
export async function refreshSchoolIntelligenceDomains(
  previousRaw: SchoolIntelligenceRawData,
  domains: SchoolIntelligenceRefreshDomain[],
  startDate?: string,
  endDate?: string,
): Promise<{ snapshot: SchoolIntelligenceSnapshot; detailRaw: SchoolIntelligenceRawData }> {
  invalidateSchoolLiveSnapshot(previousRaw.schoolUuid);
  const nextRaw = await refreshSchoolIntelligenceRawDomains(previousRaw, domains, startDate, endDate);
  const base = { ...buildSchoolIntelligenceSnapshot(nextRaw), doubtsLoadFailed: nextRaw.doubtsLoadFailed };
  const detailRaw = await getLiveOverlayRawData(nextRaw, startDate, endDate);
  if (detailRaw === nextRaw) return { snapshot: base, detailRaw };
  try {
    const overlaid = { ...buildSchoolIntelligenceSnapshot(detailRaw), doubtsLoadFailed: detailRaw.doubtsLoadFailed };
    return { snapshot: { ...base, ...overlaid,
      teacherLiveStatus: Array.isArray(overlaid.teacherLiveStatus) && overlaid.teacherLiveStatus.length
        ? overlaid.teacherLiveStatus : base.teacherLiveStatus }, detailRaw };
  } catch (error) {
    console.warn("TARGETED LIVE SCHOOL INTELLIGENCE SNAPSHOT BUILD FAILED; USING MATCHED BASE EVIDENCE", error);
    return { snapshot: base, detailRaw: nextRaw };
  }
}


/** Narrow Classroom Intelligence loader; keeps its existing canonical projection. */
export async function loadSchoolDailyClassroomIntelligence() {
  const raw = await getSchoolDailyClassroomIntelligenceRawData();
  return buildDailyClassroomIntelligence(raw);
}
