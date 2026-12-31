import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Download, Plus } from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/app-shell";
import { DataPagination, usePagination } from "@/components/data-pagination";
import { FinancialYearPicker } from "@/components/financial-year-picker";
import { MonthPicker } from "@/components/month-picker";
import { ShopAreaFilter, ShopFilter } from "@/components/filter-bar";
import { ProductQtyGrid } from "@/components/product-qty-grid";
import { RecordCard, RecordCards, RecordField } from "@/components/record-card";
import { SearchInput, matchesSearch } from "@/components/search-input";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RequirePermission } from "@/components/require-permission";
import { Can, RESOURCES } from "@/hooks/usePermissions";
import { deliveriesApi } from "@/services/klinzo.service";
import { productsQuery, shopsQuery } from "@/lib/queries";
import { deliveriesQuery, pendingOrdersQuery } from "@/lib/records";
import {
  DELIVERY_STATUSES,
  computeDeliveryTotals,
  currentFinancialYear,
  currentMonth,
  ALL_MONTHS,
  monthKey,
  monthLabel,
  type QtyMap,
} from "@/lib/domain";
import { dateLabel, inr, num, todayISO } from "@/lib/format";
import { downloadCsv } from "@/lib/export";

export const Route = createFileRoute("/_authenticated/deliveries")({
  component: () => (
    <RequirePermission resource={RESOURCES.deliveries}>
      <DeliveriesPage />
    </RequirePermission>
  ),
});

function DeliveriesPage() {
  const qc = useQueryClient();
  const [fy, setFy] = useState(currentFinancialYear());
  const [month, setMonth] = useState(currentMonth());
  const [shopFilter, setShopFilter] = useState("all");
  const [areaFilter, setAreaFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [orderId, setOrderId] = useState("");
  const [deliveryDate, setDeliveryDate] = useState(todayISO());
  const [status, setStatus] = useState<string>("Delivered");
  const [qty, setQty] = useState<QtyMap>({});

  const { data: products = [] } = useQuery(productsQuery);
  const { data: shops = [] } = useQuery(shopsQuery);
  const { data: allDeliveries = [], isLoading } = useQuery(deliveriesQuery(month, shopFilter));

  const deliveries = useMemo(() => {
    const inArea =
      areaFilter === "all"
        ? allDeliveries
        : (() => {
            const shopIdsInArea = new Set(
              shops.filter((s) => s.area_id === areaFilter).map((s) => s.id),
            );
            return allDeliveries.filter((d) => shopIdsInArea.has(d.shop_id));
          })();
    return inArea.filter((d) =>
      matchesSearch(search, d.shops?.shop_name, d.shops?.label_name, d.shops?.code),
    );
  }, [allDeliveries, shops, areaFilter, search]);

  // The sales/cost/profit cards above read `deliveries`, so they always cover
  // the whole filtered month rather than the page on screen.
  const pagination = usePagination(deliveries, {
    resetKey: `${month}-${shopFilter}-${areaFilter}-${search}`,
  });

  const emptyMessage =
    allDeliveries.length === 0
      ? `No deliveries in ${monthLabel(month)}.`
      : "No deliveries match the current filters.";

  // Orders that don't have a delivery yet — the only things a delivery can be
  // recorded against.
  const pending = useQuery(pendingOrdersQuery);

  const selectedOrder = pending.data?.find((o) => o.id === orderId);
  const totals = useMemo(() => computeDeliveryTotals(qty, products), [qty, products]);

  const pickOrder = (id: string) => {
    setOrderId(id);
    const order = pending.data?.find((o) => o.id === id);
    const next: QtyMap = {};
    order?.order_lines.forEach((l) => {
      next[l.product_id] = Number(l.qty);
    });
    setQty(next);
  };

  /**
   * Recording a delivery goes through the API's order lifecycle: it copies the
   * order's quantities onto the delivery, computes the money figures from the
   * current rates and raises the payment — the same path the Delivery Sheet's
   * "Delivered" toggle uses, so both produce identical records.
   */
  const create = useMutation({
    mutationFn: async () => {
      if (!selectedOrder) throw new Error("Choose an order");
      await deliveriesApi.create({
        order_id: selectedOrder.id,
        delivery_date: deliveryDate,
        status,
      });
    },
    onSuccess: () => {
      toast.success("Delivery recorded");
      setOpen(false);
      setOrderId("");
      setQty({});
      void qc.invalidateQueries({ queryKey: ["deliveries"] });
      void qc.invalidateQueries({ queryKey: ["pending_orders"] });
      void qc.invalidateQueries({ queryKey: ["dashboard_summary"] });
      void qc.invalidateQueries({ queryKey: ["available_months"] });
      void qc.invalidateQueries({ queryKey: ["shop_history"] });
      void qc.invalidateQueries({ queryKey: ["shop_analysis"] });
      setMonth(monthKey(deliveryDate));
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const totalSales = deliveries.reduce((a, d) => a + Number(d.total_sales), 0);
  // Profit after any discount allowed on the bill (see Payments).
  const profitOf = (d: (typeof deliveries)[number]) => Number(d.net_profit ?? d.profit);
  const totalProfit = deliveries.reduce((a, d) => a + profitOf(d), 0);
  const totalCost = deliveries.reduce((a, d) => a + Number(d.total_fixed_cost), 0);

  return (
    <>
      <PageHeader
        title="Deliveries"
        description={`${deliveries.length} deliveries in ${monthLabel(month)} — prices frozen at delivery time`}
        actions={
          <>
            <FinancialYearPicker
              value={fy}
              onChange={(newFy, suggestedMonth) => {
                setFy(newFy);
                setMonth(suggestedMonth);
              }}
              dates={allDeliveries.map((d) => d.delivery_date)}
            />
            <MonthPicker value={month} onChange={setMonth} financialYear={fy} allowAll />
            <ShopAreaFilter
              value={areaFilter}
              onChange={(area) => {
                setAreaFilter(area);
                setShopFilter("all");
              }}
            />
            <ShopFilter
              value={shopFilter}
              onChange={setShopFilter}
              areaId={areaFilter !== "all" ? areaFilter : undefined}
            />
            <SearchInput value={search} onChange={setSearch} placeholder="Search shop…" />
            <Button
              variant="outline"
              className="col-span-2 sm:col-span-1"
              onClick={() =>
                downloadCsv(
                  `klinzo-deliveries-${month}`,
                  deliveries.map((d) => ({
                    Date: d.delivery_date ?? "",
                    Shop: d.shops?.shop_name ?? "",
                    "Order no": d.orders?.order_no ?? "",
                    Status: d.status ?? "",
                    Quantity: d.total_qty,
                    Sales: d.total_sales,
                    "Labelling cost": d.labelling_cost,
                    "Jar & can cost": d.packaging_cost,
                    "Production cost": d.production_cost,
                    "Total fixed cost": d.total_fixed_cost,
                    Discount: d.discount ?? 0,
                    Profit: profitOf(d),
                  })),
                )
              }
            >
              <Download className="size-4" /> Export
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
              <Can resource={RESOURCES.deliveries} action="create">
                <DialogTrigger asChild>
                  <Button>
                    <Plus className="size-4" /> New delivery
                  </Button>
                </DialogTrigger>
              </Can>
              <DialogContent className="max-w-xl">
                <DialogHeader>
                  <DialogTitle>Record delivery</DialogTitle>
                </DialogHeader>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5 sm:col-span-3">
                    <Label className="text-xs">Order</Label>
                    <Select value={orderId} onValueChange={pickOrder}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select an undelivered order" />
                      </SelectTrigger>
                      <SelectContent>
                        {(pending.data ?? []).map((o) => (
                          <SelectItem key={o.id} value={o.id}>
                            {o.shops?.shop_name} · #{o.order_no} · {dateLabel(o.order_date)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Delivery date</Label>
                    <Input
                      type="date"
                      value={deliveryDate}
                      onChange={(e) => setDeliveryDate(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label className="text-xs">Status</Label>
                    <Select value={status} onValueChange={setStatus}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DELIVERY_STATUSES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Quantities from the order
                  </p>
                  <ProductQtyGrid products={products} value={qty} onChange={setQty} readOnly />
                  <p className="mt-2 text-xs text-muted-foreground">
                    Delivered quantities always match the order. Edit the order itself to change
                    them — the delivery and its payment then follow automatically.
                  </p>
                </div>
                <div className="num grid grid-cols-2 gap-2 rounded-lg bg-secondary p-4 text-sm sm:grid-cols-3">
                  <Figure label="Sales" value={inr(totals.totalSales, 2)} />
                  <Figure label="Labelling" value={inr(totals.labellingCost, 2)} />
                  <Figure label="Jar & can" value={inr(totals.packagingCost, 2)} />
                  <Figure label="Production" value={inr(totals.productionCost, 2)} />
                  <Figure label="Fixed cost" value={inr(totals.totalFixedCost, 2)} />
                  <Figure label="Profit" value={inr(totals.profit, 2)} />
                </div>
                <DialogFooter>
                  <Button onClick={() => create.mutate()} disabled={!orderId || create.isPending}>
                    Save delivery
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <StatCard label={month === ALL_MONTHS ? "Total sales" : "Sales this month"} value={inr(totalSales)} tone="accent" />
        <StatCard label="Fixed cost" value={inr(totalCost)} />
        <StatCard
          label="Profit"
          value={inr(totalProfit)}
          tone={totalProfit >= 0 ? "positive" : "negative"}
        />
      </div>

      <div className="surface-card overflow-hidden">
        {/* Table from lg up; the same deliveries as cards below that. */}
        <div className="hidden overflow-x-auto lg:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Shop</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Sales</TableHead>
                <TableHead className="text-right">Labelling</TableHead>
                <TableHead className="text-right">Jar & can</TableHead>
                <TableHead className="text-right">Production</TableHead>
                <TableHead className="text-right">Profit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                    Loading deliveries…
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && deliveries.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="py-12 text-center text-muted-foreground">
                    {emptyMessage}
                  </TableCell>
                </TableRow>
              )}
              {pagination.pageRows.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>{dateLabel(d.delivery_date)}</TableCell>
                  <TableCell className="font-medium">{d.shops?.shop_name ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant={d.status === "Delivered" ? "default" : "secondary"}>
                      {d.status ?? "—"}
                    </Badge>
                  </TableCell>
                  <TableCell className="num text-right">{num(d.total_qty)}</TableCell>
                  <TableCell className="num text-right">{inr(d.total_sales)}</TableCell>
                  <TableCell className="num text-right">{inr(d.labelling_cost)}</TableCell>
                  <TableCell className="num text-right">{inr(d.packaging_cost)}</TableCell>
                  <TableCell className="num text-right">{inr(d.production_cost)}</TableCell>
                  <TableCell
                    className={`num text-right font-semibold ${profitOf(d) >= 0 ? "text-success" : "text-destructive"}`}
                    title={d.discount ? `After ${inr(d.discount)} discount` : undefined}
                  >
                    {inr(profitOf(d))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <RecordCards className="lg:hidden">
          {isLoading && (
            <p className="p-6 text-center text-muted-foreground">Loading deliveries…</p>
          )}
          {!isLoading && deliveries.length === 0 && (
            <p className="p-6 text-center text-sm text-muted-foreground">{emptyMessage}</p>
          )}
          {pagination.pageRows.map((d) => (
            <RecordCard
              key={d.id}
              title={d.shops?.shop_name ?? "—"}
              subtitle={dateLabel(d.delivery_date)}
              badge={
                <Badge variant={d.status === "Delivered" ? "default" : "secondary"}>
                  {d.status ?? "—"}
                </Badge>
              }
            >
              <RecordField label="Quantity">
                <span className="num">{num(d.total_qty)} units</span>
              </RecordField>
              <RecordField label="Sales">
                <span className="num font-semibold">{inr(d.total_sales)}</span>
              </RecordField>
              <RecordField label="Fixed cost">
                <span className="num">{inr(d.total_fixed_cost)}</span>
              </RecordField>
              <RecordField label="Profit">
                <span
                  className={`num font-semibold ${
                    profitOf(d) >= 0 ? "text-success" : "text-destructive"
                  }`}
                >
                  {inr(profitOf(d))}
                </span>
              </RecordField>
            </RecordCard>
          ))}
        </RecordCards>

        <DataPagination pagination={pagination} noun="deliveries" />
      </div>
    </>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}
