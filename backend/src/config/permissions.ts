/**
 * The permission catalogue.
 *
 * Every page/module the app exposes appears here once, with the actions that
 * make sense for it. This list is the input to the seed (which writes the
 * `permissions` collection) and the vocabulary the route table guards with —
 * so adding a module means adding an entry here and re-running the seed, never
 * editing authorization logic.
 *
 * Roles are *not* defined here: they're created by administrators at runtime
 * (the seed only bootstraps Admin plus two illustrative examples).
 */
export const RESOURCES = {
  dashboard: "dashboard",
  shops: "shops",
  shopAreas: "shop_areas",
  products: "products",
  labelProducts: "label_products",
  orders: "orders",
  deliveries: "deliveries",
  payments: "payments",
  labelOrders: "label_orders",
  labelStock: "label_stock",
  costs: "costs",
  cashPosition: "cash_position",
  reports: "reports",
  skuOpportunity: "sku_opportunity",
  bills: "bills",
  fieldOperations: "field_operations",
  fieldOperationsShops: "field_operations_shops",
  fieldOperationsDelivery: "field_operations_delivery",
  fieldOperationsOrders: "field_operations_orders",
  fieldOperationsPayments: "field_operations_payments",
  managerDashboard: "manager_dashboard",
  salespersonDashboard: "salesperson_dashboard",
  imports: "imports",
  users: "users",
  roles: "roles",
  permissions: "permissions",
  directSelling: "direct_selling",
  routePlans: "route_plans",
} as const;

export type Resource = (typeof RESOURCES)[keyof typeof RESOURCES];

export type PermissionDefinition = {
  resource: string;
  label: string;
  group: string;
  description: string;
  actions: Array<"view" | "create" | "update" | "delete" | "manage">;
};

const CRUD = ["view", "create", "update", "delete"] as const;

export const PERMISSION_CATALOGUE: PermissionDefinition[] = [
  {
    resource: RESOURCES.dashboard,
    label: "Dashboard",
    group: "Operations",
    description: "Monthly overview: sales, profit, payments and label totals",
    actions: ["view"],
  },
  {
    resource: RESOURCES.shops,
    label: "Shops",
    group: "Operations",
    description: "Shop directory, contact details, location and product mix",
    actions: [...CRUD, "manage"],
  },
  {
    resource: RESOURCES.shopAreas,
    label: "Shop Areas",
    group: "Operations",
    description: "The area lookup every module filters by",
    actions: [...CRUD],
  },
  {
    resource: RESOURCES.orders,
    label: "Orders",
    group: "Operations",
    description: "Shop orders, the delivery sheet and order status changes",
    actions: [...CRUD, "manage"],
  },
  {
    resource: RESOURCES.deliveries,
    label: "Deliveries",
    group: "Operations",
    description: "Recorded deliveries with their frozen sales and cost figures",
    actions: [...CRUD],
  },
  {
    resource: RESOURCES.payments,
    label: "Payments",
    group: "Operations",
    description: "Collections raised from delivered orders",
    actions: ["view", "update"],
  },
  {
    resource: RESOURCES.labelOrders,
    label: "Label Orders",
    group: "Labels",
    description: "Label printing orders per shop",
    actions: [...CRUD],
  },
  {
    resource: RESOURCES.labelStock,
    label: "Label Stock",
    group: "Labels",
    description: "Label stock dashboard and reorder suggestions",
    actions: ["view"],
  },
  {
    resource: RESOURCES.costs,
    label: "Variable Costs",
    group: "Finance",
    description: "The monthly variable cost register",
    actions: [...CRUD],
  },
  {
    resource: RESOURCES.cashPosition,
    label: "Cash Position",
    group: "Finance",
    description: "Investments, payouts and money in hand",
    actions: [...CRUD],
  },
  {
    resource: RESOURCES.reports,
    label: "Reports",
    group: "Insights",
    description: "Cross-module reporting and exports",
    actions: ["view"],
  },
  {
    resource: RESOURCES.skuOpportunity,
    label: "SKU Opportunity",
    group: "Insights",
    description: "Which products each shop does and doesn't carry",
    actions: ["view"],
  },
  {
    resource: RESOURCES.products,
    label: "Product Rates",
    group: "Settings",
    description: "Selling price, production and packaging rates",
    actions: [...CRUD],
  },
  {
    resource: RESOURCES.labelProducts,
    label: "Label Rates",
    group: "Settings",
    description: "Labels per sheet, sheet cost and low-stock thresholds",
    actions: [...CRUD],
  },
  {
    resource: RESOURCES.bills,
    label: "Bills",
    group: "Operations",
    description: "Invoice and delivery challan generation",
    actions: ["view", "create"],
  },
  {
    resource: RESOURCES.fieldOperations,
    label: "Field Operations",
    group: "Field Team",
    description:
      "Mobile field tab: assigned shops, delivery sheet, new orders and cash collection (create = Make Payment)",
    actions: ["view", "create"],
  },
  {
    resource: RESOURCES.fieldOperationsShops,
    label: "Shops",
    group: "Field Operations",
    description: "Access the Shops tab in Field Operations",
    actions: ["view"],
  },
  {
    resource: RESOURCES.fieldOperationsDelivery,
    label: "Delivery",
    group: "Field Operations",
    description: "Access and use the Delivery tab in Field Operations",
    actions: ["view"],
  },
  {
    resource: RESOURCES.fieldOperationsOrders,
    label: "New Order",
    group: "Field Operations",
    description: "Access and create orders from the New Order tab",
    actions: ["view"],
  },
  {
    resource: RESOURCES.fieldOperationsPayments,
    label: "Payments",
    group: "Field Operations",
    description: "Access and record collections from the Payments tab",
    actions: ["view"],
  },
  {
    resource: RESOURCES.managerDashboard,
    label: "Manager Dashboard",
    group: "Field Team",
    description:
      "Each manager's orders, deliveries, collections and change money (update = give shop access, mark change money paid)",
    actions: ["view", "update"],
  },
  {
    resource: RESOURCES.salespersonDashboard,
    label: "Salesperson Dashboard",
    group: "Field Team",
    description: "Each salesperson's orders and deliveries (update = assign shops)",
    actions: ["view", "update"],
  },
  {
    resource: RESOURCES.imports,
    label: "Excel Import",
    group: "Administration",
    description: "Bulk import from the original workbook",
    actions: ["create"],
  },
  {
    resource: RESOURCES.users,
    label: "User Management",
    group: "Administration",
    description: "Create users, assign roles and reset passwords",
    actions: [...CRUD, "manage"],
  },
  {
    resource: RESOURCES.roles,
    label: "Role Management",
    group: "Administration",
    description: "Create roles and attach permissions to them",
    actions: [...CRUD, "manage"],
  },
  {
    resource: RESOURCES.permissions,
    label: "Permission Catalogue",
    group: "Administration",
    description: "The list of permissions roles can be built from",
    actions: ["view", "create", "delete"],
  },
  {
    resource: RESOURCES.directSelling,
    label: "Direct Selling",
    group: "Operations",
    description: "Direct cash sales — product, cost, payment and profit tracking",
    actions: [...CRUD],
  },
  {
    resource: RESOURCES.routePlans,
    label: "Delivery Routes",
    group: "Operations",
    description:
      "Optimized delivery routes: generate from the delivery sheet, share with drivers, track progress",
    actions: [...CRUD],
  },
];
