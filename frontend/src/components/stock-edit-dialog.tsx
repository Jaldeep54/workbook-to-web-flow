import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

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
import { num } from "@/lib/format";
import { labelStockApi } from "@/services/klinzo.service";

export type StockEditTarget = {
  /** null edits the shared Pahel stock. */
  shopId: string | null;
  /** Shown in the title, e.g. the shop's name or "Pahel stock". */
  heading: string;
  labelProductId: string;
  labelName: string;
  current: number;
};

/**
 * Correct a label stock figure to a counted number. The system records the
 * difference as an adjustment, so label orders and deliveries stay untouched.
 */
export function StockEditDialog({
  target,
  onClose,
}: {
  target: StockEditTarget | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    setValue(target ? String(target.current) : "");
    setReason("");
  }, [target]);

  const save = useMutation({
    mutationFn: () =>
      labelStockApi.edit({
        shop_id: target!.shopId,
        label_product_id: target!.labelProductId,
        stock: Number(value),
        reason: reason.trim() || null,
      }),
    onSuccess: (result) => {
      toast.success(
        result.delta === 0
          ? "Stock already matches"
          : `Stock updated to ${num(result.new_stock)} (${result.delta > 0 ? "+" : ""}${num(result.delta)})`,
      );
      for (const key of ["label_stock", "label_stock_summary", "pahel_stock", "label_order_suggestions"]) {
        void qc.invalidateQueries({ queryKey: [key] });
      }
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const parsed = Number(value);
  const valid = value.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Edit stock</DialogTitle>
          <DialogDescription>
            {target?.heading} · {target?.labelName}. Currently {target ? num(target.current) : 0}.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 py-1">
          <div className="grid gap-1.5">
            <Label htmlFor="stock-value">Stock in hand (labels)</Label>
            <Input
              id="stock-value"
              type="number"
              min={0}
              className="num"
              autoFocus
              value={value}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && valid && save.mutate()}
            />
            {valid && target && parsed !== target.current && (
              <p className="text-xs text-muted-foreground">
                Adjustment: {parsed - target.current > 0 ? "+" : ""}
                {num(parsed - target.current)}
              </p>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="stock-reason">Reason (optional)</Label>
            <Input
              id="stock-reason"
              placeholder="e.g. physical count, damaged labels"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!valid || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Saving…" : "Save stock"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
