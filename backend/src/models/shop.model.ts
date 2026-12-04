import { Schema, model } from "mongoose";

import { ISO_DATE_MATCH, schemaOptions, uuidId } from "./base.js";

/**
 * Shop areas are a normalized lookup (not free text on the shop) so every
 * module filters by the same value. `name_key` is the lowercased, trimmed name
 * with a unique index — the MongoDB equivalent of the old
 * `UNIQUE (lower(btrim(name)))` index that stopped "Varachha", "varachha " and
 * "VARACHHA" becoming three areas.
 */
export interface IShopArea {
  _id: string;
  name: string;
  name_key: string;
  created_at?: Date;
  updated_at?: Date;
}

const shopAreaSchema = new Schema<IShopArea>(
  {
    _id: uuidId,
    name: { type: String, required: true, trim: true, maxlength: 120 },
    name_key: { type: String, required: true, unique: true },
  },
  schemaOptions(),
);

shopAreaSchema.index({ name: 1 });

shopAreaSchema.pre("validate", function assignNameKey(next) {
  if (this.name) this.name_key = this.name.trim().toLowerCase();
  next();
});

export const ShopArea = model<IShopArea>("ShopArea", shopAreaSchema, "shop_areas");

export interface IShop {
  _id: string;
  code: string;
  folder_name: string | null;
  shop_name: string;
  label_name: string | null;
  /**
   * Sold under the Pahel brand. Such a shop's label name is always "Pahel" and
   * its orders draw down the shared Pahel label stock instead of a per-shop one.
   */
  is_pahel: boolean;
  /** Name printed on invoices/challans; falls back to shop_name when unset. */
  bill_name: string | null;
  design_type: number;
  area_id: string | null;
  /** Storage key of the shop photo (see services/file.service.ts). */
  image_path: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  mobile: string | null;
  /**
   * Display name of the person who handles this shop. Denormalized from
   * `handled_by_user_id` on every write so historical rows keep reading
   * correctly after that user is deactivated or renamed — and so shops
   * imported from the workbook, which have a name but no account, still work.
   */
  handled_by: string | null;
  /** The user account behind `handled_by`, when the handler has one. */
  handled_by_user_id: string | null;
  /** Display name of the shop's salesperson, denormalized like `handled_by`. */
  salesperson: string | null;
  /** The salesperson account behind `salesperson`. */
  salesperson_user_id: string | null;
  /**
   * Managers and salespersons granted access to this shop on top of its own
   * handler/salesperson ("Give Access" on their dashboards). A field user sees
   * a shop in Field Operations when they are its handler, its salesperson, or
   * listed here.
   */
  access_user_ids: string[];
  joined_on: string | null;
  is_active: boolean;
  created_at?: Date;
  updated_at?: Date;
}

const shopSchema = new Schema<IShop>(
  {
    _id: uuidId,
    code: { type: String, required: true, unique: true, trim: true },
    folder_name: { type: String, default: null, trim: true },
    shop_name: { type: String, required: true, trim: true, maxlength: 200 },
    label_name: { type: String, default: null, trim: true },
    is_pahel: { type: Boolean, default: false },
    bill_name: { type: String, default: null, trim: true },
    design_type: { type: Number, default: 1, min: 1 },
    area_id: { type: String, ref: "ShopArea", default: null },
    image_path: { type: String, default: null },
    address: { type: String, default: null, trim: true },
    latitude: { type: Number, default: null, min: -90, max: 90 },
    longitude: { type: Number, default: null, min: -180, max: 180 },
    mobile: { type: String, default: null, trim: true },
    handled_by: { type: String, default: null, trim: true },
    handled_by_user_id: { type: String, ref: "User", default: null },
    salesperson: { type: String, default: null, trim: true },
    salesperson_user_id: { type: String, ref: "User", default: null },
    access_user_ids: { type: [String], ref: "User", default: [] },
    joined_on: { type: String, default: null, match: ISO_DATE_MATCH },
    is_active: { type: Boolean, default: true },
  },
  schemaOptions(),
);

/** The label name of a Pahel shop is not a choice. */
export const PAHEL_LABEL_NAME = "Pahel";

shopSchema.pre("validate", function applyPahelLabel(next) {
  if (this.is_pahel) this.label_name = PAHEL_LABEL_NAME;
  next();
});

shopSchema.index({ is_active: 1, shop_name: 1 });
shopSchema.index({ area_id: 1 });
shopSchema.index({ shop_name: 1 });
shopSchema.index({ latitude: 1, longitude: 1 });
shopSchema.index({ handled_by_user_id: 1 });
shopSchema.index({ salesperson_user_id: 1 });
shopSchema.index({ access_user_ids: 1 });

export const Shop = model<IShop>("Shop", shopSchema, "shops");

/** Which products a shop works with — the definition of an "active product". */
export interface IShopProduct {
  _id: string;
  shop_id: string;
  product_id: string;
  created_at?: Date;
  updated_at?: Date;
}

const shopProductSchema = new Schema<IShopProduct>(
  {
    _id: uuidId,
    shop_id: { type: String, ref: "Shop", required: true },
    product_id: { type: String, ref: "Product", required: true },
  },
  schemaOptions(),
);

shopProductSchema.index({ shop_id: 1, product_id: 1 }, { unique: true });
shopProductSchema.index({ product_id: 1 });

export const ShopProduct = model<IShopProduct>("ShopProduct", shopProductSchema, "shop_products");
