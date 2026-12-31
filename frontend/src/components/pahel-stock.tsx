import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, PackagePlus, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StockEditDialog, type StockEditTarget } from "@/components/stock-edit-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Can, RESOURCES } from "@/hooks/usePermissions";
import { labelProductsQuery, pahelStockQuery } from "@/lib/queries";
import { dateLabel, num, todayISO } from "@/lib/format";
import { labelStockApi } from "@/services/klinzo.service";
import { cn } from "@/lib/utils";

/**
 * The shared Pahel label stock, kept apart from the per-shop stock: shops sold
 * under the Pahel name all draw on one pool per label. There is deliberately no
 * forecast or reorder suggestion here — the only indicator is the alert level
 * set under Rates & settings, and a label below it is flagged in red.
 */
export function PahelStockCard() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery(pahelStockQuery);
  const rows = data?.rows ?? [];
  const receipts = data?.receipts ?? [];
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<StockEditTarget | null>(null);
  const lowCount = rows.filter((r) => r.is_low).length;

  const remove = useMutation({
    mutationFn: (id: string) => labelStockApi.removePahelReceipt(id),
    onSuccess: () => {
      toast.success("Pahel receipt deleted");
      void qc.invalidateQueries({ queryKey: ["pahel_stock"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <section className="surface-card mb-4 overflow-hidden">
      <StockEditDialog target={editing} onClose={() => setEditing(null)} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-3 sm:p-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            Pahel label stock
            {lowCount > 0 && (
              <Badge variant="destructive" className="gap-1">
                <AlertTriangle className="size-3" /> {lowCount} below alert level
              </Badge>
            )}
          </h2>
          <p className="text-xs text-muted-foreground">
            Shared by every Pahel store. Orders from those shops reduce it automatically; labels
            received are added here. Set the alert level under Rates &amp; settings → Label rates.
          </p>
        </div>
        <Can resource={RESOURCES.labelOrders} action="create">
          <Button size="sm" onClick={() => setOpen(true)}>
            <PackagePlus className="size-4" /> Add Pahel labels
          </Button>
        </Can>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Label</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">Used by orders</TableHead>
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="text-right">Alert below</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  Calculating Pahel stock…
                </TableCell>
              </TableRow>
            )}
            {rows.map((r) => (
              <TableRow key={r.label_product_id}>
                <TableCell className="font-medium">{r.label_product_short_name}</TableCell>
                <TableCell className="num text-right">{num(r.received)}</TableCell>
                <TableCell className="num text-right">{num(r.used)}</TableCell>
                <TableCell
                  className={cn("num text-right font-semibold", r.is_low && "text-destructive")}
                >
                  <span className="inline-flex items-center justify-end gap-1">
                    {num(r.stock)}
                    <Can resource={RESOURCES.labelOrders} action="update">
                      <button
                        type="button"
                        className="rounded p-0.5 text-muted-foreground opacity-60 hover:bg-muted hover:opacity-100"
                        aria-label={`Edit Pahel stock of ${r.label_product_short_name}`}
                        onClick={() =>
                          setEditing({
                            shopId: null,
                            heading: "Pahel stock",
                            labelProductId: r.label_product_id,
                            labelName: r.label_product_name,
                            current: r.stock,
                          })
                        }
                      >
                        <Pencil className="size-3" />
                      </button>
                    </Can>
                  </span>
                </TableCell>
                <TableCell className="num text-right text-muted-foreground">
                  {r.pahel_low_stock_threshold > 0 ? num(r.pahel_low_stock_threshold) : "Not set"}
                </TableCell>
                <TableCell>
                  {r.is_low ? (
                    <Badge variant="destructive">Low — reorder</Badge>
                  ) : (
                    <Badge variant="outline">OK</Badge>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {receipts.length > 0 && (
        <details className="border-t border-border p-3 text-sm sm:px-4">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
            Recent Pahel receipts ({receipts.length})
          </summary>
          <ul className="mt-2 divide-y divide-border">
            {receipts.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                <span>
                  {dateLabel(r.received_date)} · <span className="num">{num(r.total_labels)}</span>{" "}
                  labels
                  {r.notes && <span className="text-muted-foreground"> · {r.notes}</span>}
                </span>
                <Can resource={RESOURCES.labelOrders} action="delete">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Delete this receipt"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (window.confirm("Delete this receipt? Pahel stock will go down by it.")) {
                        remove.mutate(r.id);
                      }
                    }}
                  >
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </Can>
              </li>
            ))}
          </ul>
        </details>
      )}

      <AddPahelDialog open={open} onOpenChange={setOpen} />
    </section>
  );
}

function AddPahelDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const { data: labelProducts = [] } = useQuery(labelProductsQuery);
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState("");
  const [sheets, setSheets] = useState<Record<string, string>>({});

  const lines = labelProducts
    .map((lp) => ({ label_product_id: lp.id, sheets: Number(sheets[lp.id]) || 0, lp }))
    .filter((l) => l.sheets > 0);
  const totalLabels = lines.reduce((sum, l) => sum + l.sheets * Number(l.lp.labels_per_sheet), 0);

  const save = useMutation({
    mutationFn: () => {
      if (lines.length === 0) throw new Error("Enter sheets for at least one label");
      return labelStockApi.addPahelReceipt({
        received_date: date,
        notes: notes.trim() || null,
        lines: lines.map(({ label_product_id, sheets: n }) => ({
          label_product_id,
          sheets: n,
        })),
      });
    },
    onSuccess: () => {
      toast.success("Pahel labels added to stock");
      setSheets({});
      setNotes("");
      onOpenChange(false);
      void qc.invalidateQueries({ queryKey: ["pahel_stock"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add Pahel labels received</DialogTitle>
          <DialogDescription>
            Enter the sheets received for each label. They are added to the shared Pahel stock.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Date received</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Note (optional)</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {labelProducts.map((lp) => (
              <div key={lp.id} className="space-y-1.5">
                <Label htmlFor={`pahel-${lp.id}`} className="text-xs">
                  {lp.short_name}{" "}
                  <span className="text-muted-foreground">
                    ×{num(lp.labels_per_sheet)} per sheet
                  </span>
                </Label>
                <Input
                  id={`pahel-${lp.id}`}
                  type="number"
                  min={0}
                  className="num"
                  value={sheets[lp.id] ?? ""}
                  onChange={(e) => setSheets({ ...sheets, [lp.id]: e.target.value })}
                />
              </div>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Total labels:{" "}
            <span className="num font-medium text-foreground">{num(totalLabels)}</span>
          </p>
        </div>
        <DialogFooter>
          <Button disabled={save.isPending || lines.length === 0} onClick={() => save.mutate()}>
            {save.isPending ? "Saving…" : "Add to Pahel stock"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
