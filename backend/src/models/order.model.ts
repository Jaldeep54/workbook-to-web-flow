import { Schema, model } from "mongoose";

import { monthKey, round2 } from "../utils/date.js";
import { ISO_DATE_MATCH, schemaOptions, uuidId } from "./base.js";

/**
 * Orders, deliveries and label orders each embed their line items.
 *
 * In Postgres these were separate child tables joined on every read; in
 * MongoDB the lines are only ever read, written and deleted together with
 * their parent (there is no "list all order lines" screen), so embedding is
 * both the natural document boundary and one round trip instead of a join.
 * Reports that need per-product totals `$unwind` them in an aggregation, which
 * the indexes on `order_lines.product_id` support.
 *
 * `month` mirrors the old generated column: the first day of the parent
 * date's month, maintained by the pre-validate hooks below so no caller can
 * forget it.
 */
export const ORDER_STATUSES = ["Pending", "Delivered", "Cancelled"] as const;
export const DELIVERY_STATUSES = ["Pending", "Delivered", "Cancelled"] as const;
export const PAYMENT_STATUSES = ["Pending", "Received", "Partial"] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type ProductLine = { product_id: string; qty: number };
export type LabelLine = { label_product_id: string; sheets: number; products: number };

export interface IOrder {
  _id: string;
  shop_id: string;
  order_no: number;
  order_date: string | null;
  delivery_date: string | null;
  month: string | null;
  status: OrderStatus;
  total_qty: number;
  notes: string | null;
  order_lines: ProductLine[];
  /** Who recorded the order — "Orders Taken" on the field dashboards. */
  taken_by: string | null;
  taken_by_user_id: string | null;
  created_at?: Date;
  updated_at?: Date;
}

const productLineSchema = new Schema<ProductLine>(
  {
    product_id: { type: String, ref: "Product", required: true },
    qty: { type: Number, required: true, min: 0, default: 0 },
  },
  { _id: false },
);

const orderSchema = new Schema<IOrder>(
  {
    _id: uuidId,
    shop_id: { type: String, ref: "Shop", required: true },
    order_no: { type: Number, required: true, min: 1 },
    order_date: { type: String, default: null, match: ISO_DATE_MATCH },
    delivery_date: { type: String, default: null, match: ISO_DATE_MATCH },
    month: { type: String, default: null, match: ISO_DATE_MATCH },
    status: { type: String, enum: ORDER_STATUSES, default: "Pending" },
    total_qty: { type: Number, default: 0, min: 0 },
    notes: { type: String, default: null, maxlength: 500 },
    order_lines: { type: [productLineSchema], default: [] },
    taken_by: { type: String, default: null, trim: true },
    taken_by_user_id: { type: String, ref: "User", default: null },
  },
  schemaOptions(),
);

orderSchema.index({ taken_by_user_id: 1, order_date: -1 });
orderSchema.index({ shop_id: 1, order_no: 1 }, { unique: true });
orderSchema.index({ month: 1, order_date: -1 });
orderSchema.index({ delivery_date: 1 });
orderSchema.index({ shop_id: 1, order_date: -1 });
orderSchema.index({ status: 1 });
orderSchema.index({ "order_lines.product_id": 1 });

orderSchema.pre("validate", function assignMonth(next) {
  this.month = monthKey(this.order_date);
  next();
});

export const Order = model<IOrder>("Order", orderSchema, "orders");

export interface IDelivery {
  _id: string;
  shop_id: string;
  /** One delivery per order, enforced by the unique index. */
  order_id: string;
  delivery_date: string | null;
  month: string | null;
  status: DeliveryStatus;
  total_qty: number;
  total_sales: number;
  labelling_cost: number;
  packaging_cost: number;
  production_cost: number;
  total_fixed_cost: number;
  profit: number;
  delivery_lines: ProductLine[];
  /** Who marked the order delivered — "Deliveries Done" on the Manager Dashboard. */
  delivered_by: string | null;
  delivered_by_user_id: string | null;
  created_at?: Date;
  updated_at?: Date;
}

const deliverySchema = new Schema<IDelivery>(
  {
    _id: uuidId,
    shop_id: { type: String, ref: "Shop", required: true },
    order_id: { type: String, ref: "Order", required: true, unique: true },
    delivery_date: { type: String, default: null, match: ISO_DATE_MATCH },
    month: { type: String, default: null, match: ISO_DATE_MATCH },
    status: { type: String, enum: DELIVERY_STATUSES, default: "Delivered" },
    total_qty: { type: Number, default: 0, min: 0 },
    total_sales: { type: Number, default: 0 },
    labelling_cost: { type: Number, default: 0 },
    packaging_cost: { type: Number, default: 0 },
    production_cost: { type: Number, default: 0 },
    total_fixed_cost: { type: Number, default: 0 },
    profit: { type: Number, default: 0 },
    delivery_lines: { type: [productLineSchema], default: [] },
    delivered_by: { type: String, default: null, trim: true },
    delivered_by_user_id: { type: String, ref: "User", default: null },
  },
  schemaOptions(),
);

deliverySchema.index({ delivered_by_user_id: 1, delivery_date: -1 });

deliverySchema.index({ month: 1, delivery_date: -1 });
deliverySchema.index({ shop_id: 1, delivery_date: -1 });
deliverySchema.index({ delivery_date: 1 });

deliverySchema.pre("validate", function assignMonth(next) {
  this.month = monthKey(this.delivery_date);
  next();
});

export const Delivery = model<IDelivery>("Delivery", deliverySchema, "deliveries");

export interface IPayment {
  _id: string;
  shop_id: string;
  order_id: string;
  payment_date: string | null;
  month: string | null;
  status: PaymentStatus;
  collected_by: string | null;
  /** The user account behind `collected_by`, when the collector has one. */
  collected_by_user_id: string | null;
  /** When the money actually arrived, distinct from payment_date. */
  collected_date: string | null;
  /** When the shop has promised to pay — a plan, set before any money arrives. */
  expected_collection_date: string | null;
  /** What the delivery is worth — the full bill for this order. */
  amount: number;
  /**
   * How much of `amount` the shopkeeper has actually handed over. This may
   * exceed the bill when a shop pays more than the exact amount due.
   */
  amount_received: number;
  /**
   * Discount allowed on this bill (e.g. bill 6000, received 5500, discount 500
   * settles it in full). Not cash, so it never counts as money received, but it
   * is deducted from the profit of the month the order was delivered.
   */
  discount: number;
  /**
   * Money Change: the extra cash handed over beyond the bill, i.e.
   * `max(0, amount_received − amount)` — bill 570, received 590 → 20. Always
   * derived from the two figures above; stored so reports can read it directly.
   */
  money_change_applied: number;
  created_at?: Date;
  updated_at?: Date;
}

/** The bill less any discount — what the shop actually has to pay. Never negative. */
export function payableFor(amount: number, discount = 0): number {
  return round2(Math.max(0, (Number(amount) || 0) - (Number(discount) || 0)));
}

/** Extra cash paid beyond what was payable — never negative. */
export function moneyChangeFor(amount: number, amountReceived: number, discount = 0): number {
  return round2(Math.max(0, (Number(amountReceived) || 0) - payableFor(amount, discount)));
}

/** What the shop still owes on the bill after cash and discount — never negative. */
export function balanceFor(amount: number, amountReceived: number, discount = 0): number {
  return round2(Math.max(0, payableFor(amount, discount) - (Number(amountReceived) || 0)));
}

/**
 * A payment's status is derived from the cash received and the discount, never
 * chosen independently: cash + discount covering the bill settles it in full.
 */
export function derivePaymentStatus(
  amount: number,
  amountReceived: number,
  discount = 0,
): PaymentStatus {
  const due = Number(amount) || 0;
  const paid = Number(amountReceived) || 0;
  const credit = Number(discount) || 0;
  if (paid + credit <= 0) return "Pending";
  if (paid + credit >= due) return "Received";
  return "Partial";
}

const paymentSchema = new Schema<IPayment>(
  {
    _id: uuidId,
    shop_id: { type: String, ref: "Shop", required: true },
    order_id: { type: String, ref: "Order", required: true, unique: true },
    payment_date: { type: String, default: null, match: ISO_DATE_MATCH },
    month: { type: String, default: null, match: ISO_DATE_MATCH },
    status: { type: String, enum: PAYMENT_STATUSES, default: "Pending" },
    collected_by: { type: String, default: null, maxlength: 80, trim: true },
    collected_by_user_id: { type: String, ref: "User", default: null },
    collected_date: { type: String, default: null, match: ISO_DATE_MATCH },
    expected_collection_date: { type: String, default: null, match: ISO_DATE_MATCH },
    amount: { type: Number, default: 0, min: 0 },
    amount_received: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    money_change_applied: { type: Number, default: 0, min: 0 },
  },
  schemaOptions(),
);

paymentSchema.index({ month: 1, payment_date: -1 });
paymentSchema.index({ shop_id: 1, payment_date: -1 });
paymentSchema.index({ status: 1 });
paymentSchema.index({ collected_by_user_id: 1 });

/** Keeps `status` and Money Change aligned with the bill and the cash received. */
paymentSchema.pre("validate", function syncStatus(next) {
  this.discount = Math.min(Number(this.discount) || 0, Number(this.amount) || 0);
  this.status = derivePaymentStatus(this.amount, this.amount_received, this.discount);
  this.money_change_applied = moneyChangeFor(this.amount, this.amount_received, this.discount);
  next();
});

paymentSchema.pre("validate", function assignMonth(next) {
  this.month = monthKey(this.payment_date);
  next();
});

export const Payment = model<IPayment>("Payment", paymentSchema, "payments");

export interface ILabelOrder {
  _id: string;
  shop_id: string;
  order_no: number;
  order_date: string | null;
  month: string | null;
  total_labels: number;
  label_order_lines: LabelLine[];
  created_at?: Date;
  updated_at?: Date;
}

const labelLineSchema = new Schema<LabelLine>(
  {
    label_product_id: { type: String, ref: "LabelProduct", required: true },
    sheets: { type: Number, default: 0, min: 0 },
    /** Labels produced = sheets x labels_per_sheet, frozen at order time. */
    products: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const labelOrderSchema = new Schema<ILabelOrder>(
  {
    _id: uuidId,
    shop_id: { type: String, ref: "Shop", required: true },
    order_no: { type: Number, required: true, min: 1 },
    order_date: { type: String, default: null, match: ISO_DATE_MATCH },
    month: { type: String, default: null, match: ISO_DATE_MATCH },
    total_labels: { type: Number, default: 0, min: 0 },
    label_order_lines: { type: [labelLineSchema], default: [] },
  },
  schemaOptions(),
);

labelOrderSchema.index({ shop_id: 1, order_no: 1 }, { unique: true });
labelOrderSchema.index({ month: 1, order_date: -1 });
labelOrderSchema.index({ shop_id: 1, order_date: -1 });
labelOrderSchema.index({ "label_order_lines.label_product_id": 1 });

labelOrderSchema.pre("validate", function assignMonth(next) {
  this.month = monthKey(this.order_date);
  next();
});

export const LabelOrder = model<ILabelOrder>("LabelOrder", labelOrderSchema, "label_orders");
