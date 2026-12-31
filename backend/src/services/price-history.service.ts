import {
  LABEL_RATE_FIELDS,
  PRODUCT_RATE_FIELDS,
  PriceChange,
  type IPriceChange,
  type PriceChangeTarget,
} from "../models/price-change.model.js";
import { round4, todayIso } from "../utils/date.js";

/**
 * Price log + "which rate applied on this date?".
 *
 * Products and labels only store their *current* rate. Every edit writes one
 * PriceChange row per rate that actually moved (old → new, effective from a
 * date). Replaying those rows answers historical questions, so a delivery or a
 * reprinted bill for an earlier date keeps the price that was in force then.
 */
type ChangeLike = Pick<IPriceChange, "old_value" | "new_value" | "effective_date" | "created_at">;

const chronological = (a: ChangeLike, b: ChangeLike) =>
  a.effective_date === b.effective_date
    ? (a.created_at?.getTime() ?? 0) - (b.created_at?.getTime() ?? 0)
    : a.effective_date < b.effective_date
      ? -1
      : 1;

/**
 * The rate in force on `date`, given the log for one field of one product/label
 * and the rate it holds now. With no log the current rate has always applied.
 */
export function valueAsOf(current: number, changes: ChangeLike[], date: string): number {
  if (changes.length === 0) return current;
  const ordered = [...changes].sort(chronological);
  let applied: ChangeLike | null = null;
  for (const change of ordered) {
    if (change.effective_date <= date) applied = change;
  }
  // Before the first recorded change, the rate was whatever that change replaced.
  return applied ? applied.new_value : ordered[0].old_value;
}

export type ChangeIndex = Map<string, IPriceChange[]>;

const keyFor = (targetId: string, field: string) => `${targetId}:${field}`;

/** The log for the given products/labels, indexed by target + field. */
export async function loadChangeIndex(
  targetType: PriceChangeTarget,
  targetIds: string[],
): Promise<ChangeIndex> {
  const index: ChangeIndex = new Map();
  if (targetIds.length === 0) return index;
  const rows = await PriceChange.find({ target_type: targetType, target_id: { $in: targetIds } }).lean();
  for (const row of rows) {
    const key = keyFor(row.target_id, row.field);
    index.set(key, [...(index.get(key) ?? []), row]);
  }
  return index;
}

/** `current` rate of `field` for a product/label, as it stood on `date`. */
export function rateAsOf(
  index: ChangeIndex,
  targetId: string,
  field: string,
  current: number,
  date: string | null | undefined,
): number {
  if (!date) return current;
  return valueAsOf(current, index.get(keyFor(targetId, field)) ?? [], date);
}

export type RateEdit = {
  targetType: PriceChangeTarget;
  targetId: string;
  targetName: string;
  /** Rates before and after the edit. */
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  effectiveDate?: string;
  changedBy?: string | null;
};

/** Writes a log row for every tracked rate that really changed; returns how many. */
export async function recordRateChanges(edit: RateEdit): Promise<number> {
  const fields: readonly string[] =
    edit.targetType === "product" ? PRODUCT_RATE_FIELDS : LABEL_RATE_FIELDS;
  const effective = edit.effectiveDate ?? todayIso();

  const rows = fields
    .filter((field) => edit.after[field] !== undefined)
    .map((field) => ({
      field,
      old_value: round4(Number(edit.before[field]) || 0),
      new_value: round4(Number(edit.after[field]) || 0),
    }))
    .filter((r) => r.old_value !== r.new_value)
    .map((r) => ({
      target_type: edit.targetType,
      target_id: edit.targetId,
      target_name: edit.targetName,
      effective_date: effective,
      changed_by: edit.changedBy ?? null,
      ...r,
    }));

  if (rows.length) await PriceChange.insertMany(rows);
  return rows.length;
}
