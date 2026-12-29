import {
  calculateDailyFeedbackCreditSummaryFromLogs,
  type DailyFeedbackLectureLog,
  type DailyFeedbackRecord,
  type DailyFeedbackLoop2Record,
} from "./creditEngine";

export interface MonthlyTalentCreditRow {
  monthKey: string;
  monthLabel: string;
  earnedCredits: number;
  lostCredits: number;
  netCredits: number;
  loop1Earned: number;
  loop1Lost: number;
  loop2Earned: number;
  loop2Lost: number;
}

/**
 * The monthly ledger rolls over at 00:01 Asia/Kolkata, not at midnight.
 * A database snapshot taken during 00:00:00–00:00:59 on the first day still
 * belongs to the previous accounting month. The database timestamp, never the
 * device calendar, decides this boundary.
 */
export function getIndiaCreditSnapshotDate(snapshotAt: string): string {
  const parsed = new Date(String(snapshotAt ?? ""));
  if (Number.isNaN(parsed.getTime())) return "";

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(parsed);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  const year = Number(part("year"));
  const month = Number(part("month"));
  const day = Number(part("day"));
  const hour = Number(part("hour"));
  const minute = Number(part("minute"));
  if (![year, month, day, hour, minute].every(Number.isFinite) || month < 1 || month > 12 || day < 1 || day > 31) return "";

  if (day === 1 && hour === 0 && minute === 0) {
    return new Date(Date.UTC(year, month - 1, 1) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Remaining time until the next 00:01 IST accounting rollover. Subtracting
 * the request's monotonic elapsed duration prevents a slow RPC from restarting
 * the full countdown after its snapshot has already aged. An early refresh is
 * harmless because the next database snapshot remains authoritative.
 */
export function getIndiaCreditRolloverDelay(
  snapshotAt: string,
  requestElapsedMs = 0,
): number | null {
  const snapshotMs = Date.parse(String(snapshotAt ?? ""));
  const accountingDate = getIndiaCreditSnapshotDate(snapshotAt);
  if (!Number.isFinite(snapshotMs) || !accountingDate) return null;

  const [year, month] = accountingDate.split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return null;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 0 : month;
  const nextMonthStartAtIst = Date.UTC(nextYear, nextMonth, 1, 0, 1) - (5 * 60 + 30) * 60 * 1000;
  const elapsed = Number.isFinite(requestElapsedMs) ? Math.max(0, requestElapsedMs) : 0;
  const MAX_SAFE_TIMEOUT = 24 * 24 * 60 * 60 * 1000;
  return Math.max(0, Math.min(nextMonthStartAtIst - snapshotMs - elapsed, MAX_SAFE_TIMEOUT));
}

function localDateKey(value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw = String(value).trim();
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(parsed);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

function monthKey(value: unknown): string {
  return localDateKey(value).slice(0, 7);
}

function nextMonthStart(key: string): string {
  const [year, month] = key.split("-").map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;
}

function monthLabel(key: string): string {
  const [year, month] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(Date.UTC(year, month - 1, 1, 12)));
}

export function buildMonthlyTalentCreditHistory(
  lectureLogs: DailyFeedbackLectureLog[],
  feedbackHistory: DailyFeedbackRecord[],
  loop2History: DailyFeedbackLoop2Record[],
  studentCreatedAt: string,
  asOfDate: string,
): MonthlyTalentCreditRow[] {
  const currentMonth = monthKey(asOfDate);
  const firstMonth = monthKey(studentCreatedAt);
  const isValidMonthKey = (value: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
  if (!isValidMonthKey(currentMonth)) return [];

  const hasStudentCreationTimestamp =
    studentCreatedAt !== null &&
    studentCreatedAt !== undefined &&
    String(studentCreatedAt).trim().length > 0;
  // Preserve the existing fail-closed contract for a supplied but malformed
  // creation timestamp. Only a genuinely missing/empty timestamp receives the
  // canonical engine's no-lower-bound treatment.
  if (hasStudentCreationTimestamp && !isValidMonthKey(firstMonth)) return [];

  const allLogs = lectureLogs ?? [];
  const allFeedback = feedbackHistory ?? [];

  // A missing or malformed student creation timestamp must not suppress
  // credits that the unchanged canonical engine considers eligible. The
  // canonical engine treats an empty creation date as "no lower bound"; for
  // a non-empty malformed value it retains its legacy lexical comparison.
  // When the creation month cannot provide a safe display start, derive the
  // earliest month from event dates that pass that same creation-date gate.
  // Unbucketable/future-skewed dates are represented in the current snapshot
  // month, where the canonical engine remains the eligibility authority.
  let historyStartMonth = isValidMonthKey(firstMonth)
    ? (firstMonth > currentMonth ? currentMonth : firstMonth)
    : currentMonth;

  if (!isValidMonthKey(firstMonth)) {
    const studentCreatedDateKey = localDateKey(studentCreatedAt);
    const candidateMonths: string[] = [];
    const addCandidateMonth = (eventDate: unknown) => {
      const eventDateKey = localDateKey(eventDate);
      if (!eventDateKey) return;
      if (studentCreatedDateKey && eventDateKey < studentCreatedDateKey) return;
      const eventMonth = monthKey(eventDateKey);
      const displayMonth = isValidMonthKey(eventMonth) && eventMonth <= currentMonth
        ? eventMonth
        : currentMonth;
      candidateMonths.push(displayMonth);
    };

    for (const log of allLogs) {
      if (typeof log?.id === "string" && log.id.trim()) addCandidateMonth(log.log_date);
    }
    for (const row of loop2History ?? []) {
      if (!String(row?.id ?? "").trim()) continue;

      const dueDate = row.created_at ?? row.revision_checked_at ?? row.log_date;
      addCandidateMonth(dueDate);

      // A genuine Loop-2 response is attributed to its response month, not
      // necessarily its due month. When the student creation timestamp is
      // absent, the first display month must therefore consider both sides of
      // the event. Otherwise a malformed/legacy due date can force the history
      // to start at the current month and hide an earlier valid response month
      // that the unchanged canonical engine still counts.
      const createdAt = Date.parse(String(row.created_at ?? ""));
      const responseAt = row.revision_checked_at
        ? Date.parse(String(row.revision_checked_at))
        : NaN;
      const response = String(row.student_response ?? "").trim().toUpperCase();
      const genuineResponse =
        response === "NOT DISCUSSED" ||
        (response === "DISCUSSED" && !Number.isNaN(createdAt) && !Number.isNaN(responseAt) && responseAt - createdAt > 1000);
      const dueDateKey = localDateKey(dueDate);
      if (genuineResponse && dueDateKey) {
        const rawResponseDate = localDateKey(row.revision_checked_at ?? row.created_at ?? row.log_date);
        const rawResponseMonth = monthKey(rawResponseDate);
        const displayResponseDate = rawResponseDate && isValidMonthKey(rawResponseMonth) &&
          rawResponseDate <= asOfDate && rawResponseDate >= dueDateKey
          ? rawResponseDate
          : asOfDate;
        addCandidateMonth(displayResponseDate);
      }
    }
    if (candidateMonths.length > 0) {
      historyStartMonth = candidateMonths.reduce(
        (earliest, candidate) => candidate < earliest ? candidate : earliest,
        currentMonth,
      );
    }
  }
  const rows: MonthlyTalentCreditRow[] = [];
  const [startYear, startMonth] = historyStartMonth.split("-").map(Number);
  const [endYear, endMonth] = currentMonth.split("-").map(Number);
  let year = startYear;
  let month = startMonth;

  while (year < endYear || (year === endYear && month <= endMonth)) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    const monthEnd = key === currentMonth ? asOfDate : nextMonthStart(key);
    const monthLogs = allLogs.filter((log) => {
      const logDate = localDateKey(log.log_date);
      const logMonth = monthKey(logDate);
      // Preserve the canonical engine's earned-credit behaviour for a visible
      // lesson row whose device-entered date is ahead of the DB snapshot. Such
      // a row cannot be assigned to a future month that is not yet in history,
      // so attribute it to the current snapshot month; it remains unpenalised.
      // The canonical engine deliberately preserves a permissive legacy
      // dateKey fallback for malformed strings. If that fallback still makes
      // an event credit-eligible, do not silently drop it because it cannot
      // be assigned to a valid calendar month. Keep such rows in the current
      // snapshot month and let the unchanged canonical engine decide whether
      // they earn or lose credits.
      return logMonth === key || (
        key === currentMonth &&
        (logDate > asOfDate || !isValidMonthKey(logMonth))
      );
    });
    const monthLogIds = new Set(monthLogs.map((log) => String(log?.id ?? "")).filter(Boolean));
    const monthFeedback = allFeedback.filter((feedback) => monthLogIds.has(String(feedback?.daily_log_uuid ?? "")));

    // Keep the existing canonical Loop-1 accounting unchanged: feedback and
    // missed-feedback eligibility remain attached to the delivered lesson log's
    // month. This is a read-only monthly partition, not a new credit rule.
    const loop1Summary = calculateDailyFeedbackCreditSummaryFromLogs(
      monthLogs,
      monthFeedback,
      monthEnd,
      { studentCreatedAt },
    );

    const monthLoop2: DailyFeedbackLoop2Record[] = [];
    for (const source of loop2History ?? []) {
      // Row existence is established by the RPC's single MVCC statement
      // snapshot, not by nullable business timestamps. Preserve the canonical
      // due-date fallback exactly: created_at ?? revision_checked_at ?? log_date.
      const createdDate = localDateKey(source.created_at ?? source.revision_checked_at ?? source.log_date);
      if (!createdDate) continue;
      const rawDueMonth = monthKey(createdDate);
      // Invalid month keys cannot form a historical bucket. Preserve the
      // canonical engine's permissive date-string behaviour by evaluating
      // these rows in the current snapshot month instead of dropping them.
      const dueMonthForDisplay = isValidMonthKey(rawDueMonth) ? rawDueMonth : currentMonth;
      const responseAt = source.revision_checked_at ? Date.parse(String(source.revision_checked_at)) : NaN;
      const createdAt = Date.parse(String(source.created_at ?? ""));
      const response = String(source.student_response ?? "").trim().toUpperCase();
      const genuineResponse =
        response === "NOT DISCUSSED" ||
        (response === "DISCUSSED" && !Number.isNaN(createdAt) && !Number.isNaN(responseAt) && responseAt - createdAt > 1000);
      // Pending rows with a due date after the snapshot are not yet eligible
      // for a missed-response penalty. Genuine responses are different: the
      // canonical lifetime engine counts them even when a client clock placed
      // their due/response timestamp in the future, so retain them in this
      // snapshot and attribute their response to the current month below.
      if (!genuineResponse && (key === currentMonth ? createdDate > asOfDate : createdDate >= monthEnd)) continue;
      if (genuineResponse && key !== currentMonth && createdDate >= monthEnd) continue;
      const rawResponseDate = localDateKey(source.revision_checked_at ?? source.created_at ?? source.log_date);
      // The canonical lifetime engine counts a genuine response even when a
      // client-supplied revision timestamp is ahead of the DB snapshot. Keep
      // monthly and lifetime totals aligned by capping that attribution at the
      // snapshot day (the DB snapshot remains the reporting boundary).
      const rawResponseMonth = monthKey(rawResponseDate);
      const responseDate = rawResponseDate && isValidMonthKey(rawResponseMonth) && rawResponseDate <= asOfDate && rawResponseDate >= createdDate
        ? rawResponseDate
        : asOfDate;
      const responseEventAt = Number.isNaN(responseAt) ? createdAt : responseAt;
      // The RPC's MVCC snapshot establishes row visibility. Business timestamps
      // are used only for canonical month attribution, never as read watermarks.
      const responseDateWithinSnapshot = !!responseDate && responseDate <= asOfDate;
      const respondedInLedger = genuineResponse && (
        !Number.isNaN(responseEventAt) || responseDateWithinSnapshot
      );

      if (respondedInLedger) {
        // Successful Loop-2 responses are counted only in their response month;
        // they are never also charged as an unresolved item in the due month.
        if (responseDate && monthKey(responseDate) === key && (responseDate < monthEnd || (key === currentMonth && responseDate <= asOfDate))) monthLoop2.push(source);
      } else {
        const originalStatus = String(source.status ?? "").trim().toUpperCase();
        const pendingAtSnapshot = originalStatus === "PENDING";
        if (pendingAtSnapshot && dueMonthForDisplay === key) {
          // A row visible as PENDING in the single-statement snapshot remains
          // pending for this report; the RPC snapshot prevents later updates
          // from leaking into this read.
          monthLoop2.push({
            ...source,
            // Preserve the canonical due-date fallback before clearing the
            // response marker so the pending penalty remains correctly dated.
            created_at: source.created_at ?? source.revision_checked_at ?? source.log_date,
            status: "PENDING",
            student_response: null,
            revision_checked_at: null,
          });
        }
      }
    }

    const loop2Summary = calculateDailyFeedbackCreditSummaryFromLogs(
      [],
      [],
      monthEnd,
      { studentCreatedAt, loop2History: monthLoop2 },
    );

    const loop1Earned = loop1Summary.earnedLoop1Credits;
    const loop1Lost = loop1Summary.lostLoop1Credits;
    const loop2Earned = loop2Summary.earnedLoop2Credits;
    const loop2Lost = loop2Summary.lostLoop2Credits;
    const earnedCredits = loop1Earned + loop2Earned;
    const lostCredits = loop1Lost + loop2Lost;

    rows.push({
      monthKey: key,
      monthLabel: monthLabel(key),
      earnedCredits,
      lostCredits,
      netCredits: earnedCredits - lostCredits,
      loop1Earned,
      loop1Lost,
      loop2Earned,
      loop2Lost,
    });

    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  return rows.reverse();
}
