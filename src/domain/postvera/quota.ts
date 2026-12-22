import type { PackagePeriodRecord, PostveraState, QuotaLedgerRecord } from "./types";

export interface QuotaSummary {
  total: number;
  reserved: number;
  consumed: number;
  released: number;
  overrides: number;
  used: number;
  remaining: number;
  overQuota: boolean;
}

/**
 * One master content counts once, regardless of platform count.
 * Reserve on schedule, consume on first successful publish, release only
 * when every publication is cancelled. Retry never adds quota.
 */
export function quotaSummary(
  period: PackagePeriodRecord,
  ledger: readonly QuotaLedgerRecord[],
): QuotaSummary {
  const entries = ledger.filter((entry) => entry.packagePeriodId === period.id);
  const sum = (type: QuotaLedgerRecord["type"]) =>
    entries.filter((entry) => entry.type === type).reduce((total, entry) => total + entry.amount, 0);
  const reserved = sum("reserve");
  const consumed = sum("consume");
  const released = sum("release");
  const overrides = sum("override");
  // Consume converts a reservation; it does not double-count.
  const effectiveUsed = Math.max(0, reserved - released);
  return {
    total: period.quotaTotal,
    reserved,
    consumed,
    released,
    overrides,
    used: effectiveUsed,
    remaining: period.quotaTotal + overrides - effectiveUsed,
    overQuota: effectiveUsed > period.quotaTotal + overrides,
  };
}

export function currentPackagePeriod(
  state: PostveraState,
  workspaceId: string,
  at = new Date(),
): PackagePeriodRecord | undefined {
  return state.packagePeriods.find(
    (period) =>
      period.workspaceId === workspaceId && new Date(period.startsAt) <= at && new Date(period.endsAt) >= at,
  );
}

export function hasQuotaEntry(
  state: PostveraState,
  contentId: string,
  type: QuotaLedgerRecord["type"],
): boolean {
  return state.quotaLedger.some((entry) => entry.contentId === contentId && entry.type === type);
}
