import type { Request, Response } from "express";

import { LabelProduct, Product, type IProduct } from "../models/catalogue.model.js";
import { LabelOrder, Order } from "../models/order.model.js";
import { PriceChange } from "../models/price-change.model.js";
import { Shop, ShopProduct } from "../models/shop.model.js";
import { syncProductLabelCosts } from "../services/catalogue.service.js";
import { recordRateChanges } from "../services/price-history.service.js";
import { ApiError } from "../utils/api-error.js";
import { created, ok } from "../utils/api-response.js";

const strip = <T extends { _id: string }>(row: T) => {
  const { _id, ...rest } = row;
  return { id: _id, ...rest };
};

const presentProduct = (product: IProduct) => ({
  ...strip(product),
  direct_selling_price: product.direct_selling_price ?? product.selling_price,
});

/* ---------------------------------------------------------------- products */

export async function listProducts(_req: Request, res: Response) {
  const products = await Product.find().sort({ sort_order: 1 }).lean();
  return ok(res, products.map(presentProduct));
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36) || "product";

/** `base`, or `base-2`, `base-3`… — the first key not yet taken in `taken`. */
function uniqueKey(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/**
 * Adds a product. Everything that makes a product show up "everywhere" is done
 * here in one go: the product itself (Product rates, Direct selling), its label
 * (Label rates, label stock) and — optionally — its link to every shop, which
 * is what makes it appear on those shops' orders and the delivery sheet.
 */
export async function createProduct(req: Request, res: Response) {
  const body = req.body as {
    key?: string;
    name: string;
    sort_order?: number;
    selling_price?: number;
    direct_selling_price?: number;
    label?: { labels_per_sheet: number; sheet_cost: number };
    assign_to_all_shops?: boolean;
  };
  const { label: labelInput, assign_to_all_shops, ...fields } = body;

  const [products, labels] = await Promise.all([
    Product.find({}, { key: 1, name: 1, sort_order: 1 }).lean(),
    LabelProduct.find({}, { key: 1, sort_order: 1 }).lean(),
  ]);
  if (products.some((p) => p.name.trim().toLowerCase() === body.name.trim().toLowerCase())) {
    throw ApiError.conflict(`A product named "${body.name}" already exists`);
  }
  const productKeys = new Set(products.map((p) => p.key));
  if (body.key && productKeys.has(body.key)) {
    throw ApiError.conflict(`A product with key "${body.key}" already exists`);
  }
  const key = body.key ?? uniqueKey(slug(body.name), productKeys);

  const product = await Product.create({
    ...fields,
    key,
    sort_order: body.sort_order ?? Math.max(0, ...products.map((p) => p.sort_order)) + 1,
    direct_selling_price: body.direct_selling_price ?? body.selling_price ?? 0,
  });

  if (labelInput) {
    await LabelProduct.create({
      key: uniqueKey(key, new Set(labels.map((l) => l.key))),
      name: product.name,
      short_name: product.short_name,
      sort_order: Math.max(0, ...labels.map((l) => l.sort_order)) + 1,
      product_id: product._id,
      labels_per_sheet: labelInput.labels_per_sheet,
      sheet_cost: labelInput.sheet_cost,
    });
    await syncProductLabelCosts([product._id]);
  }

  if (assign_to_all_shops) {
    const shops = await Shop.find({ is_active: true }, { _id: 1 }).lean();
    if (shops.length) {
      await ShopProduct.insertMany(shops.map((s) => ({ shop_id: s._id, product_id: product._id })));
    }
  }

  const fresh = await Product.findById(product._id).lean();
  return created(res, presentProduct(fresh!));
}

/**
 * `label_cost_per_unit` is intentionally not updatable here — it is derived
 * from the label rates (see services/catalogue.service.ts).
 */
export async function updateProduct(req: Request, res: Response) {
  const product = await Product.findById(req.params.id);
  if (!product) throw ApiError.notFound("Product not found");

  const { effective_date, ...changes } = req.body as Record<string, unknown> & {
    effective_date?: string;
  };
  const before = presentProduct(product.toObject());

  product.set(changes);
  await product.save();

  const after = presentProduct(product.toObject());
  await recordRateChanges({
    targetType: "product",
    targetId: product._id,
    targetName: product.name,
    before,
    after: Object.fromEntries(Object.keys(changes).map((k) => [k, (after as Record<string, unknown>)[k]])),
    effectiveDate: effective_date,
    changedBy: req.user?.fullName ?? null,
  });
  return ok(res, after);
}

export async function deleteProduct(req: Request, res: Response) {
  const product = await Product.findById(req.params.id);
  if (!product) throw ApiError.notFound("Product not found");

  const [inOrders, inLabels] = await Promise.all([
    Order.countDocuments({ "order_lines.product_id": product._id }),
    LabelProduct.countDocuments({ product_id: product._id }),
  ]);
  if (inOrders > 0) {
    throw ApiError.conflict("This product appears on existing orders — deactivate it instead");
  }
  if (inLabels > 0) {
    throw ApiError.conflict("Remove this product's labels before deleting it");
  }

  await ShopProduct.deleteMany({ product_id: product._id });
  await product.deleteOne();
  return ok(res, { message: "Product deleted" });
}

/* --------------------------------------------------------------- price log */

/** Newest first: by when the new rate takes effect, then by when it was entered. */
export async function listPriceChanges(req: Request, res: Response) {
  const { targetType, targetId, limit } = req.query as unknown as {
    targetType?: "product" | "label";
    targetId?: string;
    limit: number;
  };
  const filter: Record<string, unknown> = {};
  if (targetType) filter.target_type = targetType;
  if (targetId) filter.target_id = targetId;
  const rows = await PriceChange.find(filter)
    .sort({ effective_date: -1, created_at: -1 })
    .limit(limit ?? 300)
    .lean();
  return ok(res, rows.map(strip));
}

/* ----------------------------------------------------------- label products */

export async function listLabelProducts(_req: Request, res: Response) {
  const labels = await LabelProduct.find().sort({ sort_order: 1 }).lean();
  return ok(res, labels.map(strip));
}

export async function createLabelProduct(req: Request, res: Response) {
  const body = req.body as { key: string; product_id: string };
  if (await LabelProduct.exists({ key: body.key })) {
    throw ApiError.conflict(`A label with key "${body.key}" already exists`);
  }
  if (!(await Product.exists({ _id: body.product_id }))) {
    throw ApiError.badRequest("The selected product does not exist");
  }

  const label = await LabelProduct.create(body);
  await syncProductLabelCosts([label.product_id]);
  return created(res, strip(label.toObject()));
}

/** Any change to a label's rates re-derives the owning product's label cost. */
export async function updateLabelProduct(req: Request, res: Response) {
  const label = await LabelProduct.findById(req.params.id);
  if (!label) throw ApiError.notFound("Label not found");

  const previousProduct = label.product_id;
  const body = req.body as { product_id?: string };
  if (body.product_id && !(await Product.exists({ _id: body.product_id }))) {
    throw ApiError.badRequest("The selected product does not exist");
  }

  const { effective_date, ...changes } = req.body as Record<string, unknown> & {
    effective_date?: string;
  };
  const before = { labels_per_sheet: label.labels_per_sheet, sheet_cost: label.sheet_cost };

  label.set(changes);
  await label.save();
  await syncProductLabelCosts([label.product_id, previousProduct]);
  await recordRateChanges({
    targetType: "label",
    targetId: label._id,
    targetName: label.name,
    before,
    after: Object.fromEntries(
      Object.keys(changes).map((k) => [k, (label.toObject() as unknown as Record<string, unknown>)[k]]),
    ),
    effectiveDate: effective_date,
    changedBy: req.user?.fullName ?? null,
  });

  return ok(res, strip(label.toObject()));
}

export async function deleteLabelProduct(req: Request, res: Response) {
  const label = await LabelProduct.findById(req.params.id);
  if (!label) throw ApiError.notFound("Label not found");

  const used = await LabelOrder.countDocuments({
    "label_order_lines.label_product_id": label._id,
  });
  if (used > 0) {
    throw ApiError.conflict("This label appears on existing label orders and cannot be deleted");
  }

  const productId = label.product_id;
  await label.deleteOne();
  await syncProductLabelCosts([productId]);
  return ok(res, { message: "Label deleted" });
}
