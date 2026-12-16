import Store from "@/models/Store";

/**
 * Resolves and validates a store belonging to the authenticated user.
 * Uses explicit storeId when provided; falls back to the active store otherwise.
 */
export async function resolveUserStore(
  userId: string,
  storeId?: string | null
) {
  const filter = storeId
    ? { _id: storeId, user: userId }
    : { user: userId, isActive: true };
  return Store.findOne(filter);
}

/** Parses a numeric or string monetary value safely, returning 0 on invalid input. */
export function parseMoney(value: unknown): number {
  const n = typeof value === "number" ? value : parseFloat(String(value ?? "0"));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Parses a signed number safely (used for margins/balances that can be negative). */
export function round2(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

/** Formats a non-negative money amount to 2-decimal string per repo convention. */
export function toMoneyString(value: unknown): string {
  return parseMoney(value).toFixed(2);
}

export interface DateWindow {
  from: Date | null;
  to: Date;
  label: string;
}

/** Builds a date range from preset `days` ('7','30','90','365','all') or explicit from/to YYYY-MM-DD params. */
export function parseDateWindow(searchParams: URLSearchParams): DateWindow {
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  const daysParam = searchParams.get("days") || "30";

  const now = new Date();
  const to = toParam ? new Date(`${toParam}T23:59:59.999`) : now;

  if (fromParam) {
    const parsedFrom = new Date(`${fromParam}T00:00:00.000`);
    if (!Number.isNaN(parsedFrom.getTime())) {
      return { from: parsedFrom, to, label: `${fromParam} a ${toParam || "hoy"}` };
    }
  }

  if (daysParam === "all") {
    return { from: null, to, label: "Todo el historial" };
  }

  const days = Math.max(1, Math.min(3650, parseInt(daysParam, 10) || 30));
  const from = new Date(to.getTime() - days * 86400000);
  from.setHours(0, 0, 0, 0);

  return { from, to, label: `Últimos ${days} días` };
}
