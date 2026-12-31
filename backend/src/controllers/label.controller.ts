import type { Request, Response } from "express";

import { LabelProduct } from "../models/catalogue.model.js";
import { LabelOrder, type ILabelOrder } from "../models/order.model.js";
import { Shop } from "../models/shop.model.js";
import { PahelReceipt } from "../models/pahel.model.js";
import {
  labelOrderSuggestions,
  labelStock,
  labelStockSummary,
  pahelStock,
  setLabelStock,
} from "../services/label-stock.service.js";
import { nextOrderNo } from "../services/order.service.js";
import { ApiError } from "../utils/api-error.js";
import { buildPaginationMeta, created, ok, paginated } from "../utils/api-response.js";
import { round2 } from "../utils/date.js";
import { parseListQuery } from "../utils/query.js";
import { shopIdsForArea, shopRefs, type ShopRef } from "./order.controller.js";

function present(order: ILabelOrder, shops: Map<string, ShopRef>) {
  const { _id, shop_id, ...rest } = order;
  return { id: _id, shop_id, ...rest, shops: shops.get(shop_id) ?? null };
}

/* ----------------------------------------------------------- label orders */

export async function listLabelOrders(req: Request, res: Response) {
  const { page, limit, skip, sort } = parseListQuery(
    req.query as Record<string, unknown>,
    ["order_date", "order_no", "total_labels", "created_at"],
    { sortBy: "order_date", sortOrder: "desc", limit: 200 },
  );

  const filter: Record<string, unknown> = {};
  if (req.query.month) filter.month = req.query.month;
  if (req.query.shopId) filter.shop_id = req.query.shopId;
  if (req.query.date) filter.order_date = req.query.date;

  const areaShopIds = await shopIdsForArea(req.query.areaId as string | undefined);
  if (areaShopIds) {
    filter.shop_id = filter.shop_id
      ? { $in: areaShopIds.filter((id) => id === filter.shop_id) }
      : { $in: areaShopIds };
  }

  const [rows, total] = await Promise.all([
    LabelOrder.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    LabelOrder.countDocuments(filter),
  ]);

  const shops = await shopRefs(rows.map((r) => r.shop_id));
  return paginated(
    res,
    rows.map((row) => present(row, shops)),
    buildPaginationMeta(page, limit, total),
  );
}

type LabelLineInput = { label_product_id: string; sheets: number };

/**
 * Builds the stored lines for a label order. `products` (labels produced) is
 * frozen at order time from the label's current labels-per-sheet, exactly as
 * the workbook did — later rate changes must not rewrite history.
 */
async function buildLines(lines: LabelLineInput[]) {
  const labelProducts = await LabelProduct.find({
    _id: { $in: lines.map((l) => l.label_product_id) },
  }).lean();
  const byId = new Map(labelProducts.map((lp) => [lp._id, lp]));

  const resolved = lines
    .filter((l) => Number(l.sheets) > 0)
    .map((line) => {
      const labelProduct = byId.get(line.label_product_id);
      if (!labelProduct) throw ApiError.badRequest("Unknown label product in order lines");
      return {
        label_product_id: line.label_product_id,
        sheets: Number(line.sheets),
        products: round2(Number(line.sheets) * Number(labelProduct.labels_per_sheet)),
      };
    });

  if (resolved.length === 0) throw ApiError.badRequest("Enter sheets for at least one label");
  return resolved;
}

/** Pahel shops have no label stock of their own — labels go into the shared Pahel stock. */
async function assertNotPahel(shopId: string) {
  const shop = await Shop.findById(shopId, { is_pahel: 1 }).lean();
  if (!shop) throw ApiError.badRequest("Shop not found");
  if (shop.is_pahel) {
    throw ApiError.badRequest(
      "This is a Pahel shop — add Pahel labels to the shared Pahel stock instead of ordering for the shop",
    );
  }
}

export async function createLabelOrder(req: Request, res: Response) {
  const body = req.body as { shop_id: string; order_date: string; lines: LabelLineInput[] };
  await assertNotPahel(body.shop_id);

  const label_order_lines = await buildLines(body.lines);
  const order = await LabelOrder.create({
    shop_id: body.shop_id,
    order_no: await nextOrderNo("label_orders", body.shop_id),
    order_date: body.order_date,
    total_labels: round2(label_order_lines.reduce((sum, l) => sum + l.products, 0)),
    label_order_lines,
  });

  const shops = await shopRefs([order.shop_id]);
  return created(res, present(order.toObject(), shops));
}

/**
 * "Place selected orders" from the suggestion screen. Each shop is attempted
 * independently and reported on individually, so one failure doesn't discard
 * the rest of the batch — the UI keeps the failures selected for a retry.
 */
export async function createLabelOrdersBulk(req: Request, res: Response) {
  const body = req.body as {
    order_date: string;
    orders: Array<{ shop_id: string; lines: LabelLineInput[] }>;
  };

  const successes: Array<{ shop_id: string; id: string; order_no: number }> = [];
  const failures: Array<{ shop_id: string; message: string }> = [];

  for (const entry of body.orders) {
    try {
      await assertNotPahel(entry.shop_id);
      const label_order_lines = await buildLines(entry.lines);
      const order = await LabelOrder.create({
        shop_id: entry.shop_id,
        order_no: await nextOrderNo("label_orders", entry.shop_id),
        order_date: body.order_date,
        total_labels: round2(label_order_lines.reduce((sum, l) => sum + l.products, 0)),
        label_order_lines,
      });
      successes.push({ shop_id: entry.shop_id, id: order._id, order_no: order.order_no });
    } catch (error) {
      failures.push({ shop_id: entry.shop_id, message: (error as Error).message });
    }
  }

  return created(res, { order_date: body.order_date, successes, failures });
}

export async function deleteLabelOrder(req: Request, res: Response) {
  const order = await LabelOrder.findById(req.params.id);
  if (!order) throw ApiError.notFound("Label order not found");
  await order.deleteOne();
  return ok(res, { message: `Label order #${order.order_no} deleted` });
}

/* ------------------------------------------------------------- label stock */

export async function getLabelStock(_req: Request, res: Response) {
  return ok(res, await labelStock());
}

export async function getLabelStockSummary(_req: Request, res: Response) {
  return ok(res, await labelStockSummary());
}

export async function getLabelSuggestions(req: Request, res: Response) {
  const historyMonths = Number(req.query.historyMonths) || 3;
  return ok(res, await labelOrderSuggestions(historyMonths));
}

/** Edit a stock figure (a shop's, or the shared Pahel stock when `shop_id` is null). */
export async function updateLabelStock(req: Request, res: Response) {
  const body = req.body as {
    shop_id: string | null;
    label_product_id: string;
    stock: number;
    reason?: string | null;
  };
  const result = await setLabelStock({
    shopId: body.shop_id,
    labelProductId: body.label_product_id,
    stock: body.stock,
    reason: body.reason,
    actorName: req.user?.fullName ?? null,
  });
  return ok(res, result);
}

/* ------------------------------------------------------------- pahel stock */

export async function getPahelStock(_req: Request, res: Response) {
  const [rows, receipts] = await Promise.all([
    pahelStock(),
    PahelReceipt.find().sort({ received_date: -1, created_at: -1 }).limit(50).lean(),
  ]);
  return ok(res, {
    rows,
    receipts: receipts.map(({ _id, ...rest }) => ({ id: _id, ...rest })),
  });
}

export async function createPahelReceipt(req: Request, res: Response) {
  const body = req.body as {
    received_date: string;
    notes?: string | null;
    lines: LabelLineInput[];
  };
  const lines = await buildLines(body.lines);
  const receipt = await PahelReceipt.create({
    received_date: body.received_date,
    notes: body.notes ?? null,
    lines,
    total_labels: round2(lines.reduce((sum, l) => sum + l.products, 0)),
  });
  return created(res, receipt.toJSON());
}

export async function deletePahelReceipt(req: Request, res: Response) {
  const result = await PahelReceipt.deleteOne({ _id: req.params.id });
  if (result.deletedCount === 0) throw ApiError.notFound("Pahel receipt not found");
  return ok(res, { message: "Pahel receipt deleted" });
}
