import { Router } from "express";
import multer from "multer";

import { env } from "../config/env.js";
import { RESOURCES } from "../config/permissions.js";
import * as catalogue from "../controllers/catalogue.controller.js";
import * as dashboard from "../controllers/dashboard.controller.js";
import * as deliveries from "../controllers/delivery.controller.js";
import * as directSales from "../controllers/direct-sale.controller.js";
import * as fieldOps from "../controllers/field-ops.controller.js";
import * as finance from "../controllers/finance.controller.js";
import * as labels from "../controllers/label.controller.js";
import * as misc from "../controllers/misc.controller.js";
import * as orders from "../controllers/order.controller.js";
import * as payments from "../controllers/payment.controller.js";
import * as routePlans from "../controllers/route-plan.controller.js";
import * as shops from "../controllers/shop.controller.js";
import * as team from "../controllers/team.controller.js";
import { authorize, authorizeAny } from "../middleware/authorize.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../utils/async-handler.js";
import { idParam, listQuery } from "../validators/common.validator.js";
import {
  billsSchema,
  changeMoneyPaidSchema,
  costCreateSchema,
  costUpdateSchema,
  dashboardQuery,
  deliveryCreateSchema,
  deliverySheetQuery,
  deliveryUpdateSchema,
  directSaleCreateSchema,
  directSaleListQuery,
  directSaleUpdateSchema,
  dueDatesQuery,
  fieldShopsQuery,
  godownSchema,
  grantAccessSchema,
  investmentSchema,
  labelOrderBulkSchema,
  labelOrderCreateSchema,
  labelProductCreateSchema,
  labelStockEditSchema,
  labelProductUpdateSchema,
  labelSuggestionQuery,
  makePaymentSchema,
  moneyChangeUpdateSchema,
  monthListQuery,
  orderCreateSchema,
  orderListQuery,
  orderStatusSchema,
  orderUpdateSchema,
  paymentListQuery,
  paymentUpdateSchema,
  pahelReceiptSchema,
  payoutSchema,
  priceChangeListQuery,
  productCreateSchema,
  productUpdateSchema,
  routePlanCreateSchema,
  routePlanListQuery,
  routePlanUpdateSchema,
  routeStopParams,
  routeTokenParams,
  shopAnalysisQuery,
  shopAreaDeleteQuery,
  shopAreaSchema,
  shopBodySchema,
  shopListQuery,
  shopUpdateSchema,
  teamActivityQuery,
  teamCollectionParams,
  teamKindParams,
  teamMemberParams,
  teamShopParams,
  teamShopsQuery,
} from "../validators/domain.validator.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_BYTES },
});

const fieldOperationAccess = [
  { resource: RESOURCES.fieldOperations, action: "view" },
  { resource: RESOURCES.fieldOperationsShops, action: "view" },
  { resource: RESOURCES.fieldOperationsDelivery, action: "view" },
  { resource: RESOURCES.fieldOperationsOrders, action: "view" },
  { resource: RESOURCES.fieldOperationsPayments, action: "view" },
];

/* ------------------------------------------------------------------- shops */

export const shopRouter = Router();

shopRouter.get(
  "/",
  authorizeAny([
    { resource: RESOURCES.shops, action: "view" },
    { resource: RESOURCES.fieldOperationsDelivery, action: "view" },
    { resource: RESOURCES.fieldOperationsOrders, action: "view" },
  ]),
  validate({ query: shopListQuery }),
  asyncHandler(shops.listShops),
);
shopRouter.get("/next-code", authorize(RESOURCES.shops, "create"), asyncHandler(shops.getNextShopCode));
shopRouter.get(
  "/products",
  authorizeAny([
    { resource: RESOURCES.shops, action: "view" },
    { resource: RESOURCES.fieldOperationsOrders, action: "view" },
  ]),
  asyncHandler(shops.listShopProducts),
);
/** People a shop can be "Handled by" — see the controller for who qualifies. */
shopRouter.get("/handlers", authorize(RESOURCES.shops, "view"), asyncHandler(shops.listShopHandlers));
/** People a shop's "Salesperson" can be — users of salesperson roles. */
shopRouter.get(
  "/salespersons",
  authorize(RESOURCES.shops, "view"),
  asyncHandler(shops.listShopSalespersons),
);
shopRouter.post(
  "/",
  authorize(RESOURCES.shops, "create"),
  validate({ body: shopBodySchema }),
  asyncHandler(shops.createShop),
);
shopRouter.get(
  "/:id",
  authorize(RESOURCES.shops, "view"),
  validate({ params: idParam }),
  asyncHandler(shops.getShop),
);
/** Shop Info in Field Operations reads these two as well, hence either grant. */
const shopInfoAccess = authorizeAny([
  { resource: RESOURCES.shops, action: "view" },
  { resource: RESOURCES.fieldOperations, action: "view" },
  { resource: RESOURCES.fieldOperationsShops, action: "view" },
  { resource: RESOURCES.fieldOperationsOrders, action: "view" },
]);

shopRouter.get(
  "/:id/analysis",
  shopInfoAccess,
  validate({ params: idParam, query: shopAnalysisQuery }),
  asyncHandler(shops.getShopAnalysis),
);
shopRouter.get(
  "/:id/history",
  shopInfoAccess,
  validate({ params: idParam }),
  asyncHandler(shops.getShopHistory),
);
shopRouter.patch(
  "/:id",
  authorize(RESOURCES.shops, "update"),
  validate({ params: idParam, body: shopUpdateSchema }),
  asyncHandler(shops.updateShop),
);
shopRouter.post(
  "/:id/image",
  authorize(RESOURCES.shops, "update"),
  upload.single("image"),
  validate({ params: idParam }),
  asyncHandler(shops.uploadShopImage),
);
shopRouter.delete(
  "/:id/image",
  authorize(RESOURCES.shops, "update"),
  validate({ params: idParam }),
  asyncHandler(shops.removeShopImage),
);
/** The UI's "Delete shop" — deactivates, keeping the shop's history. */
shopRouter.post(
  "/:id/deactivate",
  authorize(RESOURCES.shops, "delete"),
  validate({ params: idParam }),
  asyncHandler(shops.deactivateShop),
);
shopRouter.delete(
  "/:id",
  authorize(RESOURCES.shops, "manage"),
  validate({ params: idParam }),
  asyncHandler(shops.deleteShop),
);

/* -------------------------------------------------------------- shop areas */

export const shopAreaRouter = Router();

shopAreaRouter.get(
  "/",
  authorizeAny([
    { resource: RESOURCES.shopAreas, action: "view" },
    ...fieldOperationAccess,
  ]),
  asyncHandler(shops.listShopAreas),
);
shopAreaRouter.post(
  "/",
  authorize(RESOURCES.shopAreas, "create"),
  validate({ body: shopAreaSchema }),
  asyncHandler(shops.upsertShopArea),
);
shopAreaRouter.patch(
  "/:id",
  authorize(RESOURCES.shopAreas, "update"),
  validate({ params: idParam, body: shopAreaSchema }),
  asyncHandler(shops.updateShopArea),
);
shopAreaRouter.delete(
  "/:id",
  authorize(RESOURCES.shopAreas, "delete"),
  validate({ params: idParam, query: shopAreaDeleteQuery }),
  asyncHandler(shops.deleteShopArea),
);

/* ---------------------------------------------------------------- products */

export const productRouter = Router();

productRouter.get(
  "/",
  authorizeAny([
    { resource: RESOURCES.products, action: "view" },
    { resource: RESOURCES.fieldOperationsShops, action: "view" },
    { resource: RESOURCES.fieldOperationsDelivery, action: "view" },
    { resource: RESOURCES.fieldOperationsOrders, action: "view" },
  ]),
  asyncHandler(catalogue.listProducts),
);
productRouter.post(
  "/",
  authorize(RESOURCES.products, "create"),
  validate({ body: productCreateSchema }),
  asyncHandler(catalogue.createProduct),
);
productRouter.patch(
  "/:id",
  authorize(RESOURCES.products, "update"),
  validate({ params: idParam, body: productUpdateSchema }),
  asyncHandler(catalogue.updateProduct),
);
productRouter.delete(
  "/:id",
  authorize(RESOURCES.products, "delete"),
  validate({ params: idParam }),
  asyncHandler(catalogue.deleteProduct),
);

productRouter.get(
  "/price-changes",
  authorize(RESOURCES.products, "view"),
  validate({ query: priceChangeListQuery }),
  asyncHandler(catalogue.listPriceChanges),
);

export const labelProductRouter = Router();

labelProductRouter.get(
  "/",
  authorize(RESOURCES.labelProducts, "view"),
  asyncHandler(catalogue.listLabelProducts),
);
labelProductRouter.post(
  "/",
  authorize(RESOURCES.labelProducts, "create"),
  validate({ body: labelProductCreateSchema }),
  asyncHandler(catalogue.createLabelProduct),
);
labelProductRouter.patch(
  "/:id",
  authorize(RESOURCES.labelProducts, "update"),
  validate({ params: idParam, body: labelProductUpdateSchema }),
  asyncHandler(catalogue.updateLabelProduct),
);
labelProductRouter.delete(
  "/:id",
  authorize(RESOURCES.labelProducts, "delete"),
  validate({ params: idParam }),
  asyncHandler(catalogue.deleteLabelProduct),
);

/* ------------------------------------------------------------------ orders */

export const orderRouter = Router();

orderRouter.get(
  "/",
  authorizeAny([
    { resource: RESOURCES.orders, action: "view" },
    { resource: RESOURCES.fieldOperationsOrders, action: "view" },
  ]),
  validate({ query: orderListQuery }),
  asyncHandler(orders.listOrders),
);
orderRouter.get(
  "/delivery-sheet",
  authorizeAny([
    { resource: RESOURCES.orders, action: "view" },
    { resource: RESOURCES.fieldOperationsDelivery, action: "view" },
  ]),
  validate({ query: deliverySheetQuery }),
  asyncHandler(orders.deliverySheet),
);
orderRouter.get(
  "/due-dates",
  authorizeAny([
    { resource: RESOURCES.orders, action: "view" },
    { resource: RESOURCES.fieldOperationsDelivery, action: "view" },
  ]),
  validate({ query: dueDatesQuery }),
  asyncHandler(orders.deliveryDueDates),
);
orderRouter.get(
  "/next-no",
  authorizeAny([
    { resource: RESOURCES.orders, action: "create" },
    { resource: RESOURCES.fieldOperationsOrders, action: "view" },
  ]),
  asyncHandler(orders.getNextOrderNo),
);
orderRouter.post(
  "/",
  authorizeAny([
    { resource: RESOURCES.orders, action: "create" },
    { resource: RESOURCES.fieldOperationsOrders, action: "view" },
  ]),
  validate({ body: orderCreateSchema }),
  asyncHandler(orders.createOrder),
);
orderRouter.get(
  "/:id",
  authorize(RESOURCES.orders, "view"),
  validate({ params: idParam }),
  asyncHandler(orders.getOrder),
);
orderRouter.put(
  "/:id",
  authorize(RESOURCES.orders, "update"),
  validate({ params: idParam, body: orderUpdateSchema }),
  asyncHandler(orders.updateOrder),
);
/** Status changes cascade into deliveries and payments — hence `manage`. */
orderRouter.patch(
  "/:id/status",
  authorizeAny([
    { resource: RESOURCES.orders, action: "manage" },
    { resource: RESOURCES.fieldOperationsDelivery, action: "view" },
  ]),
  validate({ params: idParam, body: orderStatusSchema }),
  asyncHandler(orders.changeOrderStatus),
);
orderRouter.delete(
  "/:id",
  authorize(RESOURCES.orders, "delete"),
  validate({ params: idParam }),
  asyncHandler(orders.deleteOrder),
);

/* -------------------------------------------------------------- deliveries */

export const deliveryRouter = Router();

deliveryRouter.get(
  "/",
  authorize(RESOURCES.deliveries, "view"),
  validate({ query: monthListQuery }),
  asyncHandler(deliveries.listDeliveries),
);
deliveryRouter.post(
  "/",
  authorize(RESOURCES.deliveries, "create"),
  validate({ body: deliveryCreateSchema }),
  asyncHandler(deliveries.createDelivery),
);
deliveryRouter.get(
  "/:id",
  authorize(RESOURCES.deliveries, "view"),
  validate({ params: idParam }),
  asyncHandler(deliveries.getDelivery),
);
deliveryRouter.patch(
  "/:id",
  authorize(RESOURCES.deliveries, "update"),
  validate({ params: idParam, body: deliveryUpdateSchema }),
  asyncHandler(deliveries.updateDelivery),
);
deliveryRouter.delete(
  "/:id",
  authorize(RESOURCES.deliveries, "delete"),
  validate({ params: idParam }),
  asyncHandler(deliveries.deleteDelivery),
);

/* ---------------------------------------------------------------- payments */

export const paymentRouter = Router();

paymentRouter.get(
  "/",
  authorizeAny([
    { resource: RESOURCES.payments, action: "view" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
    { resource: RESOURCES.fieldOperations, action: "view" },
  ]),
  validate({ query: paymentListQuery }),
  asyncHandler(payments.listPayments),
);
/** People a payment can be "Collected by" — see the controller for who qualifies. */
paymentRouter.get(
  "/collectors",
  authorizeAny([
    { resource: RESOURCES.payments, action: "view" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
    { resource: RESOURCES.fieldOperations, action: "view" },
  ]),
  asyncHandler(payments.listCollectors),
);
paymentRouter.get(
  "/change-money",
  authorizeAny([
    { resource: RESOURCES.payments, action: "view" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
    { resource: RESOURCES.fieldOperations, action: "view" },
  ]),
  validate({ query: monthListQuery }),
  asyncHandler(payments.listMoneyChanges),
);
paymentRouter.patch(
  "/change-money/:id",
  authorizeAny([
    { resource: RESOURCES.payments, action: "update" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
    { resource: RESOURCES.fieldOperations, action: "view" },
  ]),
  validate({ params: idParam, body: moneyChangeUpdateSchema }),
  asyncHandler(payments.updateMoneyChange),
);
paymentRouter.get(
  "/:id",
  authorizeAny([
    { resource: RESOURCES.payments, action: "view" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
    { resource: RESOURCES.fieldOperations, action: "view" },
  ]),
  validate({ params: idParam }),
  asyncHandler(payments.getPayment),
);
paymentRouter.patch(
  "/:id",
  authorizeAny([
    { resource: RESOURCES.payments, action: "update" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
    { resource: RESOURCES.fieldOperations, action: "view" },
  ]),
  validate({ params: idParam, body: paymentUpdateSchema }),
  asyncHandler(payments.updatePayment),
);

/* ------------------------------------------------------------ label orders */

export const labelOrderRouter = Router();

labelOrderRouter.get(
  "/",
  authorize(RESOURCES.labelOrders, "view"),
  validate({ query: monthListQuery }),
  asyncHandler(labels.listLabelOrders),
);
labelOrderRouter.post(
  "/",
  authorize(RESOURCES.labelOrders, "create"),
  validate({ body: labelOrderCreateSchema }),
  asyncHandler(labels.createLabelOrder),
);
labelOrderRouter.post(
  "/bulk",
  authorize(RESOURCES.labelOrders, "create"),
  validate({ body: labelOrderBulkSchema }),
  asyncHandler(labels.createLabelOrdersBulk),
);
labelOrderRouter.delete(
  "/:id",
  authorize(RESOURCES.labelOrders, "delete"),
  validate({ params: idParam }),
  asyncHandler(labels.deleteLabelOrder),
);

export const labelStockRouter = Router();

labelStockRouter.get("/stock", authorize(RESOURCES.labelStock, "view"), asyncHandler(labels.getLabelStock));
labelStockRouter.put(
  "/stock",
  authorize(RESOURCES.labelOrders, "update"),
  validate({ body: labelStockEditSchema }),
  asyncHandler(labels.updateLabelStock),
);
labelStockRouter.get(
  "/stock-summary",
  authorize(RESOURCES.labelStock, "view"),
  asyncHandler(labels.getLabelStockSummary),
);
labelStockRouter.get(
  "/pahel",
  authorize(RESOURCES.labelStock, "view"),
  asyncHandler(labels.getPahelStock),
);
labelStockRouter.post(
  "/pahel/receipts",
  authorize(RESOURCES.labelOrders, "create"),
  validate({ body: pahelReceiptSchema }),
  asyncHandler(labels.createPahelReceipt),
);
labelStockRouter.delete(
  "/pahel/receipts/:id",
  authorize(RESOURCES.labelOrders, "delete"),
  validate({ params: idParam }),
  asyncHandler(labels.deletePahelReceipt),
);
labelStockRouter.get(
  "/suggestions",
  authorize(RESOURCES.labelStock, "view"),
  validate({ query: labelSuggestionQuery }),
  asyncHandler(labels.getLabelSuggestions),
);

/* ------------------------------------------------------- costs & cash flow */

export const costRouter = Router();

costRouter.get(
  "/",
  authorize(RESOURCES.costs, "view"),
  validate({ query: monthListQuery }),
  asyncHandler(finance.listCosts),
);
costRouter.post(
  "/",
  authorize(RESOURCES.costs, "create"),
  validate({ body: costCreateSchema }),
  asyncHandler(finance.createCost),
);
costRouter.patch(
  "/:id",
  authorize(RESOURCES.costs, "update"),
  validate({ params: idParam, body: costUpdateSchema }),
  asyncHandler(finance.updateCost),
);
costRouter.delete(
  "/:id",
  authorize(RESOURCES.costs, "delete"),
  validate({ params: idParam }),
  asyncHandler(finance.deleteCost),
);

export const cashPositionRouter = Router();

cashPositionRouter.get(
  "/summary",
  authorize(RESOURCES.cashPosition, "view"),
  asyncHandler(finance.getCashPosition),
);
cashPositionRouter.get(
  "/investments",
  authorize(RESOURCES.cashPosition, "view"),
  validate({ query: listQuery }),
  asyncHandler(finance.listInvestments),
);
cashPositionRouter.post(
  "/investments",
  authorize(RESOURCES.cashPosition, "create"),
  validate({ body: investmentSchema }),
  asyncHandler(finance.createInvestment),
);
cashPositionRouter.delete(
  "/investments/:id",
  authorize(RESOURCES.cashPosition, "delete"),
  validate({ params: idParam }),
  asyncHandler(finance.deleteInvestment),
);
cashPositionRouter.get(
  "/payouts",
  authorize(RESOURCES.cashPosition, "view"),
  validate({ query: listQuery }),
  asyncHandler(finance.listPayouts),
);
cashPositionRouter.post(
  "/payouts",
  authorize(RESOURCES.cashPosition, "create"),
  validate({ body: payoutSchema }),
  asyncHandler(finance.createPayout),
);
cashPositionRouter.delete(
  "/payouts/:id",
  authorize(RESOURCES.cashPosition, "delete"),
  validate({ params: idParam }),
  asyncHandler(finance.deletePayout),
);

/* --------------------------------------------------------------- dashboard */

export const dashboardRouter = Router();

dashboardRouter.get(
  "/summary",
  authorize(RESOURCES.dashboard, "view"),
  validate({ query: dashboardQuery }),
  asyncHandler(dashboard.getSummary),
);
dashboardRouter.get(
  "/available-months",
  authorize(RESOURCES.dashboard, "view"),
  asyncHandler(dashboard.getAvailableMonths),
);
dashboardRouter.get(
  "/order-qty-by-product",
  authorize(RESOURCES.reports, "view"),
  asyncHandler(dashboard.getOrderQtyByProduct),
);
dashboardRouter.get(
  "/sku-opportunity",
  authorize(RESOURCES.skuOpportunity, "view"),
  asyncHandler(dashboard.getSkuOpportunity),
);

/* -------------------------------------------------------- field operations */

export const fieldOpsRouter = Router();

fieldOpsRouter.get(
  "/shops",
  authorizeAny(fieldOperationAccess),
  validate({ query: fieldShopsQuery }),
  asyncHandler(fieldOps.listFieldShops),
);
fieldOpsRouter.get(
  "/collectors",
  authorizeAny([
    { resource: RESOURCES.fieldOperations, action: "view" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
  ]),
  asyncHandler(fieldOps.listFieldCollectors),
);
fieldOpsRouter.get(
  "/shops/:id/pending",
  authorizeAny([
    { resource: RESOURCES.fieldOperations, action: "view" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
    { resource: RESOURCES.payments, action: "update" },
  ]),
  validate({ params: idParam }),
  asyncHandler(fieldOps.getPendingPayments),
);
fieldOpsRouter.get(
  "/shops/:id/payments",
  authorizeAny([
    { resource: RESOURCES.fieldOperations, action: "view" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
    { resource: RESOURCES.payments, action: "update" },
  ]),
  validate({ params: idParam }),
  asyncHandler(fieldOps.listShopPayments),
);
fieldOpsRouter.get(
  "/shops/:id/collections",
  authorizeAny([
    { resource: RESOURCES.payments, action: "view" },
    { resource: RESOURCES.payments, action: "update" },
    { resource: RESOURCES.fieldOperations, action: "view" },
    { resource: RESOURCES.fieldOperationsShops, action: "view" },
    { resource: RESOURCES.fieldOperationsOrders, action: "view" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
  ]),
  validate({ params: idParam }),
  asyncHandler(fieldOps.listShopCollections),
);
/** Make Payment — applies the submitted per-bill allocations. */
fieldOpsRouter.post(
  "/shops/:id/collections",
  authorizeAny([
    { resource: RESOURCES.fieldOperations, action: "create" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
    { resource: RESOURCES.payments, action: "update" },
    { resource: RESOURCES.fieldOperations, action: "view" },
  ]),
  validate({ params: idParam, body: makePaymentSchema }),
  asyncHandler(fieldOps.makePayment),
);
/** Reversing a collection rewrites payments, so it needs payments:update. */
fieldOpsRouter.delete(
  "/collections/:id",
  authorizeAny([
    { resource: RESOURCES.payments, action: "update" },
    { resource: RESOURCES.fieldOperationsPayments, action: "view" },
    { resource: RESOURCES.fieldOperations, action: "view" },
  ]),
  validate({ params: idParam }),
  asyncHandler(fieldOps.deleteCollection),
);

/* ---------------------------------------- manager & salesperson dashboards */

/** `:kind` is "managers" or "salespersons"; each is guarded by its own permission. */
export const teamRouter = Router();

teamRouter.get(
  "/:kind",
  validate({ params: teamKindParams }),
  team.authorizeTeam("view"),
  asyncHandler(team.listMembers),
);
teamRouter.patch(
  "/:kind/change-money/:id",
  validate({ params: teamCollectionParams, body: changeMoneyPaidSchema }),
  team.authorizeTeam("update"),
  asyncHandler(team.setChangeMoneyPaid),
);
teamRouter.get(
  "/:kind/:userId",
  validate({ params: teamMemberParams }),
  team.authorizeTeam("view"),
  asyncHandler(team.getMember),
);
teamRouter.get(
  "/:kind/:userId/activity",
  validate({ params: teamMemberParams, query: teamActivityQuery }),
  team.authorizeTeam("view"),
  asyncHandler(team.memberActivity),
);
teamRouter.get(
  "/:kind/:userId/shops",
  validate({ params: teamMemberParams, query: teamShopsQuery }),
  team.authorizeTeam("view"),
  asyncHandler(team.memberShops),
);
teamRouter.post(
  "/:kind/:userId/shops",
  validate({ params: teamMemberParams, body: grantAccessSchema }),
  team.authorizeTeam("update"),
  asyncHandler(team.grantShopAccess),
);
teamRouter.delete(
  "/:kind/:userId/shops/:shopId",
  validate({ params: teamShopParams }),
  team.authorizeTeam("update"),
  asyncHandler(team.revokeShopAccess),
);

/* ------------------------------------------------------- bills and imports */

export const billRouter = Router();

billRouter.post(
  "/",
  authorizeAny([
    { resource: RESOURCES.bills, action: "create" },
    { resource: RESOURCES.fieldOperationsDelivery, action: "view" },
  ]),
  validate({ body: billsSchema }),
  asyncHandler(misc.generateBills),
);

export const importRouter = Router();

importRouter.post(
  "/workbook",
  authorize(RESOURCES.imports, "create"),
  upload.single("workbook"),
  asyncHandler(misc.uploadWorkbook),
);

/* -------------------------------------------------------- direct selling */

export const directSaleRouter = Router();

directSaleRouter.get(
  "/",
  authorize(RESOURCES.directSelling, "view"),
  validate({ query: directSaleListQuery }),
  asyncHandler(directSales.listDirectSales),
);
directSaleRouter.post(
  "/",
  authorize(RESOURCES.directSelling, "create"),
  validate({ body: directSaleCreateSchema }),
  asyncHandler(directSales.createDirectSale),
);
directSaleRouter.patch(
  "/:id",
  authorize(RESOURCES.directSelling, "update"),
  validate({ params: idParam, body: directSaleUpdateSchema }),
  asyncHandler(directSales.updateDirectSale),
);
directSaleRouter.delete(
  "/:id",
  authorize(RESOURCES.directSelling, "delete"),
  validate({ params: idParam }),
  asyncHandler(directSales.deleteDirectSale),
);

/* ------------------------------------------------------------ route plans */

export const routePlanRouter = Router();

routePlanRouter.get(
  "/",
  authorize(RESOURCES.routePlans, "view"),
  validate({ query: routePlanListQuery }),
  asyncHandler(routePlans.listRoutePlans),
);
routePlanRouter.post(
  "/",
  authorize(RESOURCES.routePlans, "create"),
  validate({ body: routePlanCreateSchema }),
  asyncHandler(routePlans.createPlan),
);
// Declared before "/:id" so "godown" is not read as a plan id.
routePlanRouter.get(
  "/godown",
  authorize(RESOURCES.routePlans, "view"),
  asyncHandler(routePlans.readGodown),
);
routePlanRouter.put(
  "/godown",
  authorize(RESOURCES.routePlans, "update"),
  validate({ body: godownSchema }),
  asyncHandler(routePlans.writeGodown),
);
routePlanRouter.get(
  "/:id",
  authorize(RESOURCES.routePlans, "view"),
  validate({ params: idParam }),
  asyncHandler(routePlans.getRoutePlan),
);
routePlanRouter.patch(
  "/:id",
  authorize(RESOURCES.routePlans, "update"),
  validate({ params: idParam, body: routePlanUpdateSchema }),
  asyncHandler(routePlans.updateRoutePlan),
);
routePlanRouter.delete(
  "/:id",
  authorize(RESOURCES.routePlans, "delete"),
  validate({ params: idParam }),
  asyncHandler(routePlans.deleteRoutePlan),
);

/**
 * The driver's side. No login: the unguessable token in the URL is the
 * credential, mounted *before* `authenticate`. It can only read one plan and
 * mark that plan's own stops — nothing else in the system is reachable.
 */
export const routeLinkRouter = Router();

routeLinkRouter.get(
  "/:token",
  validate({ params: routeTokenParams }),
  asyncHandler(routePlans.publicGetRoute),
);
routeLinkRouter.post(
  "/:token/stops/:stopId/complete",
  validate({ params: routeStopParams }),
  asyncHandler(routePlans.publicCompleteStop),
);
routeLinkRouter.post(
  "/:token/stops/:stopId/undo",
  validate({ params: routeStopParams }),
  asyncHandler(routePlans.publicUndoStop),
);
