import { Schema, model } from "mongoose";

import { ISO_DATE_MATCH, schemaOptions, uuidId } from "./base.js";

/**
 * Optimized delivery routes.
 *
 * A route plan is a frozen, ordered list of stops (one per order) that starts
 * at the godown. It is shared with the driver through an unguessable `token`
 * link — the driver has no account, so the token *is* the credential.
 *
 * Whether a stop is delivered is deliberately NOT stored here: it is read from
 * the order itself (`order.status`), the one source of truth the Delivery sheet,
 * Deliveries and Payments already use. A stop completed from the driver's
 * phone, from the Delivery sheet or from Field Operations therefore shows up
 * everywhere at once. Only when/who-by metadata for the driver tap lives here.
 */
export interface IGodown {
  name: string;
  latitude: number;
  longitude: number;
}

export interface IRouteStop {
  _id: string;
  sequence: number;
  order_id: string;
  shop_id: string;
  order_no: number;
  shop_name: string;
  label_name: string | null;
  address: string | null;
  mobile: string | null;
  latitude: number;
  longitude: number;
  total_qty: number;
  /** Straight-line km from the previous stop (the godown for stop 1). */
  distance_from_previous_km: number;
  /** Drive minutes from the previous stop; null when only straight-line data was available. */
  duration_from_previous_min: number | null;
  /** Set when the driver taps OK on the shared link. */
  completed_at: Date | null;
}

export const ROUTE_PLAN_STATUSES = ["Active", "Closed"] as const;
export type RoutePlanStatus = (typeof ROUTE_PLAN_STATUSES)[number];

export interface IRoutePlan {
  _id: string;
  /** Unguessable secret in the shared link. */
  token: string;
  name: string;
  /** The delivery-sheet date the plan was generated for. */
  plan_date: string;
  driver_name: string | null;
  driver_phone: string | null;
  godown: IGodown;
  stops: IRouteStop[];
  total_distance_km: number;
  /** Total drive minutes; null for plans made on straight-line distance. */
  total_duration_min: number | null;
  /** What the route was optimised on: real roads (Google) or the straight line. */
  distance_source: "road" | "straight";
  /** "Closed" plans stay visible to the office but the link stops working. */
  status: RoutePlanStatus;
  expires_at: Date;
  created_by: string | null;
  created_by_user_id: string | null;
  created_at?: Date;
  updated_at?: Date;
}

const godownSchema = new Schema<IGodown>(
  {
    name: { type: String, default: "Godown", trim: true, maxlength: 120 },
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
  },
  { _id: false },
);

const stopSchema = new Schema<IRouteStop>(
  {
    _id: uuidId,
    sequence: { type: Number, required: true, min: 1 },
    order_id: { type: String, ref: "Order", required: true },
    shop_id: { type: String, ref: "Shop", required: true },
    order_no: { type: Number, required: true },
    shop_name: { type: String, required: true },
    label_name: { type: String, default: null },
    address: { type: String, default: null },
    mobile: { type: String, default: null },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    total_qty: { type: Number, default: 0 },
    distance_from_previous_km: { type: Number, default: 0 },
    duration_from_previous_min: { type: Number, default: null },
    completed_at: { type: Date, default: null },
  },
  { _id: false },
);

const routePlanSchema = new Schema<IRoutePlan>(
  {
    _id: uuidId,
    token: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    plan_date: { type: String, required: true, match: ISO_DATE_MATCH },
    driver_name: { type: String, default: null, trim: true, maxlength: 80 },
    driver_phone: { type: String, default: null, trim: true, maxlength: 20 },
    godown: { type: godownSchema, required: true },
    stops: { type: [stopSchema], default: [] },
    total_distance_km: { type: Number, default: 0 },
    total_duration_min: { type: Number, default: null },
    distance_source: { type: String, enum: ["road", "straight"], default: "straight" },
    status: { type: String, enum: ROUTE_PLAN_STATUSES, default: "Active" },
    expires_at: { type: Date, required: true },
    created_by: { type: String, default: null },
    created_by_user_id: { type: String, ref: "User", default: null },
  },
  schemaOptions(),
);

routePlanSchema.index({ plan_date: -1, created_at: -1 });

export const RoutePlan = model<IRoutePlan>("RoutePlan", routePlanSchema, "route_plans");

/**
 * Small key/value store for business settings that are edited in the UI rather
 * than deployed — today just the godown's location, the start of every route.
 */
export interface IAppSetting {
  _id: string;
  key: string;
  value: unknown;
  created_at?: Date;
  updated_at?: Date;
}

const appSettingSchema = new Schema<IAppSetting>(
  {
    _id: uuidId,
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed, default: null },
  },
  schemaOptions(),
);

export const AppSetting = model<IAppSetting>("AppSetting", appSettingSchema, "app_settings");
