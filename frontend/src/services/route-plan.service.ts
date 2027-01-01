import { api } from "./api-client";

/**
 * Delivery route plans. `routePlansApi` is the office side (signed in);
 * `routeLinkApi` is the driver's side and works without any login — the token
 * in the shared link is the credential.
 */
export type StopStatus = "Pending" | "Delivered" | "Cancelled";

export type RouteStop = {
  id: string;
  sequence: number;
  order_id?: string;
  shop_id?: string;
  order_no: number;
  shop_name: string;
  label_name: string | null;
  address: string | null;
  mobile: string | null;
  latitude: number;
  longitude: number;
  total_qty: number;
  distance_from_previous_km: number;
  /** Drive minutes from the previous stop; null on plans made without road data. */
  duration_from_previous_min?: number | null;
  status: StopStatus;
  completed_at: string | null;
};

export type RouteProgress = {
  total: number;
  delivered: number;
  pending: number;
  cancelled: number;
  percent: number;
  state: "Not started" | "In progress" | "Completed";
};

export type Godown = { name: string; latitude: number; longitude: number };

export type RoutePlan = {
  id: string;
  /** Present on the office view only. */
  token?: string;
  name: string;
  plan_date: string;
  driver_name: string | null;
  driver_phone?: string | null;
  godown: Godown;
  stops: RouteStop[];
  total_distance_km: number;
  total_duration_min?: number | null;
  /** "road" when optimised on Google road distances, "straight" on the straight line. */
  distance_source?: "road" | "straight";
  status: "Active" | "Closed";
  expired: boolean;
  expires_at: string;
  progress: RouteProgress;
  next_stop_id: string | null;
  created_by?: string | null;
  created_at?: string;
};

export type SkippedOrder = { order_id: string; shop_name: string | null; reason: string };

export type CreateRoutePlanInput = {
  order_ids: string[];
  date: string;
  name?: string;
  driver_name?: string;
  driver_phone?: string;
  godown?: Godown;
};

export const routePlansApi = {
  list: (date?: string) => api.get<RoutePlan[]>("/route-plans", { date }),
  get: (id: string) => api.get<RoutePlan>(`/route-plans/${id}`),
  create: (input: CreateRoutePlanInput) =>
    api.post<{ plan: RoutePlan; skipped: SkippedOrder[] }>("/route-plans", input),
  update: (
    id: string,
    patch: {
      status?: "Active" | "Closed";
      driver_name?: string | null;
      driver_phone?: string | null;
    },
  ) => api.patch<RoutePlan>(`/route-plans/${id}`, patch),
  remove: (id: string) => api.delete<{ message: string }>(`/route-plans/${id}`),
  godown: () => api.get<Godown | null>("/route-plans/godown"),
  saveGodown: (godown: Godown) => api.put<Godown>("/route-plans/godown", godown),
};

export const routeLinkApi = {
  get: (token: string) => api.get<RoutePlan>(`/route-links/${token}`),
  complete: (token: string, stopId: string) =>
    api.post<RoutePlan>(`/route-links/${token}/stops/${stopId}/complete`),
  undo: (token: string, stopId: string) =>
    api.post<RoutePlan>(`/route-links/${token}/stops/${stopId}/undo`),
};

/** The page a driver opens from the WhatsApp message. */
export const routeLinkUrl = (token: string) => `${window.location.origin}/route/${token}`;

/**
 * A `wa.me` link carrying the message. With a driver number it opens that
 * chat directly; without one WhatsApp lets the sender pick the contact.
 * A bare 10-digit number is assumed to be Indian (+91).
 */
export function whatsappShareUrl(plan: RoutePlan, phone?: string | null): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  const full = digits.length === 10 ? `91${digits}` : digits;
  const link = routeLinkUrl(plan.token ?? "");
  const text = [
    `Hello${plan.driver_name ? ` ${plan.driver_name}` : ""},`,
    `Here is your delivery route for ${plan.plan_date}: ${plan.stops.length} stops, about ${plan.total_distance_km} km.`,
    `Open it, follow the order shown, and tap OK after each delivery:`,
    link,
  ].join("\n");
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}
