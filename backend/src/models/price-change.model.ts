import { Schema, model } from "mongoose";

import { ISO_DATE_MATCH, schemaOptions, uuidId } from "./base.js";

/**
 * The price log shown under Rates & settings: every time a rate is changed one
 * row records what it changed from and to, and the date it takes effect.
 *
 * It is also the source of truth for *historical* prices. Products and labels
 * only hold their current rate; to cost a delivery or reprint a bill for an
 * earlier date, `services/price-history.service.ts` replays this log and picks
 * the rate that was in force on that date.
 */
export const PRODUCT_RATE_FIELDS = [
  "selling_price",
  "direct_selling_price",
  "production_cost",
  "packaging_cost",
] as const;
export const LABEL_RATE_FIELDS = ["labels_per_sheet", "sheet_cost"] as const;

export type PriceChangeTarget = "product" | "label";

export interface IPriceChange {
  _id: string;
  target_type: PriceChangeTarget;
  target_id: string;
  /** The product/label's name when the change was made, so the log survives a rename. */
  target_name: string;
  field: string;
  old_value: number;
  new_value: number;
  /** First day the new rate applies to. */
  effective_date: string;
  changed_by: string | null;
  created_at?: Date;
  updated_at?: Date;
}

const priceChangeSchema = new Schema<IPriceChange>(
  {
    _id: uuidId,
    target_type: { type: String, enum: ["product", "label"], required: true },
    target_id: { type: String, required: true },
    target_name: { type: String, required: true },
    field: { type: String, required: true },
    old_value: { type: Number, required: true },
    new_value: { type: Number, required: true },
    effective_date: { type: String, required: true, match: ISO_DATE_MATCH },
    changed_by: { type: String, default: null },
  },
  schemaOptions(),
);

priceChangeSchema.index({ target_id: 1, field: 1, effective_date: 1 });
priceChangeSchema.index({ effective_date: -1, created_at: -1 });

export const PriceChange = model<IPriceChange>("PriceChange", priceChangeSchema, "price_changes");
