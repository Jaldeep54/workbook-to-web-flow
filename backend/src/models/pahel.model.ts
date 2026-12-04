import { Schema, model } from "mongoose";

import { ISO_DATE_MATCH, schemaOptions, uuidId } from "./base.js";
import type { LabelLine } from "./order.model.js";

/**
 * Pahel labels received into the shared Pahel stock.
 *
 * Shops sold under the Pahel brand do not hold labels of their own: every
 * order they place draws down one common pool per label. This is the "in" side
 * of that pool (the "out" side is derived from those shops' orders, see
 * services/label-stock.service.ts), so there is never a stored balance to drift.
 */
export interface IPahelReceipt {
  _id: string;
  received_date: string;
  notes: string | null;
  total_labels: number;
  lines: LabelLine[];
  created_at?: Date;
  updated_at?: Date;
}

const lineSchema = new Schema<LabelLine>(
  {
    label_product_id: { type: String, ref: "LabelProduct", required: true },
    sheets: { type: Number, default: 0, min: 0 },
    /** Labels received = sheets x labels_per_sheet, frozen when recorded. */
    products: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const pahelReceiptSchema = new Schema<IPahelReceipt>(
  {
    _id: uuidId,
    received_date: { type: String, required: true, match: ISO_DATE_MATCH },
    notes: { type: String, default: null, maxlength: 300 },
    total_labels: { type: Number, default: 0, min: 0 },
    lines: { type: [lineSchema], default: [] },
  },
  schemaOptions(),
);

pahelReceiptSchema.index({ received_date: -1 });

export const PahelReceipt = model<IPahelReceipt>(
  "PahelReceipt",
  pahelReceiptSchema,
  "pahel_label_receipts",
);
