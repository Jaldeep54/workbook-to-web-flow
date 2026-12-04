import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  haversineKm,
  optimizeRoute,
  pathLengthKm,
  type Coordinate,
} from "../src/services/route-optimizer.js";
import {
  API,
  clearDomainCollections,
  createRoleWithUser,
  expectError,
  seedDatabase,
  signInAsAdmin,
  startTestServer,
  stopTestServer,
  type Agent,
} from "./helpers.js";

const GODOWN: Coordinate = { latitude: 21.17, longitude: 72.83 };

describe("Route optimizer", () => {
  const at = (latitude: number, longitude: number): Coordinate => ({ latitude, longitude });

  it("returns the exact shortest open path for a small set", () => {
    // Stops lie on a line east of the godown; the best order is outward by distance.
    const stops = [at(21.17, 72.93), at(21.17, 72.85), at(21.17, 72.89), at(21.17, 72.87)];
    const order = optimizeRoute(GODOWN, stops);
    expect(order.map((i) => stops[i].longitude)).toEqual([72.85, 72.87, 72.89, 72.93]);
  });

  it("matches brute force on random small instances", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const permutations = (items: number[]): number[][] =>
      items.length <= 1
        ? [items]
        : items.flatMap((item, i) =>
            permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
          );

    for (let round = 0; round < 5; round++) {
      const stops = Array.from({ length: 6 }, () => at(21 + rand() * 0.3, 72.7 + rand() * 0.3));
      const best = Math.min(
        ...permutations(stops.map((_, i) => i)).map((p) => pathLengthKm(GODOWN, stops, p)),
      );
      expect(pathLengthKm(GODOWN, stops, optimizeRoute(GODOWN, stops))).toBeCloseTo(best, 9);
    }
  });

  it("visits every stop exactly once for large sets and beats a naive order", () => {
    let seed = 42;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const stops = Array.from({ length: 30 }, () => at(21 + rand() * 0.3, 72.7 + rand() * 0.3));
    const order = optimizeRoute(GODOWN, stops);

    expect([...order].sort((a, b) => a - b)).toEqual(stops.map((_, i) => i));
    const given = pathLengthKm(GODOWN, stops, stops.map((_, i) => i));
    expect(pathLengthKm(GODOWN, stops, order)).toBeLessThan(given * 0.6);
  });

  it("handles zero and one stop", () => {
    expect(optimizeRoute(GODOWN, [])).toEqual([]);
    expect(optimizeRoute(GODOWN, [at(21.2, 72.8)])).toEqual([0]);
    expect(haversineKm(GODOWN, GODOWN)).toBe(0);
  });
});

describe("Delivery route plans", () => {
  let admin: Agent;
  let productId: string;
  let areaId: string;
  const orderIds: Record<string, string> = {};
  const DATE = "2026-12-25";

  const publicApi = async () => request(await startTestServer());

  async function shop(code: string, lat: number | null, lng: number | null) {
    const res = await admin.post("/shops").send({
      code,
      shop_name: `Shop ${code}`,
      area_id: areaId,
      product_ids: [productId],
      latitude: lat,
      longitude: lng,
      mobile: "9876543210",
    });
    expect(res.status).toBe(201);
    return res.body.data.id as string;
  }

  async function order(shopId: string) {
    const res = await admin.post("/orders").send({
      shop_id: shopId,
      order_date: "2026-12-20",
      delivery_date: DATE,
      order_lines: [{ product_id: productId, qty: 5 }],
    });
    expect(res.status).toBe(201);
    return res.body.data.id as string;
  }

  beforeAll(async () => {
    await startTestServer();
    await seedDatabase();
    await clearDomainCollections();
    admin = await signInAsAdmin();
    productId = (await admin.get("/products")).body.data[0].id;
    areaId = (await admin.post("/shop-areas").send({ name: "Adajan" })).body.data.id;

    // Deliberately created far → near so the optimized order must differ.
    orderIds.far = await order(await shop("R-FAR", 21.25, 72.95));
    orderIds.near = await order(await shop("R-NEAR", 21.171, 72.831));
    orderIds.mid = await order(await shop("R-MID", 21.2, 72.88));
    orderIds.nowhere = await order(await shop("R-NOLOC", null, null));
  });

  afterAll(stopTestServer);

  it("needs a godown location before it can plan", async () => {
    const res = await admin
      .post("/route-plans")
      .send({ order_ids: [orderIds.near], date: DATE });
    expectError(res, 400);
    expect(res.body.error.message).toMatch(/godown/i);
  });

  it("saves the godown and generates an optimized plan, reporting shops it could not route", async () => {
    const saved = await admin
      .put("/route-plans/godown")
      .send({ name: "Main godown", ...GODOWN });
    expect(saved.status).toBe(200);
    expect((await admin.get("/route-plans/godown")).body.data.latitude).toBe(GODOWN.latitude);

    const res = await admin.post("/route-plans").send({
      order_ids: Object.values(orderIds),
      date: DATE,
      driver_name: "Ramesh",
    });
    expect(res.status).toBe(201);

    const { plan, skipped } = res.body.data;
    expect(plan.stops.map((s: { shop_name: string }) => s.shop_name)).toEqual([
      "Shop R-NEAR",
      "Shop R-MID",
      "Shop R-FAR",
    ]);
    expect(plan.stops.map((s: { sequence: number }) => s.sequence)).toEqual([1, 2, 3]);
    expect(plan.progress).toMatchObject({ total: 3, delivered: 0, pending: 3, state: "Not started" });
    expect(plan.next_stop_id).toBe(plan.stops[0].id);
    expect(plan.token.length).toBeGreaterThanOrEqual(32);
    expect(plan.total_distance_km).toBeGreaterThan(0);
    expect(skipped).toEqual([
      expect.objectContaining({ shop_name: "Shop R-NOLOC", reason: expect.stringMatching(/location/i) }),
    ]);
  });

  describe("driver link", () => {
    let token: string;
    let planId: string;
    let stops: Array<{ id: string; order_id?: string }>;

    beforeAll(async () => {
      const res = await admin
        .post("/route-plans")
        .send({ order_ids: [orderIds.far, orderIds.near, orderIds.mid], date: DATE, driver_name: "Ramesh" });
      token = res.body.data.plan.token;
      planId = res.body.data.plan.id;
      stops = res.body.data.plan.stops;
    });

    it("opens without a login and hides internal ids and the phone number", async () => {
      const res = await (await publicApi()).get(`${API}/route-links/${token}`);
      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(res.body.data.stops).toHaveLength(3);
      expect(res.body.data.stops[0].order_id).toBeUndefined();
      expect(res.body.data.token).toBeUndefined();
      expect(res.body.data.driver_phone).toBeUndefined();
    });

    it("rejects unknown tokens", async () => {
      const api = await publicApi();
      expect((await api.get(`${API}/route-links/${"x".repeat(32)}`)).status).toBe(404);
      expect((await api.get(`${API}/route-links/short`)).status).toBe(422);
    });

    it("marking a stop OK delivers the order and updates the office view", async () => {
      const api = await publicApi();
      const first = stops[0];
      const res = await api.post(`${API}/route-links/${token}/stops/${first.id}/complete`);
      expect(res.status).toBe(200);
      expect(res.body.data.stops[0].status).toBe("Delivered");
      expect(res.body.data.progress).toMatchObject({ delivered: 1, pending: 2, state: "In progress" });
      expect(res.body.data.next_stop_id).toBe(res.body.data.stops[1].id);

      // The order, its delivery and its payment moved together.
      const orderRow = (await admin.get(`/orders/${first.order_id}`)).body.data;
      expect(orderRow.status).toBe("Delivered");
      expect(orderRow.delivery_date).toBe(DATE);
      const deliveries = (await admin.get("/deliveries").query({ month: "2026-12-01" })).body.data;
      const delivery = deliveries.find((d: { order_id: string }) => d.order_id === first.order_id);
      expect(delivery.delivered_by).toBe("Ramesh (driver)");
      expect(delivery.delivered_by_user_id).toBeNull();

      const tracker = (await admin.get(`/route-plans/${planId}`)).body.data;
      expect(tracker.progress.delivered).toBe(1);
      expect(tracker.stops[0].completed_at).toBeTruthy();
    });

    it("is idempotent when OK is tapped twice", async () => {
      const api = await publicApi();
      const again = await api.post(`${API}/route-links/${token}/stops/${stops[0].id}/complete`);
      expect(again.status).toBe(200);
      expect(again.body.data.progress.delivered).toBe(1);
    });

    it("reflects deliveries made elsewhere, e.g. from the delivery sheet", async () => {
      await admin.patch(`/orders/${stops[1].order_id}/status`).send({ status: "Delivered" });
      const res = await (await publicApi()).get(`${API}/route-links/${token}`);
      expect(res.body.data.progress.delivered).toBe(2);
      expect(res.body.data.next_stop_id).toBe(stops[2].id);
    });

    it("lets the driver undo a mistaken tap until money is collected", async () => {
      const api = await publicApi();
      const undo = await api.post(`${API}/route-links/${token}/stops/${stops[0].id}/undo`);
      expect(undo.status).toBe(200);
      expect(undo.body.data.stops[0].status).toBe("Pending");
      expect((await admin.get(`/orders/${stops[0].order_id}`)).body.data.status).toBe("Pending");

      await api.post(`${API}/route-links/${token}/stops/${stops[0].id}/complete`).expect(200);
      const payments = (await admin.get("/payments").query({ month: "2026-12-01" })).body.data;
      const payment = payments.find((p: { order_id: string }) => p.order_id === stops[0].order_id);
      await admin
        .patch(`/payments/${payment.id}`)
        .send({ amount_received: 10, collected_date: DATE, collected_by: "Office" })
        .expect(200);

      const blocked = await api.post(`${API}/route-links/${token}/stops/${stops[0].id}/undo`);
      expectError(blocked, 409);
      expect((await admin.get(`/orders/${stops[0].order_id}`)).body.data.status).toBe("Delivered");
    });

    it("refuses stops that belong to another plan", async () => {
      const fresh = await order(await shop("R-OTHER", 21.19, 72.86));
      const other = await admin.post("/route-plans").send({ order_ids: [fresh], date: DATE });
      expect(other.status).toBe(201);
      const otherStop = other.body.data.plan.stops[0].id;
      const res = await (await publicApi()).post(
        `${API}/route-links/${token}/stops/${otherStop}/complete`,
      );
      expect(res.status).toBe(404);
    });

    it("stops working once the office closes the route", async () => {
      await admin.patch(`/route-plans/${planId}`).send({ status: "Closed" }).expect(200);
      const api = await publicApi();
      expect((await api.get(`${API}/route-links/${token}`)).status).toBe(410);
      expect(
        (await api.post(`${API}/route-links/${token}/stops/${stops[2].id}/complete`)).status,
      ).toBe(410);

      await admin.patch(`/route-plans/${planId}`).send({ status: "Active" }).expect(200);
      expect((await api.get(`${API}/route-links/${token}`)).status).toBe(200);
    });
  });

  it("lists plans with progress for the tracker", async () => {
    const res = await admin.get("/route-plans").query({ date: DATE });
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(2);
    expect(res.body.data[0].progress).toBeDefined();
  });

  it("is guarded by the route_plans permission", async () => {
    const { agent } = await createRoleWithUser(admin, {
      roleName: "Viewer",
      permissions: ["route_plans:view", "orders:view"],
      email: "route.viewer@example.com",
    });
    expect((await agent.get("/route-plans")).status).toBe(200);
    expectError(
      await agent.post("/route-plans").send({ order_ids: [orderIds.near], date: DATE }),
      403,
    );
    expectError(await agent.put("/route-plans/godown").send({ ...GODOWN }), 403);

    const noAccess = await createRoleWithUser(admin, {
      roleName: "Nobody",
      permissions: ["orders:view"],
      email: "route.nobody@example.com",
    });
    expectError(await noAccess.agent.get("/route-plans"), 403);
  });
});
