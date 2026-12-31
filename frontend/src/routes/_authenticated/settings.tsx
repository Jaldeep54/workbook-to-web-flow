import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Plus, Save } from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import {
  labelProductsApi,
  productsApi,
  type NewProductInput,
  type PriceChange,
} from "@/services/klinzo.service";
import { labelProductsQuery, productsQuery } from "@/lib/queries";
import type { LabelProduct, Product } from "@/lib/domain";
import { dateLabel, inr, todayISO } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/settings")({
  component: () => (
    <RequirePermission resource={RESOURCES.products}>
      <SettingsPage />
    </RequirePermission>
  ),
});

function SettingsPage() {
  return (
    <>
      <PageHeader
        title="Rates & settings"
        description="Rates for products and labels. A changed rate applies from the date you choose; deliveries and bills before that date keep the old rate, and every change is kept in Price history."
      />
      <Tabs defaultValue="products">
        <TabsList>
          <TabsTrigger value="products">Product rates</TabsTrigger>
          <TabsTrigger value="labels">Label rates</TabsTrigger>
          <TabsTrigger value="sales">Direct selling</TabsTrigger>
          <TabsTrigger value="history">Price history</TabsTrigger>
        </TabsList>
        <TabsContent value="products" className="pt-4">
          <ProductRates />
        </TabsContent>
        <TabsContent value="labels" className="pt-4">
          <LabelRates />
        </TabsContent>
        <TabsContent value="sales" className="pt-4">
          <SalesRates />
        </TabsContent>
        <TabsContent value="history" className="pt-4">
          <PriceHistory />
        </TabsContent>
      </Tabs>
    </>
  );
}

/** The rows of `rows` whose `keys` differ from `original` — only these are saved and logged. */
function changedRows<T extends { id: string }>(rows: T[], original: T[], keys: (keyof T)[]) {
  const before = new Map(original.map((r) => [r.id, r]));
  return rows
    .map((row) => {
      const old = before.get(row.id);
      const patch: Partial<T> = {};
      for (const key of keys) if (!old || old[key] !== row[key]) patch[key] = row[key];
      return { id: row.id, patch };
    })
    .filter((r) => Object.keys(r.patch).length > 0);
}

/** "Applies from" picker shown above every rates table. */
function EffectiveFrom({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
      <Label htmlFor="effective-from" className="text-sm">
        New rates apply from
      </Label>
      <Input
        id="effective-from"
        type="date"
        className="w-44"
        value={value}
        onChange={(e) => onChange(e.target.value || todayISO())}
      />
      <span className="text-xs text-muted-foreground">
        Deliveries and bills dated before this keep the old rate.
      </span>
    </div>
  );
}

function ProductRates() {
  const qc = useQueryClient();
  const { data = [] } = useQuery(productsQuery);
  const [rows, setRows] = useState<Product[]>([]);
  useEffect(() => setRows(data), [data]);
  const [effectiveFrom, setEffectiveFrom] = useState(todayISO());
  const [adding, setAdding] = useState(false);

  const save = useMutation({
    mutationFn: async () => {
      const changes = changedRows(rows, data, ["selling_price", "production_cost", "packaging_cost"]);
      for (const { id, patch } of changes) {
        await productsApi.update(id, { ...patch, effective_date: effectiveFrom });
      }
      return changes.length;
    },
    onSuccess: (count) => {
      toast.success(count ? `Product rates saved from ${dateLabel(effectiveFrom)}` : "No rate changes to save");
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["price_changes"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const set = (id: string, key: keyof Product, value: number) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: value } : r)));

  return (
    <div className="surface-card overflow-x-auto">
      <div className="flex items-center justify-between gap-3 border-b border-border p-3">
        <p className="text-sm text-muted-foreground">
          A new product appears here, in Label rates, Direct selling, orders and the delivery sheet.
        </p>
        <Can resource={RESOURCES.products} action="create">
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="size-4" /> Add product
          </Button>
        </Can>
      </div>
      <AddProductDialog open={adding} onOpenChange={setAdding} />
      <EffectiveFrom value={effectiveFrom} onChange={setEffectiveFrom} />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Product</TableHead>
            <TableHead className="text-right">Shopkeeper price</TableHead>
            <TableHead className="text-right">Production</TableHead>
            <TableHead className="text-right">Jar & can</TableHead>
            <TableHead className="text-right">Label / unit</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((p) => (
            <TableRow key={p.id}>
              <TableCell className="font-medium">{p.name}</TableCell>
              {(["selling_price", "production_cost", "packaging_cost"] as const).map((key) => (
                <TableCell key={key} className="text-right">
                  <Input
                    type="number"
                    step="0.01"
                    className="num ml-auto w-28 text-right"
                    value={p[key]}
                    onChange={(e) => set(p.id, key, Number(e.target.value))}
                  />
                </TableCell>
              ))}
              <TableCell
                className="num text-right text-muted-foreground"
                title="Sum of sheet cost ÷ labels per sheet across this product's labels — edit under the Label rates tab."
              >
                {inr(p.label_cost_per_unit, 2)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="border-t border-border p-3 text-right">
        <Can resource={RESOURCES.products} action="update">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            <Save className="size-4" /> Save rates
          </Button>
        </Can>
      </div>
    </div>
  );
}

/**
 * Direct-selling prices are independent from the shopkeeper price used for
 * regular orders. Existing products without a configured rate are presented
 * with their current selling price until an administrator saves a direct rate.
 */
function SalesRates() {
  const qc = useQueryClient();
  const { data = [] } = useQuery(productsQuery);
  const [rows, setRows] = useState<Product[]>([]);
  useEffect(() => setRows(data), [data]);
  const [effectiveFrom, setEffectiveFrom] = useState(todayISO());

  const save = useMutation({
    mutationFn: async () => {
      const changes = changedRows(rows, data, ["direct_selling_price"]);
      for (const { id, patch } of changes) {
        await productsApi.update(id, { ...patch, effective_date: effectiveFrom });
      }
      return changes.length;
    },
    onSuccess: (count) => {
      toast.success(count ? `Sales rates saved from ${dateLabel(effectiveFrom)}` : "No rate changes to save");
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["price_changes"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const set = (id: string, value: number) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, direct_selling_price: value } : r)));

  return (
    <div className="surface-card overflow-x-auto">
      <EffectiveFrom value={effectiveFrom} onChange={setEffectiveFrom} />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Product</TableHead>
            <TableHead className="text-right">Direct selling price / unit</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((p) => (
            <TableRow key={p.id}>
              <TableCell className="font-medium">{p.name}</TableCell>
              <TableCell className="text-right">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  className="num ml-auto w-28 text-right"
                  value={p.direct_selling_price}
                  onChange={(e) => set(p.id, Number(e.target.value))}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="border-t border-border p-3 text-right">
        <Can resource={RESOURCES.products} action="update">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            <Save className="size-4" /> Save rates
          </Button>
        </Can>
      </div>
    </div>
  );
}

function LabelRates() {
  const qc = useQueryClient();
  const { data = [] } = useQuery(labelProductsQuery);
  const [rows, setRows] = useState<LabelProduct[]>([]);
  useEffect(() => setRows(data), [data]);
  const [effectiveFrom, setEffectiveFrom] = useState(todayISO());

  const save = useMutation({
    mutationFn: async () => {
      const changes = changedRows(rows, data, [
        "labels_per_sheet",
        "sheet_cost",
        "low_stock_threshold",
        "pahel_low_stock_threshold",
      ]);
      for (const { id, patch } of changes) {
        await labelProductsApi.update(id, { ...patch, effective_date: effectiveFrom });
      }
      return changes.length;
    },
    onSuccess: (count) => {
      toast.success(count ? `Label rates saved from ${dateLabel(effectiveFrom)}` : "No rate changes to save");
      void qc.invalidateQueries({ queryKey: ["price_changes"] });
      void qc.invalidateQueries({ queryKey: ["label_products"] });
      void qc.invalidateQueries({ queryKey: ["label_stock"] });
      void qc.invalidateQueries({ queryKey: ["label_stock_summary"] });
      void qc.invalidateQueries({ queryKey: ["pahel_stock"] });
      // The database recalculates each product's Label / unit from these rates —
      // refetch so the Product rates tab picks up the new figure immediately.
      void qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const set = (id: string, key: keyof LabelProduct, value: number) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: value } : r)));

  return (
    <div className="surface-card overflow-x-auto">
      <EffectiveFrom value={effectiveFrom} onChange={setEffectiveFrom} />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Label</TableHead>
            <TableHead className="text-right">Labels per sheet</TableHead>
            <TableHead className="text-right">Sheet cost</TableHead>
            <TableHead className="text-right">Low stock below</TableHead>
            <TableHead
              className="text-right"
              title="Alert level for the shared Pahel label stock. Leave empty for no alert."
            >
              Pahel stock alert below
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((lp) => (
            <TableRow key={lp.id}>
              <TableCell className="font-medium">{lp.name}</TableCell>
              {(["labels_per_sheet", "sheet_cost", "low_stock_threshold"] as const).map((key) => (
                <TableCell key={key} className="text-right">
                  <Input
                    type="number"
                    step="0.01"
                    className="num ml-auto w-28 text-right"
                    value={lp[key]}
                    onChange={(e) => set(lp.id, key, Number(e.target.value))}
                  />
                </TableCell>
              ))}
              <TableCell className="text-right">
                <Input
                  type="number"
                  min={0}
                  step="1"
                  className="num ml-auto w-28 text-right"
                  aria-label={`Pahel stock alert level for ${lp.name}`}
                  value={lp.pahel_low_stock_threshold || ""}
                  onChange={(e) => set(lp.id, "pahel_low_stock_threshold", Number(e.target.value))}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="border-t border-border p-3 text-right">
        <Can resource={RESOURCES.labelProducts} action="update">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            <Save className="size-4" /> Save rates
          </Button>
        </Can>
      </div>
    </div>
  );
}

const FIELD_LABELS: Record<string, string> = {
  selling_price: "Shopkeeper price",
  direct_selling_price: "Direct selling price",
  production_cost: "Production cost",
  packaging_cost: "Jar & can cost",
  labels_per_sheet: "Labels per sheet",
  sheet_cost: "Sheet cost",
};

/** Every rate change: what moved, from → to, and the day it took effect. */
function PriceHistory() {
  const { data = [], isLoading } = useQuery({
    queryKey: ["price_changes"],
    queryFn: () => productsApi.priceChanges(),
  });
  const [kind, setKind] = useState<"all" | "product" | "label">("all");
  const rows = data.filter((r: PriceChange) => kind === "all" || r.target_type === kind);

  return (
    <div className="surface-card overflow-x-auto">
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        {(["all", "product", "label"] as const).map((k) => (
          <Button
            key={k}
            size="sm"
            variant={kind === k ? "default" : "outline"}
            onClick={() => setKind(k)}
          >
            {k === "all" ? "All changes" : k === "product" ? "Products" : "Labels"}
          </Button>
        ))}
        <span className="text-xs text-muted-foreground">
          Newest effective date first. Each rate applies from its date until the next change.
        </span>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Effective from</TableHead>
            <TableHead>Item</TableHead>
            <TableHead>Rate</TableHead>
            <TableHead className="text-right">Changed from</TableHead>
            <TableHead className="text-right">Changed to</TableHead>
            <TableHead>Changed by</TableHead>
            <TableHead>Entered on</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {isLoading && (
            <TableRow>
              <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                Loading…
              </TableCell>
            </TableRow>
          )}
          {!isLoading && rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                No price changes yet. Changing any rate adds a line here.
              </TableCell>
            </TableRow>
          )}
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="whitespace-nowrap font-medium">{dateLabel(r.effective_date)}</TableCell>
              <TableCell>
                {r.target_name}
                <span className="ml-2 text-xs text-muted-foreground">
                  {r.target_type === "label" ? "label" : "product"}
                </span>
              </TableCell>
              <TableCell>{FIELD_LABELS[r.field] ?? r.field}</TableCell>
              <TableCell className="num text-right">{inr(r.old_value, 2)}</TableCell>
              <TableCell className="num text-right font-semibold">{inr(r.new_value, 2)}</TableCell>
              <TableCell>{r.changed_by ?? "—"}</TableCell>
              <TableCell className="whitespace-nowrap text-muted-foreground">
                {dateLabel(r.created_at.slice(0, 10))}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const blankProduct = (): NewProductInput => ({
  name: "",
  short_name: "",
  unit: "",
  selling_price: 0,
  direct_selling_price: 0,
  production_cost: 0,
  packaging_cost: 0,
  label: { labels_per_sheet: 0, sheet_cost: 0 },
  assign_to_all_shops: false,
});

/** Adds a product everywhere at once: rates, direct selling, label rates and (optionally) every shop. */
function AddProductDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState<NewProductInput>(blankProduct());
  // Direct selling follows the shopkeeper price until it is edited by hand.
  const [directTouched, setDirectTouched] = useState(false);
  useEffect(() => {
    if (open) {
      setForm(blankProduct());
      setDirectTouched(false);
    }
  }, [open]);

  const set = <K extends keyof NewProductInput>(key: K, value: NewProductInput[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const num = (v: string) => (v === "" ? 0 : Number(v));

  const create = useMutation({
    mutationFn: () =>
      productsApi.create({
        ...form,
        name: form.name.trim(),
        short_name: form.short_name.trim() || form.name.trim(),
      }),
    onSuccess: (product) => {
      toast.success(`${product.name} added`);
      onOpenChange(false);
      for (const key of [
        "products",
        "label_products",
        "label_stock",
        "label_stock_summary",
        "shop_products",
        "shops",
      ]) {
        void qc.invalidateQueries({ queryKey: [key] });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const valid = form.name.trim().length > 0 && form.label.labels_per_sheet > 0;

  const field = (label: string, node: React.ReactNode) => (
    <div className="grid grid-cols-3 items-center gap-2">
      <Label className="text-right">{label}</Label>
      <div className="col-span-2">{node}</div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add product</DialogTitle>
          <DialogDescription>
            Creates the product, its label and its rates in one step.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 py-1">
          {field(
            "Product name",
            <Input value={form.name} onChange={(e) => set("name", e.target.value)} autoFocus />,
          )}
          {field(
            "Short name",
            <Input
              value={form.short_name}
              placeholder={form.name || "Shown on tables and bills"}
              onChange={(e) => set("short_name", e.target.value)}
            />,
          )}
          {field(
            "Unit",
            <Input
              value={form.unit}
              placeholder="Pouch / Jar / Can / Bottle"
              onChange={(e) => set("unit", e.target.value)}
            />,
          )}
          {field(
            "Shopkeeper price",
            <Input
              type="number"
              min={0}
              step="0.01"
              className="num text-right"
              value={form.selling_price || ""}
              onChange={(e) => {
                const value = num(e.target.value);
                setForm((f) => ({
                  ...f,
                  selling_price: value,
                  direct_selling_price: directTouched ? f.direct_selling_price : value,
                }));
              }}
            />,
          )}
          {field(
            "Direct selling price",
            <Input
              type="number"
              min={0}
              step="0.01"
              className="num text-right"
              value={form.direct_selling_price || ""}
              onChange={(e) => {
                setDirectTouched(true);
                set("direct_selling_price", num(e.target.value));
              }}
            />,
          )}
          {field(
            "Production cost",
            <Input
              type="number"
              min={0}
              step="0.01"
              className="num text-right"
              value={form.production_cost || ""}
              onChange={(e) => set("production_cost", num(e.target.value))}
            />,
          )}
          {field(
            "Jar & can cost",
            <Input
              type="number"
              min={0}
              step="0.01"
              className="num text-right"
              value={form.packaging_cost || ""}
              onChange={(e) => set("packaging_cost", num(e.target.value))}
            />,
          )}
          <p className="border-t border-border pt-2 text-xs font-medium text-muted-foreground">
            Label (Label rates tab)
          </p>
          {field(
            "Labels per sheet",
            <Input
              type="number"
              min={1}
              className="num text-right"
              value={form.label.labels_per_sheet || ""}
              onChange={(e) =>
                set("label", { ...form.label, labels_per_sheet: num(e.target.value) })
              }
            />,
          )}
          {field(
            "Sheet cost",
            <Input
              type="number"
              min={0}
              step="0.01"
              className="num text-right"
              value={form.label.sheet_cost || ""}
              onChange={(e) => set("label", { ...form.label, sheet_cost: num(e.target.value) })}
            />,
          )}
          <label className="flex items-start gap-2 border-t border-border pt-3 text-sm">
            <Checkbox
              checked={form.assign_to_all_shops}
              onCheckedChange={(c) => set("assign_to_all_shops", c === true)}
              className="mt-0.5"
            />
            <span>
              Make this product available to all existing shops
              <span className="block text-xs text-muted-foreground">
                Leave unticked to choose shop by shop from each shop's page.
              </span>
            </span>
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!valid || create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? "Adding…" : "Add product"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
