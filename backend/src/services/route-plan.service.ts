import { randomBytes, randomUUID } from "node:crypto";

import { Order, Payment } from "../models/order.model.js";
import {
  AppSetting,
  RoutePlan,
  type IGodown,
  type IRoutePlan,
  type IRouteStop,
} from "../models/route-plan.model.js";
import { Shop } from "../models/shop.model.js";
import { ApiError } from "../utils/api-error.js";
import { round2, todayIso } from "../utils/date.js";
import { setOrderDelivered, setOrderStatus, type Actor } from "./order.service.js";
import { fetchRoadMatrix } from "./road-distance.service.js";
import { haversineMatrix, optimizeRoute } from "./route-optimizer.js";

const GODOWN_KEY = "godown";
/** A shared link keeps working this many days after the plan's delivery date. */
const LINK_GRACE_DAYS = 2;

export type StopStatus = "Pending" | "Delivered" | "Cancelled";

/* ------------------------------------------------------------------ godown */

export async function getGodown(): Promise<IGodown | null> {
  const row = await AppSetting.findOne({ key: GODOWN_KEY }).lean();
  const value = row?.value as Partial<IGodown> | null | undefined;
  if (!value || typeof value.latitude !== "number" || typeof value.longitude !== "number") {
    return null;
  }
  return { name: value.name || "Godown", latitude: value.latitude, longitude: value.longitude };
}

export async function saveGodown(godown: IGodown): Promise<IGodown> {
  await AppSetting.updateOne(
    { key: GODOWN_KEY },
    { $set: { value: godown }, $setOnInsert: { _id: randomUUID() } },
    { upsert: true },
  );
  return godown;
}

/* ---------------------------------------------------------------- creation */

export type SkippedOrder = { order_id: string; shop_name: string | null; reason: string };

export type CreatePlanInput = {
  orderIds: string[];
  date: string;
  name?: string;
  driverName?: string | null;
  driverPhone?: string | null;
  godown?: IGodown | null;
  actor?: Actor | null;
};

function planExpiry(planDate: string): Date {
  const day = new Date(`${planDate}T23:59:59.999Z`);
  day.setUTCDate(day.getUTCDate() + LINK_GRACE_DAYS);
  const minimum = Date.now() + 24 * 60 * 60 * 1000;
  return new Date(Math.max(day.getTime(), minimum));
}

/**
 * Builds the optimized route for a set of orders and stores it behind a new
 * shareable token. Orders that cannot be routed (cancelled, already delivered,
 * or whose shop has no map location) are reported back in `skipped` rather
 * than silently dropped, so the office knows which shops the driver won't see.
 */
export async function createRoutePlan(input: CreatePlanInput) {
  const godown = input.godown ?? (await getGodown());
  if (!godown) {
    throw ApiError.badRequest(
      "Set the godown location first — every route starts from it.",
    );
  }

  const uniqueIds = Array.from(new Set(input.orderIds));
  const orders = await Order.find({ _id: { $in: uniqueIds } }).lean();
  const orderById = new Map(orders.map((o) => [o._id, o]));
  const shops = await Shop.find({ _id: { $in: orders.map((o) => o.shop_id) } }).lean();
  const shopById = new Map(shops.map((s) => [s._id, s]));

  const skipped: SkippedOrder[] = [];
  const routable: Array<{
    order: (typeof orders)[number];
    shop: (typeof shops)[number] & { latitude: number; longitude: number };
  }> = [];

  for (const id of uniqueIds) {
    const order = orderById.get(id);
    if (!order) {
      skipped.push({ order_id: id, shop_name: null, reason: "Order not found" });
      continue;
    }
    const shop = shopById.get(order.shop_id);
    const shopName = shop?.shop_name ?? null;
    if (order.status === "Delivered") {
      skipped.push({ order_id: id, shop_name: shopName, reason: "Already delivered" });
    } else if (order.status === "Cancelled") {
      skipped.push({ order_id: id, shop_name: shopName, reason: "Order is cancelled" });
    } else if (!shop || shop.latitude == null || shop.longitude == null) {
      skipped.push({
        order_id: id,
        shop_name: shopName,
        reason: "Shop has no map location — add it on the shop page",
      });
    } else {
      // Two orders for one shop stay two stops (each must be marked), placed
      // next to each other by the optimizer since they are zero distance apart.
      routable.push({ order, shop: shop as never });
    }
  }

  if (routable.length === 0) {
    throw ApiError.validation(
      "None of the selected orders can be routed",
      skipped.map((s) => ({ field: s.shop_name ?? s.order_id, message: s.reason })),
    );
  }

  const points = routable.map((r) => ({ latitude: r.shop.latitude, longitude: r.shop.longitude }));
  // Real road distances when Google is configured and reachable; otherwise the
  // straight line, so creating a route never depends on the external service.
  const road = await fetchRoadMatrix(godown, points);
  const distances = road?.distance ?? haversineMatrix(godown, points);
  const sequence = optimizeRoute(godown, points, distances);

  let previousIndex = -1;
  let totalKm = 0;
  let totalMin = 0;
  const stops: IRouteStop[] = sequence.map((index, position) => {
    const { order, shop } = routable[index];
    const leg = previousIndex === -1 ? distances.fromStart[index] : distances.between[previousIndex][index];
    const minutes = road
      ? previousIndex === -1
        ? road.duration.fromStart[index]
        : road.duration.between[previousIndex][index]
      : null;
    totalKm += leg;
    if (minutes != null) totalMin += minutes;
    previousIndex = index;
    return {
      _id: randomUUID(),
      sequence: position + 1,
      order_id: order._id,
      shop_id: shop._id,
      order_no: order.order_no,
      shop_name: shop.shop_name,
      label_name: shop.label_name ?? null,
      address: shop.address ?? null,
      mobile: shop.mobile ?? null,
      latitude: shop.latitude,
      longitude: shop.longitude,
      total_qty: order.total_qty ?? 0,
      distance_from_previous_km: round2(leg),
      duration_from_previous_min: minutes == null ? null : Math.round(minutes),
      completed_at: null,
    };
  });

  const plan = await RoutePlan.create({
    token: randomBytes(24).toString("base64url"),
    name: input.name?.trim() || `Route for ${input.date}`,
    plan_date: input.date,
    driver_name: input.driverName?.trim() || null,
    driver_phone: input.driverPhone?.trim() || null,
    godown,
    stops,
    total_distance_km: round2(totalKm),
    total_duration_min: road ? Math.round(totalMin) : null,
    distance_source: road ? "road" : "straight",
    status: "Active",
    expires_at: planExpiry(input.date),
    created_by: input.actor?.fullName ?? null,
    created_by_user_id: input.actor?.id ?? null,
  });

  return { plan: await presentPlan(plan.toObject() as IRoutePlan, { internal: true }), skipped };
}

/* ------------------------------------------------------------ presentation */

type PresentOptions = {
  /** Office view: includes the secret token and audit fields. */
  internal?: boolean;
  orderStatuses?: Map<string, StopStatus>;
};

async function orderStatusesFor(plans: IRoutePlan[]): Promise<Map<string, StopStatus>> {
  const ids = plans.flatMap((p) => p.stops.map((s) => s.order_id));
  if (ids.length === 0) return new Map();
  const orders = await Order.find({ _id: { $in: ids } }, { status: 1 }).lean();
  return new Map(orders.map((o) => [o._id, o.status as StopStatus]));
}

export function summarize(statuses: StopStatus[]) {
  const total = statuses.length;
  const delivered = statuses.filter((s) => s === "Delivered").length;
  const cancelled = statuses.filter((s) => s === "Cancelled").length;
  const pending = total - delivered - cancelled;
  const settled = delivered + cancelled;
  return {
    total,
    delivered,
    pending,
    cancelled,
    percent: total === 0 ? 0 : Math.round((delivered / total) * 100),
    state: (settled === total ? "Completed" : delivered > 0 ? "In progress" : "Not started") as
      | "Completed"
      | "In progress"
      | "Not started",
  };
}

export async function presentPlan(plan: IRoutePlan, options: PresentOptions = {}) {
  const statuses = options.orderStatuses ?? (await orderStatusesFor([plan]));
  return shape(plan, statuses, Boolean(options.internal));
}

export async function presentPlans(plans: IRoutePlan[]) {
  const statuses = await orderStatusesFor(plans);
  return plans.map((plan) => shape(plan, statuses, true));
}

function shape(plan: IRoutePlan, statuses: Map<string, StopStatus>, internal: boolean) {
  const stops = [...plan.stops]
    .sort((a, b) => a.sequence - b.sequence)
    .map((stop) => {
      const status = statuses.get(stop.order_id) ?? "Pending";
      return {
        id: stop._id,
        sequence: stop.sequence,
        order_id: internal ? stop.order_id : undefined,
        shop_id: internal ? stop.shop_id : undefined,
        order_no: stop.order_no,
        shop_name: stop.shop_name,
        label_name: stop.label_name,
        address: stop.address,
        mobile: stop.mobile,
        latitude: stop.latitude,
        longitude: stop.longitude,
        total_qty: stop.total_qty,
        distance_from_previous_km: stop.distance_from_previous_km,
        duration_from_previous_min: stop.duration_from_previous_min ?? null,
        status,
        completed_at: stop.completed_at,
      };
    });

  const progress = summarize(stops.map((s) => s.status));
  const next = stops.find((s) => s.status === "Pending");
  const expired = plan.expires_at.getTime() < Date.now();

  return {
    id: plan._id,
    ...(internal ? { token: plan.token } : {}),
    name: plan.name,
    plan_date: plan.plan_date,
    driver_name: plan.driver_name,
    driver_phone: internal ? plan.driver_phone : undefined,
    godown: plan.godown,
    stops,
    total_distance_km: plan.total_distance_km,
    total_duration_min: plan.total_duration_min ?? null,
    distance_source: plan.distance_source ?? "straight",
    status: plan.status,
    expired,
    expires_at: plan.expires_at,
    progress,
    next_stop_id: next?.id ?? null,
    ...(internal
      ? { created_by: plan.created_by, created_at: plan.created_at, updated_at: plan.updated_at }
      : {}),
  };
}

/* ------------------------------------------------------------ driver actions */

async function planForToken(token: string): Promise<IRoutePlan> {
  const plan = await RoutePlan.findOne({ token }).lean();
  // The same answer for "no such link" and a malformed token: nothing to learn.
  if (!plan) throw ApiError.notFound("This route link is not valid");
  return plan;
}

/** A link that has been closed by the office or has outlived its date. */
function assertLinkOpen(plan: IRoutePlan) {
  if (plan.status === "Closed") {
    throw new ApiError(410, "ROUTE_CLOSED", "This route has been closed by the office");
  }
  if (plan.expires_at.getTime() < Date.now()) {
    throw new ApiError(410, "ROUTE_EXPIRED", "This route link has expired");
  }
}

export async function getPublicPlan(token: string) {
  const plan = await planForToken(token);
  assertLinkOpen(plan);
  return presentPlan(plan);
}

function driverActor(plan: IRoutePlan): Actor {
  return { id: null, fullName: plan.driver_name ? `${plan.driver_name} (driver)` : "Driver" };
}

/** The driver taps OK: the order becomes Delivered, with its delivery and payment. */
export async function completeStop(token: string, stopId: string) {
  const plan = await planForToken(token);
  assertLinkOpen(plan);
  const stop = plan.stops.find((s) => s._id === stopId);
  if (!stop) throw ApiError.notFound("Stop not found on this route");

  const order = await Order.findById(stop.order_id).lean();
  if (!order) throw ApiError.notFound("The order for this stop no longer exists");
  if (order.status === "Cancelled") {
    throw ApiError.conflict("This order was cancelled — nothing to deliver here");
  }

  if (order.status !== "Delivered") {
    // Keep the order on its scheduled delivery date so it stays on the same
    // Delivery sheet it was planned from, whatever day the driver taps OK.
    await setOrderDelivered(
      order._id,
      order.delivery_date ?? plan.plan_date ?? todayIso(),
      driverActor(plan),
    );
  }

  await RoutePlan.updateOne(
    { _id: plan._id, "stops._id": stopId, "stops.completed_at": null },
    { $set: { "stops.$.completed_at": new Date() } },
  );

  return presentPlan((await RoutePlan.findById(plan._id).lean())!);
}

/** Undo for a mistaken tap — refused once money has been collected against it. */
export async function undoStop(token: string, stopId: string) {
  const plan = await planForToken(token);
  assertLinkOpen(plan);
  const stop = plan.stops.find((s) => s._id === stopId);
  if (!stop) throw ApiError.notFound("Stop not found on this route");

  const order = await Order.findById(stop.order_id).lean();
  if (!order) throw ApiError.notFound("The order for this stop no longer exists");

  if (order.status === "Delivered") {
    const collected = await Payment.exists({
      order_id: order._id,
      amount_received: { $gt: 0 },
    });
    if (collected) {
      throw ApiError.conflict(
        "Payment has already been collected for this delivery — ask the office to change it",
      );
    }
    await setOrderStatus(order._id, "Pending", order.delivery_date);
  }

  await RoutePlan.updateOne(
    { _id: plan._id, "stops._id": stopId },
    { $set: { "stops.$.completed_at": null } },
  );

  return presentPlan((await RoutePlan.findById(plan._id).lean())!);
}
