import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  clearDomainCollections,
  expectError,
  seedDatabase,
  signInAsAdmin,
  startTestServer,
  stopTestServer,
  type Agent,
} from "./helpers.js";

describe("Pahel stores and the shared Pahel label stock", () => {
  let admin: Agent;
  let areaId: string;
  let label: { id: string; product_id: string; labels_per_sheet: number };
  let pahelShopId: string;
  let normalShopId: string;

  const shop = (code: string, extra: Record<string, unknown> = {}) =>
    admin.post("/shops").send({
      code,
      shop_name: `Shop ${code}`,
      label_name: `Label ${code}`,
      area_id: areaId,
      product_ids: [label.product_id],
      ...extra,
    });

  beforeAll(async () => {
    await startTestServer();
    await seedDatabase();
    await clearDomainCollections();
    admin = await signInAsAdmin();
    areaId = (await admin.post("/shop-areas").send({ name: "Pahel Area" })).body.data.id;
    const labels = (await admin.get("/label-products")).body.data;
    label = labels[0];
  });

  afterAll(stopTestServer);

  it("forces the label name to Pahel when a shop is marked as a Pahel store", async () => {
    const created = await shop("P1", { is_pahel: true });
    expect(created.status).toBe(201);
    expect(created.body.data.is_pahel).toBe(true);
    expect(created.body.data.label_name).toBe("Pahel");
    pahelShopId = created.body.data.id;

    const normal = await shop("N1");
    expect(normal.body.data.is_pahel).toBe(false);
    expect(normal.body.data.label_name).toBe("Label N1");
    normalShopId = normal.body.data.id;

    // Editing a Pahel shop cannot give it another label name…
    const rename = await admin.patch(`/shops/${pahelShopId}`).send({ label_name: "Other" });
    expect(rename.body.data.label_name).toBe("Pahel");
    // …and un-ticking the box hands the label name back.
    const untick = await admin
      .patch(`/shops/${normalShopId}`)
      .send({ is_pahel: true });
    expect(untick.body.data.label_name).toBe("Pahel");
    const back = await admin
      .patch(`/shops/${normalShopId}`)
      .send({ is_pahel: false, label_name: "Label N1" });
    expect(back.body.data.label_name).toBe("Label N1");
  });

  it("keeps Pahel shops out of per-shop label stock and label orders", async () => {
    const stock = (await admin.get("/labels/stock")).body.data as Array<{ shop_id: string }>;
    expect(stock.some((r) => r.shop_id === pahelShopId)).toBe(false);
    expect(stock.some((r) => r.shop_id === normalShopId)).toBe(true);

    const suggestions = (await admin.get("/labels/suggestions")).body.data as Array<{
      shop_id: string;
    }>;
    expect(suggestions.some((r) => r.shop_id === pahelShopId)).toBe(false);

    expectError(
      await admin.post("/label-orders").send({
        shop_id: pahelShopId,
        order_date: "2026-12-01",
        lines: [{ label_product_id: label.id, sheets: 1 }],
      }),
      400,
    );
  });

  it("draws the shared stock down from Pahel shop orders only", async () => {
    await admin.patch(`/label-products/${label.id}`).send({ pahel_low_stock_threshold: 100 }).expect(200);

    let pahel = (await admin.get("/labels/pahel")).body.data;
    let row = pahel.rows.find((r: { label_product_id: string }) => r.label_product_id === label.id);
    expect(row).toMatchObject({ received: 0, used: 0, stock: 0, is_low: true });

    // 3 sheets in.
    const receipt = await admin.post("/labels/pahel/receipts").send({
      received_date: "2026-12-01",
      lines: [{ label_product_id: label.id, sheets: 3 }],
    });
    expect(receipt.status).toBe(201);
    const received = 3 * Number(label.labels_per_sheet);

    // One order from the Pahel shop and one from a normal shop: only the first counts.
    const order = (shopId: string, qty: number) =>
      admin.post("/orders").send({
        shop_id: shopId,
        order_date: "2026-12-02",
        delivery_date: "2026-12-02",
        order_lines: [{ product_id: label.product_id, qty }],
      });
    expect((await order(pahelShopId, 40)).status).toBe(201);
    expect((await order(normalShopId, 7)).status).toBe(201);

    pahel = (await admin.get("/labels/pahel")).body.data;
    row = pahel.rows.find((r: { label_product_id: string }) => r.label_product_id === label.id);
    expect(row).toMatchObject({ received, used: 40, stock: received - 40 });
    expect(row.is_low).toBe(received - 40 < 100);

    // Raising received stock above the alert level clears the flag; no alert level means no flag.
    await admin.patch(`/label-products/${label.id}`).send({ pahel_low_stock_threshold: 0 }).expect(200);
    pahel = (await admin.get("/labels/pahel")).body.data;
    expect(
      pahel.rows.find((r: { label_product_id: string }) => r.label_product_id === label.id).is_low,
    ).toBe(false);

    // Deleting the receipt takes the stock back out.
    await admin.delete(`/labels/pahel/receipts/${pahel.receipts[0].id}`).expect(200);
    pahel = (await admin.get("/labels/pahel")).body.data;
    expect(
      pahel.rows.find((r: { label_product_id: string }) => r.label_product_id === label.id).stock,
    ).toBe(-40);
  });

  it("SKU opportunity lists active shops only, so deactivated copies don't show as duplicates", async () => {
    const dupe = await shop("OLD1", { shop_name: "Same Name Store" });
    const current = await shop("NEW1", { shop_name: "Same Name Store" });
    await admin.post(`/shops/${dupe.body.data.id}/deactivate`).expect(200);

    const rows = (await admin.get("/dashboard/sku-opportunity")).body.data as Array<{
      shop_id: string;
      shop_name: string;
    }>;
    const same = rows.filter((r) => r.shop_name === "Same Name Store");
    expect(same.map((r) => r.shop_id)).toEqual([current.body.data.id]);
  });
});
