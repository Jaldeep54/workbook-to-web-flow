import { z } from "zod";

import { CASH_POSITION_PEOPLE, COST_TYPES } from "../models/finance.model.js";
import { ORDER_STATUSES, PAYMENT_STATUSES, DELIVERY_STATUSES } from "../models/order.model.js";
import { areaFilter, idString, isoDate, listQuery, monthString, shopFilter } from "./common.validator.js";

/* ------------------------------------------------------------------ shops */

export const shopBodySchema = z.object({
  code: z.string().trim().min(1, "Shop code is required").max(40),
  folder_name: z.string().trim().max(120).nullish(),
  shop_name: z.string().trim().min(1, "Shop name is required").max(200),
  label_name: z.string().trim().max(200).nullish(),
  bill_name: z.string().trim().max(200).nullish(),
  /** Sold under the Pahel brand — the API forces the label name to "Pahel". */
  is_pahel: z.boolean().default(false),
  design_type: z.coerce.number().int().min(1).max(99).default(1),
  /** Required: every area filter in the app depends on it. */
  area_id: idString.refine((v) => v.length > 0, "Shop area is required"),
  address: z.string().trim().max(500).nullish(),
  latitude: z.coerce.number().min(-90).max(90).nullish(),
  longitude: z.coerce.number().min(-180).max(180).nullish(),
  mobile: z.string().trim().max(30).nullish(),
  handled_by: z.string().trim().max(120).nullish(),
  /** When set, the API overwrites `handled_by` with that user's name. */
  handled_by_user_id: idString.nullish(),
  salesperson: z.string().trim().max(120).nullish(),
  /** When set, the API overwrites `salesperson` with that user's name. */
  salesperson_user_id: idString.nullish(),
  joined_on: isoDate.nullish(),
  is_active: z.boolean().default(true),
  /** Products the shop works with — at least one, as the UI requires. */
  product_ids: z.array(idString).min(1, "Select at least one product for this shop"),
});

export const shopUpdateSchema = shopBodySchema.partial().refine(
  (body) => Object.keys(body).length > 0,
  "Provide at least one field to update",
);

export const shopListQuery = listQuery.extend({
  areaId: areaFilter,
  isActive: z.enum(["true", "false"]).optional(),
});

export const shopAreaSchema = z.object({
  name: z.string().trim().min(1, "Area name cannot be empty").max(120),
});

/** How to resolve the shops still sitting in an area being deleted. */
export const shopAreaDeleteQuery = z.object({
  reassignTo: z.string().trim().min(1).optional(),
  force: z.enum(["true", "false"]).optional(),
});

/* --------------------------------------------------------------- catalogue */

export const productUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    short_name: z.string().trim().min(1).max(60).optional(),
    sort_order: z.coerce.number().int().min(0).optional(),
    selling_price: z.coerce.number().min(0).optional(),
    direct_selling_price: z.coerce.number().min(0).optional(),
    production_cost: z.coerce.number().min(0).optional(),
    packaging_cost: z.coerce.number().min(0).optional(),
    unit: z.string().trim().max(30).optional(),
    is_active: z.boolean().optional(),
    /** First day the changed rates apply (price log). Defaults to today. */
    effective_date: isoDate.optional(),
  })
  .refine(
    (body) => Object.keys(body).some((key) => key !== "effective_date"),
    "Provide at least one field to update",
  );

export const productCreateSchema = z.object({
  /** Generated from the name when left out. */
  key: z.string().trim().min(1).max(40).optional(),
  name: z.string().trim().min(1).max(120),
  short_name: z.string().trim().min(1).max(60),
  /** Placed after the last product when left out. */
  sort_order: z.coerce.number().int().min(0).optional(),
  selling_price: z.coerce.number().min(0).default(0),
  direct_selling_price: z.coerce.number().min(0).optional(),
  production_cost: z.coerce.number().min(0).default(0),
  packaging_cost: z.coerce.number().min(0).default(0),
  unit: z.string().trim().max(30).default(""),
  is_active: z.boolean().default(true),
  /**
   * The product's label, created with it so the new product shows up under
   * Label rates and in label stock like every other product.
   */
  label: z
    .object({
      labels_per_sheet: z.coerce.number().positive("Labels per sheet must be greater than zero"),
      sheet_cost: z.coerce.number().min(0),
    })
    .optional(),
  /** Make the product available to every existing shop. */
  assign_to_all_shops: z.boolean().default(false),
});

export const labelStockEditSchema = z.object({
  /** null edits the shared Pahel stock. */
  shop_id: idString.nullable(),
  label_product_id: idString,
  stock: z.coerce.number().finite().min(0, "Stock cannot be negative"),
  reason: z.string().trim().max(200).nullish(),
});

export const priceChangeListQuery = z.object({
  targetType: z.enum(["product", "label"]).optional(),
  targetId: idString.optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(300),
});

export const labelProductCreateSchema = z.object({
  key: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  short_name: z.string().trim().min(1).max(60),
  sort_order: z.coerce.number().int().min(0),
  product_id: idString,
  labels_per_sheet: z.coerce.number().positive("Labels per sheet must be greater than zero"),
  sheet_cost: z.coerce.number().min(0),
  low_stock_threshold: z.coerce.number().int().min(0).default(15),
  pahel_low_stock_threshold: z.coerce.number().int().min(0).default(0),
});

export const labelProductUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    short_name: z.string().trim().min(1).max(60).optional(),
    sort_order: z.coerce.number().int().min(0).optional(),
    product_id: idString.optional(),
    labels_per_sheet: z.coerce.number().positive().optional(),
    sheet_cost: z.coerce.number().min(0).optional(),
    low_stock_threshold: z.coerce.number().int().min(0).optional(),
    pahel_low_stock_threshold: z.coerce.number().int().min(0).optional(),
    /** First day the changed rates apply (price log). Defaults to today. */
    effective_date: isoDate.optional(),
  })
  .refine(
    (body) => Object.keys(body).some((key) => key !== "effective_date"),
    "Provide at least one field to update",
  );

/* ------------------------------------------------------------------ orders */

const orderLine = z.object({
  product_id: idString,
  qty: z.coerce.number().min(0, "Quantities cannot be negative"),
});

export const orderCreateSchema = z
  .object({
    shop_id: idString,
    order_date: isoDate,
    delivery_date: isoDate,
    notes: z.string().trim().max(500).nullish(),
    order_lines: z.array(orderLine).min(1, "Enter at least one product quantity"),
  })
  .refine((body) => body.delivery_date >= body.order_date, {
    message: "Delivery date cannot be before the order date",
    path: ["delivery_date"],
  })
  .refine((body) => body.order_lines.some((l) => l.qty > 0), {
    message: "Enter at least one product quantity",
    path: ["order_lines"],
  });

export const orderUpdateSchema = orderCreateSchema;

export const orderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  delivery_date: isoDate.optional(),
});

export const orderListQuery = listQuery.extend({
  month: monthString.optional(),
  shopId: shopFilter,
  areaId: areaFilter,
  date: isoDate.optional(),
  status: z.enum(ORDER_STATUSES).optional(),
  /** `?pending=true` lists orders that have no delivery yet. */
  pending: z.enum(["true", "false"]).optional(),
});

export const deliverySheetQuery = z.object({
  date: isoDate,
  areaId: areaFilter,
});

export const dueDatesQuery = z.object({
  financialYear: z.string().regex(/^\d{4}$/, "Expected a 4-digit financial year"),
});

/* -------------------------------------------------------------- deliveries */

export const deliveryCreateSchema = z.object({
  order_id: idString,
  delivery_date: isoDate,
  status: z.enum(DELIVERY_STATUSES).default("Delivered"),
});

export const deliveryUpdateSchema = z.object({
  status: z.enum(DELIVERY_STATUSES).optional(),
  delivery_date: isoDate.optional(),
});

export const monthListQuery = listQuery.extend({
  month: monthString.optional(),
  shopId: shopFilter,
  areaId: areaFilter,
});

/* ---------------------------------------------------------------- payments */

/** Adds the Payments screen's own filters to the shared month/shop/area query. */
export const paymentListQuery = monthListQuery.extend({
  status: z.enum(PAYMENT_STATUSES).optional(),
});

export const moneyChangeUpdateSchema = z
  .object({
    change_money: z.coerce.number().min(0).optional(),
    collection_date: isoDate.optional(),
    paid: z.boolean().optional(),
    paid_date: isoDate.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, "Provide at least one field to update");

export const paymentUpdateSchema = z
  .object({
    status: z.enum(PAYMENT_STATUSES).optional(),
    collected_by: z.string().trim().max(80).nullish(),
    /** When set, the API overwrites `collected_by` with that user's name. */
    collected_by_user_id: idString.nullish(),
    collected_date: isoDate.nullish(),
    expected_collection_date: isoDate.nullish(),
    amount: z.coerce.number().min(0).optional(),
    /** Running total of what the shop has actually handed over. */
    amount_received: z.coerce.number().finite().min(0).optional(),
    /** Discount allowed on the bill; counts towards settling it, but is not cash. */
    discount: z.coerce.number().finite().min(0).optional(),
    /** Per-bill credit that reduces the balance without changing cash received. */
    money_change_applied: z.coerce.number().finite().min(0).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, "Provide at least one field to update");

/* ------------------------------------------------------------ label orders */

const labelOrderLine = z.object({
  label_product_id: idString,
  sheets: z.coerce.number().min(0),
});

export const labelOrderCreateSchema = z.object({
  shop_id: idString,
  order_date: isoDate,
  lines: z.array(labelOrderLine).min(1, "Enter sheets for at least one label"),
});

/** "Place selected orders" from the suggestion screen — many shops at once. */
export const labelOrderBulkSchema = z.object({
  order_date: isoDate,
  orders: z
    .array(
      z.object({
        shop_id: idString,
        lines: z.array(labelOrderLine).min(1),
      }),
    )
    .min(1, "Select at least one shop"),
});

export const labelSuggestionQuery = z.object({
  historyMonths: z.coerce.number().int().min(1).max(24).optional(),
});

/* ------------------------------------------------------------------- costs */

export const costCreateSchema = z.object({
  cost_date: isoDate,
  cost_type: z.enum(COST_TYPES).or(z.string().trim().min(1).max(60)),
  amount: z.coerce.number().min(0),
  note: z.string().trim().max(500).nullish(),
});

export const costUpdateSchema = costCreateSchema.partial().refine(
  (body) => Object.keys(body).length > 0,
  "Provide at least one field to update",
);

/* --------------------------------------------------------- cash position */

export const investmentSchema = z.object({
  investment_date: isoDate,
  amount: z.coerce.number().min(0),
  done_by: z.enum(CASH_POSITION_PEOPLE),
});

export const payoutSchema = z.object({
  payout_date: isoDate,
  amount: z.coerce.number().min(0),
  done_by: z.enum(CASH_POSITION_PEOPLE),
});

/* --------------------------------------------------------------- dashboard */

export const dashboardQuery = z.object({
  month: monthString.optional(),
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
  areaId: areaFilter,
}).superRefine((query, ctx) => {
  if (query.month && (query.fromDate || query.toDate)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Choose either a month or a date range",
    });
  }
  if (!query.month && !query.toDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "A month or end date is required",
    });
  }
  if (query.fromDate && (!query.toDate || query.fromDate > query.toDate)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["fromDate"],
      message: "Start date must be on or before the end date",
    });
  }
});

export const shopAnalysisQuery = z.object({
  months: z.coerce.number().int().min(1).max(24).optional(),
});

/* ------------------------------------------------------------------- bills */

export const billsSchema = z.object({
  orderIds: z.array(idString).min(1, "Select at least one order").max(200),
});

/* -------------------------------------------------------- field operations */

export const fieldShopsQuery = z.object({ areaId: areaFilter });

export const makePaymentSchema = z.object({
  collection_date: isoDate.optional(),
  allocations: z
    .array(
      z.object({
        payment_id: idString,
        amount: z.coerce.number().positive("Bill allocation must be greater than zero"),
      }),
    )
    .min(1)
    .max(200),
  change_money: z.coerce.number().min(0, "Change money cannot be negative").default(0),
  /** Defaults to the signed-in user. */
  collected_by_user_id: idString.nullish(),
});

/* ---------------------------------------------- manager/salesperson dashboards */

const teamKind = z.enum(["managers", "salespersons"]);

export const teamKindParams = z.object({ kind: teamKind });
export const teamMemberParams = z.object({ kind: teamKind, userId: idString });
export const teamShopParams = z.object({ kind: teamKind, userId: idString, shopId: idString });
export const teamCollectionParams = z.object({ kind: teamKind, id: idString });

export const teamActivityQuery = z.object({
  type: z.enum(["orders", "deliveries", "collections", "change_money"]),
  date: isoDate.optional(),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}(-01)?$/, "Expected a month in YYYY-MM form")
    .optional(),
  year: z.string().regex(/^\d{4}$/, "Expected a 4-digit year").optional(),
  shopId: shopFilter,
  areaId: areaFilter,
});

export const teamShopsQuery = z.object({
  areaId: areaFilter,
  /** `false` lists every active shop, for the Give Access picker. */
  assigned: z.enum(["true", "false"]).optional(),
});

export const grantAccessSchema = z
  .object({
    shop_ids: z.array(idString).max(2000).optional(),
    /** Give Access to All — every active shop, or every shop in `area_id`. */
    all: z.boolean().optional(),
    area_id: idString.nullish(),
  })
  .refine((body) => body.all || (body.shop_ids?.length ?? 0) > 0, "Select at least one shop");

export const changeMoneyPaidSchema = z.object({
  paid: z.boolean(),
  paid_date: isoDate.optional(),
});

/* -------------------------------------------------------- direct selling */

export const directSaleCreateSchema = z.object({
  product_id: idString,
  product_name: z.string().trim().min(1),
  sold_by: z.string().trim().min(1),
  sold_date: isoDate,
  quantity: z.coerce.number().int().min(1),
  selling_price: z.coerce.number().min(0),
  production_cost: z.coerce.number().min(0),
  label_cost: z.coerce.number().min(0),
  jar_pouch_cost: z.coerce.number().min(0),
  payment_amount: z.coerce.number().min(0).default(0),
  payment_status: z.enum(["paid", "partial", "unpaid"]).default("unpaid"),
});

export const directSaleUpdateSchema = directSaleCreateSchema.partial().refine(
  (body) => Object.keys(body).length > 0,
  "Provide at least one field to update",
);

export const directSaleListQuery = z.object({
  month: monthString.optional(),
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
  soldBy: z.string().trim().max(120).optional(),
})
  .refine(
    (query) => !(query.month && (query.fromDate || query.toDate)),
    "Use either a month or a date range, not both",
  )
  .refine(
    (query) => !query.fromDate || !query.toDate || query.fromDate <= query.toDate,
    { message: "fromDate cannot be after toDate", path: ["fromDate"] },
  );

/* ------------------------------------------------------------ route plans */

const latitude = z.coerce.number().min(-90).max(90);
const longitude = z.coerce.number().min(-180).max(180);

export const godownSchema = z.object({
  name: z.string().trim().min(1).max(120).default("Godown"),
  latitude,
  longitude,
});

export const routePlanCreateSchema = z.object({
  order_ids: z.array(z.string().min(1)).min(1, "Select at least one order").max(100),
  date: isoDate,
  name: z.string().trim().max(160).optional(),
  driver_name: z.string().trim().max(80).optional(),
  driver_phone: z.string().trim().max(20).optional(),
  /** Overrides the saved godown for this plan only. */
  godown: godownSchema.optional(),
});

export const routePlanUpdateSchema = z.object({
  status: z.enum(["Active", "Closed"]).optional(),
  driver_name: z.string().trim().max(80).nullable().optional(),
  driver_phone: z.string().trim().max(20).nullable().optional(),
});

export const routePlanListQuery = z.object({
  date: isoDate.optional(),
});

export const routeTokenParams = z.object({ token: z.string().min(16).max(128) });
export const routeStopParams = routeTokenParams.extend({ stopId: z.string().min(1).max(64) });

export const pahelReceiptSchema = z.object({
  received_date: isoDate,
  notes: z.string().trim().max(300).nullish(),
  lines: z
    .array(z.object({ label_product_id: idString, sheets: z.coerce.number().min(0) }))
    .min(1, "Enter sheets for at least one label"),
});
