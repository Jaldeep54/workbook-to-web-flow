import type { Request, Response } from "express";

import { RoutePlan, type IRoutePlan } from "../models/route-plan.model.js";
import {
  completeStop,
  createRoutePlan,
  getGodown,
  getPublicPlan,
  presentPlan,
  presentPlans,
  saveGodown,
  undoStop,
} from "../services/route-plan.service.js";
import { ApiError } from "../utils/api-error.js";
import { created, ok } from "../utils/api-response.js";

/* ------------------------------------------------------- office (authenticated) */

export async function listRoutePlans(req: Request, res: Response) {
  const filter: Record<string, unknown> = {};
  if (req.query.date) filter.plan_date = req.query.date;
  const plans = await RoutePlan.find(filter).sort({ plan_date: -1, created_at: -1 }).limit(200).lean();
  return ok(res, await presentPlans(plans));
}

export async function getRoutePlan(req: Request, res: Response) {
  const plan = await RoutePlan.findById(req.params.id).lean();
  if (!plan) throw ApiError.notFound("Route plan not found");
  return ok(res, await presentPlan(plan, { internal: true }));
}

export async function createPlan(req: Request, res: Response) {
  const body = req.body as {
    order_ids: string[];
    date: string;
    name?: string;
    driver_name?: string;
    driver_phone?: string;
    godown?: { name: string; latitude: number; longitude: number };
  };
  const result = await createRoutePlan({
    orderIds: body.order_ids,
    date: body.date,
    name: body.name,
    driverName: body.driver_name,
    driverPhone: body.driver_phone,
    godown: body.godown,
    actor: req.user ? { id: req.user.id, fullName: req.user.fullName } : null,
  });
  return created(res, result);
}

export async function updateRoutePlan(req: Request, res: Response) {
  const body = req.body as Partial<
    Pick<IRoutePlan, "status" | "driver_name" | "driver_phone">
  >;
  const plan = await RoutePlan.findByIdAndUpdate(
    req.params.id,
    { $set: body },
    { new: true },
  ).lean();
  if (!plan) throw ApiError.notFound("Route plan not found");
  return ok(res, await presentPlan(plan, { internal: true }));
}

export async function deleteRoutePlan(req: Request, res: Response) {
  const result = await RoutePlan.deleteOne({ _id: req.params.id });
  if (result.deletedCount === 0) throw ApiError.notFound("Route plan not found");
  return ok(res, { message: "Route plan deleted. Orders already delivered stay delivered." });
}

export async function readGodown(_req: Request, res: Response) {
  return ok(res, await getGodown());
}

export async function writeGodown(req: Request, res: Response) {
  return ok(res, await saveGodown(req.body));
}

/* ----------------------------------------------- driver (token is the credential) */

/** Never cached: the driver's screen must reflect the latest delivery state. */
function noStore(res: Response) {
  res.setHeader("Cache-Control", "no-store");
}

export async function publicGetRoute(req: Request, res: Response) {
  noStore(res);
  return ok(res, await getPublicPlan(req.params.token));
}

export async function publicCompleteStop(req: Request, res: Response) {
  noStore(res);
  return ok(res, await completeStop(req.params.token, req.params.stopId));
}

export async function publicUndoStop(req: Request, res: Response) {
  noStore(res);
  return ok(res, await undoStop(req.params.token, req.params.stopId));
}
