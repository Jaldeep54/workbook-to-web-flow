import { Schema, model } from "mongoose";

import { ISO_DATE_MATCH, schemaOptions, uuidId } from "./base.js";

/**
 * A manual correction to label stock.
 *
 * Stock is never stored: it is received − used (see services/label-stock.service.ts).
 * "Editing" a stock figure therefore records the difference between what the
 * system calculated and what was counted, and that difference joins the sum.
 * `shop_id` is null for a correction to the shared Pahel stock.
 */
export interface IStockAdjustment {
  _id: string;
  shop_id: string | null;
  label_product_id: string;
  /** new_stock − previous_stock; what this row adds to the calculated stock. */
  delta: number;
  previous_stock: number;
  new_stock: number;
  reason: string | null;
  adjusted_date: string;
  adjusted_by: string | null;
  created_at?: Date;
  updated_at?: Date;
}

const stockAdjustmentSchema = new Schema<IStockAdjustment>(
  {
    _id: uuidId,
    shop_id: { type: String, ref: "Shop", default: null },
    label_product_id: { type: String, ref: "LabelProduct", required: true },
    delta: { type: Number, required: true },
    previous_stock: { type: Number, required: true },
    new_stock: { type: Number, required: true },
    reason: { type: String, default: null, maxlength: 200, trim: true },
    adjusted_date: { type: String, required: true, match: ISO_DATE_MATCH },
    adjusted_by: { type: String, default: null },
  },
  schemaOptions(),
);

stockAdjustmentSchema.index({ shop_id: 1, label_product_id: 1 });

export const StockAdjustment = model<IStockAdjustment>(
  "StockAdjustment",
  stockAdjustmentSchema,
  "stock_adjustments",
);
