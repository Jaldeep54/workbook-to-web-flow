import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ShopProduct } from "../src/models/shop.model.js";
import {
  clearDomainCollections,
  expectError,
  seedDatabase,
  signInAsAdmin,
  startTestServer,
  stopTestServer,
  type Agent,
} from "./helpers.js";

type Product = {
  id: string;
  key: string;
  name: string;
  selling_price: number;
  direct_selling_price: number;
  label_cost_per_unit: number;
};

/**
 * Add product, price log with effective dates, editable label stock and bill
 * discounts. Each block uses a known dataset and asserts the actual numbers.
 */
describe("Products, price log, stock edits and discounts", () => {
  let admin: Agent;
  let areaId: string;
  let shopId: string;
  let otherShopId: string;
  let product: Product;
  let labelId: string;

  const deliver = async (shop: string, qty: number, date: string) => {
    const order = await admin.post("/orders").send({
      shop_id: shop,
      order_date: date,
      delivery_date: date,
      order_lines: [{ product_id: product.id, qty }],
    });
    expect(order.status).toBe(201);
    const id = order.body.data.id as string;
    await admin.patch(`/orders/${id}/status`).send({ status: "Delivered", delivery_date: date });
    return id;
  };

  beforeAll(async () => {
    await startTestServer();
    await seedDatabase();
    await clearDomainCollections();
    admin = await signInAsAdmin();

    areaId = (await admin.post("/shop-areas").send({ name: "Adajan" })).body.data.id;
    // Shops exist before the product so "assign to all shops" has someone to assign.
    shopId = (
      await admin
        .post("/shops")
        .send({ code: "P1", shop_name: "Product Shop", area_id: areaId, product_ids: [(await admin.get("/products")).body.data[0].id] })
    ).body.data.id;
    otherShopId = (
      await admin
        .post("/shops")
        .send({ code: "P2", shop_name: "Other Shop", area_id: areaId, product_ids: [(await admin.get("/products")).body.data[0].id] })
    ).body.data.id;
  });

  afterAll(stopTestServer);

  describe("adding a product", () => {
    it("creates the product, its label and the shop links in one go", async () => {
      const response = await admin.post("/products").send({
        name: "Floor Cleaner 1L",
        short_name: "FC 1L",
        unit: "Bottle",
        selling_price: 120,
        production_cost: 60,
        packaging_cost: 10,
        label: { labels_per_sheet: 20, sheet_cost: 40 },
        assign_to_all_shops: true,
      });
      expect(response.status).toBe(201);
      product = response.body.data;

      // Key and sort order are generated; direct selling defaults to the shop price.
      expect(product.key).toBe("floor-cleaner-1l");
      expect(product.direct_selling_price).toBe(120);
      // 40 / 20 labels per sheet, derived from the label just created.
      expect(product.label_cost_per_unit).toBe(2);

      const products = (await admin.get("/products")).body.data as Product[];
      expect(products.map((p) => p.id)).toContain(product.id);

      const labels = (await admin.get("/label-products")).body.data as Array<{
        id: string;
        name: string;
        product_id: string;
      }>;
      const label = labels.find((l) => l.product_id === product.id);
      expect(label?.name).toBe("Floor Cleaner 1L");
      labelId = label!.id;

      for (const id of [shopId, otherShopId]) {
        expect(await ShopProduct.exists({ shop_id: id, product_id: product.id })).toBeTruthy();
      }
    });

    it("rejects a duplicate name and leaves shops alone when not asked to assign", async () => {
      expectError(
        await admin
          .post("/products")
          .send({ name: "floor cleaner 1l", short_name: "FC", selling_price: 1 }),
        409,
      );

      const plain = await admin
        .post("/products")
        .send({ name: "Glass Cleaner", short_name: "GC", selling_price: 90 });
      expect(plain.status).toBe(201);
      expect(await ShopProduct.countDocuments({ product_id: plain.body.data.id })).toBe(0);
      // No label supplied → no label row and no label cost.
      expect(plain.body.data.label_cost_per_unit).toBe(0);
    });
  });

  describe("price log with effective dates", () => {
    it("logs only the rates that really changed, with old → new and the date", async () => {
      const response = await admin
        .patch(`/products/${product.id}`)
        .send({ selling_price: 150, production_cost: 60, packaging_cost: 12, effective_date: "2026-10-01" });
      expect(response.status).toBe(200);

      const log = (await admin.get(`/products/price-changes?targetId=${product.id}`)).body.data as Array<{
        field: string;
        old_value: number;
        new_value: number;
        effective_date: string;
        target_name: string;
        changed_by: string | null;
      }>;
      // production_cost was resubmitted unchanged, so it is not logged.
      expect(log.map((r) => r.field).sort()).toEqual(["packaging_cost", "selling_price"]);
      const selling = log.find((r) => r.field === "selling_price")!;
      expect(selling).toMatchObject({
        old_value: 120,
        new_value: 150,
        effective_date: "2026-10-01",
        target_name: "Floor Cleaner 1L",
      });
      expect(selling.changed_by).toBeTruthy();
    });

    it("keeps the old price for deliveries and bills before the effective date", async () => {
      const before = await deliver(shopId, 10, "2026-09-10");
      const after = await deliver(shopId, 10, "2026-10-05");

      const deliveries = (await admin.get(`/deliveries?shopId=${shopId}&limit=50`)).body.data as Array<{
        order_id: string;
        total_sales: number;
        packaging_cost: number;
      }>;
      const old = deliveries.find((d) => d.order_id === before)!;
      const recent = deliveries.find((d) => d.order_id === after)!;
      expect(old.total_sales).toBe(1200); // 10 × 120
      expect(old.packaging_cost).toBe(100); // 10 × 10
      expect(recent.total_sales).toBe(1500); // 10 × 150
      expect(recent.packaging_cost).toBe(120); // 10 × 12

      const bills = (await admin.post("/bills").send({ orderIds: [before, after] })).body.data as Array<{
        orderId: string;
        totalAmount: number;
        lines: Array<{ pricePerUnit: number }>;
      }>;
      expect(bills.find((b) => b.orderId === before)!.lines[0].pricePerUnit).toBe(120);
      expect(bills.find((b) => b.orderId === after)!.lines[0].pricePerUnit).toBe(150);
    });

    it("applies label-rate changes by date too", async () => {
      // 2 per unit until 1 Nov, then 80/20 = 4 per unit.
      const patch = await admin
        .patch(`/label-products/${labelId}`)
        .send({ sheet_cost: 80, effective_date: "2026-11-01" });
      expect(patch.status).toBe(200);

      const september = await deliver(otherShopId, 10, "2026-09-20");
      const november = await deliver(otherShopId, 10, "2026-11-20");
      const rows = (await admin.get(`/deliveries?shopId=${otherShopId}&limit=50`)).body.data as Array<{
        order_id: string;
        labelling_cost: number;
      }>;
      expect(rows.find((d) => d.order_id === september)!.labelling_cost).toBe(20);
      expect(rows.find((d) => d.order_id === november)!.labelling_cost).toBe(40);

      const labelLog = (await admin.get(`/products/price-changes?targetType=label`)).body.data as Array<{
        field: string;
        old_value: number;
        new_value: number;
      }>;
      expect(labelLog).toHaveLength(1);
      expect(labelLog[0]).toMatchObject({ field: "sheet_cost", old_value: 40, new_value: 80 });
    });

    it("lists the newest effective date first", async () => {
      const log = (await admin.get("/products/price-changes")).body.data as Array<{ effective_date: string }>;
      const dates = log.map((r) => r.effective_date);
      expect(dates).toEqual([...dates].sort().reverse());
    });
  });

  describe("editing label stock", () => {
    it("records a correction so the stock reads the counted figure", async () => {
      // 5 sheets × 20 labels received; 20 used by the Floor Cleaner deliveries at shopId.
      await admin.post("/label-orders").send({
        shop_id: shopId,
        order_date: "2026-08-01",
        lines: [{ label_product_id: labelId, sheets: 5 }],
      });
      const stockOf = async () => {
        const rows = (await admin.get("/labels/stock")).body.data as Array<{
          shop_id: string;
          label_product_id: string;
          stock: number;
        }>;
        return rows.find((r) => r.shop_id === shopId && r.label_product_id === labelId)!.stock;
      };
      expect(await stockOf()).toBe(100 - 20);

      const edit = await admin
        .put("/labels/stock")
        .send({ shop_id: shopId, label_product_id: labelId, stock: 50, reason: "Physical count" });
      expect(edit.status).toBe(200);
      expect(edit.body.data).toMatchObject({ previous_stock: 80, new_stock: 50, delta: -30 });
      expect(await stockOf()).toBe(50);

      // A later label order still adds on top of the corrected figure.
      await admin.post("/label-orders").send({
        shop_id: shopId,
        order_date: "2026-08-02",
        lines: [{ label_product_id: labelId, sheets: 1 }],
      });
      expect(await stockOf()).toBe(70);

      // Saving the same figure again changes nothing.
      const same = await admin
        .put("/labels/stock")
        .send({ shop_id: shopId, label_product_id: labelId, stock: 70 });
      expect(same.body.data.delta).toBe(0);
    });

    it("edits the shared Pahel stock and rejects bad input", async () => {
      const edit = await admin
        .put("/labels/stock")
        .send({ shop_id: null, label_product_id: labelId, stock: 7 });
      expect(edit.status).toBe(200);

      const pahel = (await admin.get("/labels/pahel")).body.data.rows as Array<{
        label_product_id: string;
        stock: number;
      }>;
      expect(pahel.find((r) => r.label_product_id === labelId)!.stock).toBe(7);

      expectError(
        await admin.put("/labels/stock").send({ shop_id: shopId, label_product_id: labelId, stock: -1 }),
        422,
      );
      expectError(
        await admin.put("/labels/stock").send({ shop_id: shopId, label_product_id: "nope", stock: 5 }),
        400,
      );
    });
  });

  describe("payment discount", () => {
    let paymentId: string;
    let amount: number;

    beforeAll(async () => {
      // 40 units × 150 = 6000 delivered in November (price effective 1 Oct).
      const orderId = await deliver(shopId, 40, "2026-11-05");
      const payments = (await admin.get(`/payments?shopId=${shopId}&limit=50`)).body.data as Array<{
        id: string;
        order_id: string;
        amount: number;
      }>;
      const payment = payments.find((p) => p.order_id === orderId)!;
      paymentId = payment.id;
      amount = payment.amount;
      expect(amount).toBe(6000);
    });

    it("leaves 500 pending when 5500 is received with no discount", async () => {
      const response = await admin.patch(`/payments/${paymentId}`).send({ amount_received: 5500 });
      expect(response.body.data).toMatchObject({
        status: "Partial",
        balance: 500,
        discount: 0,
        money_change_applied: 0,
      });
    });

    it("treats 5500 received plus 500 discount as fully paid", async () => {
      const response = await admin.patch(`/payments/${paymentId}`).send({ discount: 500 });
      expect(response.status).toBe(200);
      expect(response.body.data).toMatchObject({
        status: "Received",
        balance: 0,
        discount: 500,
        amount_received: 5500, // the discount is not cash
        money_change_applied: 0,
      });
    });

    it("reduces the delivered month's profit by the discount", async () => {
      const summary = (await admin.get("/dashboard/summary?month=2026-11-01")).body.data;
      expect(summary.totalDiscount).toBe(500);
      // Only the other shop's unpaid 10 × 150 delivery (20 Nov) is still pending.
      expect(summary.paymentsPending).toBe(1500);
      expect(summary.paymentsReceived).toBe(5500);
      // The discount belongs to November only.
      const other = (await admin.get("/dashboard/summary?month=2026-10-01")).body.data;
      expect(other.totalDiscount).toBe(0);

      const deliveries = (await admin.get(`/deliveries?shopId=${shopId}&month=2026-11-01`)).body.data as Array<{
        profit: number;
        net_profit: number;
        discount: number;
      }>;
      expect(deliveries[0].discount).toBe(500);
      expect(deliveries[0].net_profit).toBe(deliveries[0].profit - 500);
    });

    it("counts cash beyond the discounted amount as money change, and caps the discount", async () => {
      const full = await admin.patch(`/payments/${paymentId}`).send({ amount_received: 6000 });
      expect(full.body.data).toMatchObject({ status: "Received", balance: 0, money_change_applied: 500 });

      expectError(await admin.patch(`/payments/${paymentId}`).send({ discount: 6001 }), 400);
      expectError(await admin.patch(`/payments/${paymentId}`).send({ discount: -1 }), 422);
    });

    it("clearing the discount reopens the balance and field collections respect it", async () => {
      await admin.patch(`/payments/${paymentId}`).send({ amount_received: 5500, discount: 0 });
      let pending = (await admin.get(`/field-ops/shops/${shopId}/pending`)).body.data;
      expect(pending.deliveries.some((d: { balance: number }) => d.balance === 500)).toBe(true);

      await admin.patch(`/payments/${paymentId}`).send({ discount: 500 });
      pending = (await admin.get(`/field-ops/shops/${shopId}/pending`)).body.data;
      expect(pending.deliveries.some((d: { balance: number }) => d.balance === 500)).toBe(false);
    });
  });
});
