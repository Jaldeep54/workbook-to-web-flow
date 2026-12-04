import { Router } from "express";
import mongoose from "mongoose";

import { serveShopImage } from "../controllers/misc.controller.js";
import { authenticate } from "../middleware/authenticate.js";
import { asyncHandler } from "../utils/async-handler.js";
import { ok } from "../utils/api-response.js";
import authRoutes from "./auth.routes.js";
import {
  billRouter,
  cashPositionRouter,
  costRouter,
  dashboardRouter,
  deliveryRouter,
  directSaleRouter,
  fieldOpsRouter,
  importRouter,
  labelOrderRouter,
  labelProductRouter,
  labelStockRouter,
  orderRouter,
  paymentRouter,
  productRouter,
  routeLinkRouter,
  routePlanRouter,
  shopAreaRouter,
  shopRouter,
  teamRouter,
} from "./domain.routes.js";
import { permissionRouter, roleRouter, userRouter } from "./rbac.routes.js";

/**
 * The API surface.
 *
 * Only four things are reachable without a token: the health check, login,
 * the signed image URLs (which carry their own HMAC — an `<img>` tag can't
 * send an Authorization header), and driver route links (the unguessable token
 * in the URL is their credential and scopes them to a single route plan). Everything else sits behind `authenticate`
 * and then a per-route permission check.
 */
const router = Router();

router.get(
  "/health",
  asyncHandler(async (_req, res) => {
    const state = mongoose.connection.readyState;
    return ok(res, {
      status: state === 1 ? "ok" : "degraded",
      database: ["disconnected", "connected", "connecting", "disconnecting"][state] ?? "unknown",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  }),
);

router.use("/auth", authRoutes);
router.use("/route-links", routeLinkRouter);
router.get("/files/shop-images/:shopId/:filename", asyncHandler(serveShopImage));

router.use(authenticate);

router.use("/users", userRouter);
router.use("/roles", roleRouter);
router.use("/permissions", permissionRouter);

router.use("/shops", shopRouter);
router.use("/shop-areas", shopAreaRouter);
router.use("/products", productRouter);
router.use("/label-products", labelProductRouter);
router.use("/orders", orderRouter);
router.use("/deliveries", deliveryRouter);
router.use("/payments", paymentRouter);
router.use("/label-orders", labelOrderRouter);
router.use("/labels", labelStockRouter);
router.use("/costs", costRouter);
router.use("/cash-position", cashPositionRouter);
router.use("/dashboard", dashboardRouter);
router.use("/bills", billRouter);
router.use("/import", importRouter);
router.use("/field-ops", fieldOpsRouter);
router.use("/team", teamRouter);
router.use("/direct-sales", directSaleRouter);
router.use("/route-plans", routePlanRouter);

export default router;
