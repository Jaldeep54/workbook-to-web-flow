import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, Download, Wallet } from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/app-shell";
import { DataPagination, usePagination } from "@/components/data-pagination";
import { FinancialYearPicker } from "@/components/financial-year-picker";
import { MonthPicker } from "@/components/month-picker";
import { ShopAreaFilter, ShopFilter } from "@/components/filter-bar";
import { RecordCard, RecordCards, RecordField } from "@/components/record-card";
import { SearchInput, matchesSearch } from "@/components/search-input";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RequirePermission } from "@/components/require-permission";
import { RESOURCES, usePermissions } from "@/hooks/usePermissions";
import {
  paymentsApi,
  type FieldShop,
  type PaymentCollector,
  type ShopWithImage,
} from "@/services/klinzo.service";
import { shopsQuery } from "@/lib/queries";
import { paymentCollectorsQuery, paymentsQuery, type PaymentRecord } from "@/lib/records";
import { ALL_MONTHS, currentFinancialYear, currentMonth, monthLabel } from "@/lib/domain";
import { dateLabel, inr, num, todayISO } from "@/lib/format";
import { downloadCsv } from "@/lib/export";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/payments")({
  component: () => (
    <RequirePermission resource={RESOURCES.payments}>
      <PaymentsPage />
    </RequirePermission>
  ),
});

/** "Collected by — nobody yet"; Radix forbids an empty-string SelectItem value. */
const NO_COLLECTOR = "__none__";

const STATUS_FILTERS = [
  { value: "all", label: "All payments" },
  { value: "Pending", label: "Not paid" },
  { value: "Partial", label: "Part paid" },
  { value: "Received", label: "Paid in full" },
] as const;

/**
 * Status sorts by how far a bill is from being settled — not paid, then part
 * paid, then paid in full — rather than alphabetically, which would put
 * "Partial" between the other two for no reason a collector would recognise.
 */
const STATUS_RANK: Record<string, number> = { Pending: 0, Partial: 1, Received: 2 };

/** What a row needs, whichever of the two layouts is rendering it. */
type RowProps = {
  payment: PaymentRecord;
  canUpdate: boolean;
  /** True while *this* row's entry is being submitted. */
  saving: boolean;
  onSave: (payment: PaymentRecord, patch: PaymentPatch) => Promise<boolean>;
  collectors: PaymentCollector[];
};

type PaymentPatch = {
  amount_received?: number;
  discount?: number;
  collected_by_user_id?: string | null;
  collected_date?: string | null;
  expected_collection_date?: string | null;
  money_change_applied?: number;
};

/**
 * Payments — what each delivered order is worth, what has come in against it,
 * and what the shopkeeper still owes.
 *
 * Shops pay in instalments, so the row a collector works from is the balance,
 * not a yes/no status: they type in what they were handed and the API works
 * out whether that leaves the bill pending, part paid or settled. A payment's
 * status is therefore never picked from a dropdown here — it is shown.
 *
 * The records appear as a table on a desktop and as stacked cards on a phone.
 * Both are driven by the same state and mutations.
 */
export function PaymentsPage({
  availableShops,
}: {
  availableShops?: FieldShop[] | ShopWithImage[];
} = {}) {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canUpdate =
    can(RESOURCES.payments, "update") ||
    can(RESOURCES.fieldOperationsPayments, "view") ||
    can(RESOURCES.fieldOperations, "view");
  const [fy, setFy] = useState(currentFinancialYear());
  const [month, setMonth] = useState(currentMonth());
  const [shopFilter, setShopFilter] = useState("all");
  const [areaFilter, setAreaFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [statusSort, setStatusSort] = useState<"none" | "asc" | "desc">("none");
  const [search, setSearch] = useState("");

  const { data: queriedShops = [] } = useQuery({
    ...shopsQuery,
    enabled: !availableShops,
  });
  const shops = availableShops ?? queriedShops;
  const { data: collectors = [] } = useQuery(paymentCollectorsQuery);
  const { data: allPayments = [], isLoading } = useQuery(paymentsQuery(month, shopFilter));

  /**
   * The month's payments for the chosen area and shop. The money cards below
   * describe *this* set: narrowing by status or searching for a shop changes
   * which rows are listed, but "what is still owed this month" has to keep
   * meaning the same thing whichever of those the user is looking through.
   */
  const scoped = useMemo(() => {
    if (areaFilter === "all") return allPayments;
    const shopIdsInArea = new Set(shops.filter((s) => s.area_id === areaFilter).map((s) => s.id));
    return allPayments.filter((p) => shopIdsInArea.has(p.shop_id));
  }, [allPayments, shops, areaFilter]);

  const filtered = useMemo(
    () =>
      scoped.filter(
        (p) =>
          (statusFilter === "all" || p.status === statusFilter) &&
          matchesSearch(
            search,
            p.shops?.shop_name,
            p.shops?.label_name,
            p.shops?.code,
            p.orders?.order_no,
            p.collected_by,
          ),
      ),
    [scoped, statusFilter, search],
  );

  // Sorting is stable, so rows of the same status keep the API's date order.
  const sorted = useMemo(() => {
    if (statusSort === "none") return filtered;
    const dir = statusSort === "asc" ? 1 : -1;
    return [...filtered].sort(
      (a, b) => ((STATUS_RANK[a.status ?? ""] ?? 0) - (STATUS_RANK[b.status ?? ""] ?? 0)) * dir,
    );
  }, [filtered, statusSort]);

  // Cycles: API date order → not paid first → paid first → back again.
  const cycleStatusSort = () =>
    setStatusSort((s) => (s === "none" ? "asc" : s === "asc" ? "desc" : "none"));

  const pagination = usePagination(sorted, {
    resetKey: `${month}-${shopFilter}-${areaFilter}-${statusFilter}-${search}-${statusSort}`,
  });

  const totals = useMemo(() => {
    const billed = scoped.reduce((a, p) => a + Number(p.amount), 0);
    const received = scoped.reduce((a, p) => a + Number(p.amount_received), 0);
    return {
      billed,
      received,
      outstanding: scoped.reduce((a, p) => a + Number(p.balance), 0),
      settledCount: scoped.filter((p) => p.status === "Received").length,
      partialCount: scoped.filter((p) => p.status === "Partial").length,
      owingCount: scoped.filter((p) => p.status !== "Received").length,
      collectedPct: billed > 0 ? Math.round((received / billed) * 100) : 0,
    };
  }, [scoped]);

  const update = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: {
        amount_received?: number;
        discount?: number;
        collected_by_user_id?: string | null;
        collected_date?: string | null;
        expected_collection_date?: string | null;
        money_change_applied?: number;
      };
    }) => paymentsApi.update(id, patch),
    onSuccess: (payment) => {
      toast.success(
        payment.status === "Received"
          ? `${payment.shops?.shop_name ?? "Shop"} has settled this bill in full`
          : "Payment updated",
      );
      for (const key of [
        "payments",
        "field_pending",
        "field_shop_payments",
        "field_collections",
        "money_changes",
        "dashboard_summary",
        "cash_position_summary",
        "available_months",
        "shop_history",
        "team_activity",
      ]) {
        void qc.invalidateQueries({ queryKey: [key] });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rowProps = {
    canUpdate,
    collectors,
    onSave: async (payment: PaymentRecord, patch: PaymentPatch) => {
      try {
        await update.mutateAsync({ id: payment.id, patch });
        return true;
      } catch {
        return false; // the mutation's onError has already shown the reason
      }
    },
    savingId: update.isPending ? update.variables?.id : undefined,
  };

  const emptyMessage =
    scoped.length === 0
      ? `No payments in ${monthLabel(month)}. Mark orders delivered on the delivery sheet to raise payments.`
      : "No payments match the current search or status filter.";

  return (
    <>
      <PageHeader
        title="Payments"
        description={`${num(scoped.length)} payments raised from deliveries in ${monthLabel(month)} · ${inr(totals.outstanding)} still to collect`}
        actions={
          <>
            <FinancialYearPicker
              value={fy}
              onChange={(newFy, suggestedMonth) => {
                setFy(newFy);
                setMonth(suggestedMonth);
              }}
              dates={allPayments.map((p) => p.payment_date)}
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
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full bg-card sm:w-[150px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_FILTERS.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <SearchInput value={search} onChange={setSearch} placeholder="Search shop or order…" />
            <Button
              variant="outline"
              className="col-span-2 sm:col-span-1"
              onClick={() =>
                downloadCsv(
                  `klinzo-payments-${month}`,
                  filtered.map((p) => ({
                    Date: p.payment_date ?? "",
                    Shop: p.shops?.shop_name ?? "",
                    "Label name": p.shops?.label_name ?? "",
                    "Order no": p.orders?.order_no ?? "",
                    "Bill amount": p.amount,
                    Received: p.amount_received,
                    Discount: p.discount ?? 0,
                    "Money Change": p.money_change_applied,
                    "Balance due": p.balance,
                    Status: p.status ?? "",
                    "Collected by": p.collected_by ?? "",
                    "Date of collection": p.collected_date ?? "",
                    "Expected collection date": p.expected_collection_date ?? "",
                  })),
                )
              }
            >
              <Download className="size-4" /> Export
            </Button>
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label={month === ALL_MONTHS ? "Total billed" : "Billed this month"}
          value={inr(totals.billed)}
          sub={`across ${num(scoped.length)} delivered orders`}
          icon={Wallet}
        />
        <StatCard
          label="Received"
          value={inr(totals.received)}
          sub={`${totals.collectedPct}% of what was billed`}
          tone="positive"
        />
        <StatCard
          label="Balance pending"
          value={inr(totals.outstanding)}
          sub={
            totals.outstanding > 0
              ? `${num(totals.owingCount)} shop${totals.owingCount === 1 ? "" : "s"} still owe money`
              : month === ALL_MONTHS ? "Every bill is settled" : "Every bill this month is settled"
          }
          tone={totals.outstanding > 0 ? "negative" : "positive"}
        />
        <StatCard
          label="Settled in full"
          value={`${num(totals.settledCount)} / ${num(scoped.length)}`}
          sub={
            totals.partialCount > 0
              ? `${num(totals.partialCount)} more part paid`
              : "No part payments outstanding"
          }
          tone={totals.settledCount === scoped.length && scoped.length > 0 ? "positive" : "default"}
          icon={CheckCircle2}
        />
      </div>

      {scoped.length > 0 && (
        <div className="surface-card mb-6 p-4 sm:p-5">
          <div className="mb-2 flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Collection progress
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {inr(totals.received)} collected of {inr(totals.billed)} billed in{" "}
                {monthLabel(month)}
              </p>
            </div>
            <p className="num shrink-0 font-display text-xl font-semibold">
              {totals.collectedPct}%
            </p>
          </div>
          <Progress value={Math.min(100, totals.collectedPct)} className="h-2" />
        </div>
      )}

      <div className="surface-card overflow-hidden">
        {/* Table from lg up; the same records as cards below that. Nine
            columns do not fit a tablet, so md gets the cards too. */}
        <div className="hidden overflow-x-auto lg:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Shop</TableHead>
                <TableHead className="text-right">Order</TableHead>
                <TableHead className="whitespace-nowrap text-right">Bill amount</TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="text-right" title="Allowed off the bill — counts as paid, but is not cash">
                  Discount
                </TableHead>
                <TableHead className="text-right">Money Change</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead
                  aria-sort={
                    statusSort === "asc"
                      ? "ascending"
                      : statusSort === "desc"
                        ? "descending"
                        : "none"
                  }
                >
                  <button
                    type="button"
                    onClick={cycleStatusSort}
                    className="inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground"
                    title="Sort by status"
                  >
                    Status
                    {statusSort === "asc" ? (
                      <ArrowUp className="size-3.5" />
                    ) : statusSort === "desc" ? (
                      <ArrowDown className="size-3.5" />
                    ) : (
                      <ArrowUpDown className="size-3.5 opacity-40" />
                    )}
                  </button>
                </TableHead>
                <TableHead>Collected by</TableHead>
                <TableHead className="whitespace-nowrap">Date of collection</TableHead>
                <TableHead className="whitespace-nowrap">Expected collection date</TableHead>
                <TableHead className="text-right">Entry</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={13} className="py-10 text-center text-muted-foreground">
                    Loading payments…
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={13} className="py-12 text-center text-muted-foreground">
                    {emptyMessage}
                  </TableCell>
                </TableRow>
              )}
              {pagination.pageRows.map((p) => (
                <PaymentTableRow
                  key={p.id}
                  payment={p}
                  canUpdate={rowProps.canUpdate}
                  collectors={rowProps.collectors}
                  onSave={rowProps.onSave}
                  saving={rowProps.savingId === p.id}
                />
              ))}
            </TableBody>
          </Table>
        </div>

        <RecordCards className="lg:hidden">
          {isLoading && <p className="p-6 text-center text-muted-foreground">Loading payments…</p>}
          {!isLoading && filtered.length === 0 && (
            <p className="p-6 text-center text-sm text-muted-foreground">{emptyMessage}</p>
          )}
          {pagination.pageRows.map((p) => (
            <PaymentCardItem
              key={p.id}
              payment={p}
              canUpdate={rowProps.canUpdate}
              collectors={rowProps.collectors}
              onSave={rowProps.onSave}
              saving={rowProps.savingId === p.id}
            />
          ))}
        </RecordCards>

        <DataPagination pagination={pagination} noun="payments" />
      </div>
    </>
  );
}

/** The editable parts of one payment, held as text until the entry is submitted. */
type Draft = {
  received: string;
  discount: string;
  moneyChange: string;
  collectorId: string | null;
  collectedDate: string;
  expectedDate: string;
};

const asText = (n: number | null | undefined) => (Number(n) ? String(Number(n)) : "");

const draftFrom = (p: PaymentRecord): Draft => ({
  received: asText(p.amount_received),
  discount: asText(p.discount),
  moneyChange: asText(p.money_change_applied),
  collectorId: p.collected_by_user_id ?? null,
  collectedDate: p.collected_date ?? "",
  expectedDate: p.expected_collection_date ?? "",
});

/**
 * One payment entry is filled in completely — received, money change, who
 * collected, the dates — and only then submitted with Save. Nothing is sent as
 * each field is touched, so a collector works through a row once instead of
 * waiting on the server after every step.
 */
function usePaymentDraft({ payment, canUpdate, onSave }: RowProps) {
  const initial = useMemo(
    () => draftFrom(payment),
    // The stored values, not the object identity, decide when to start over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      payment.id,
      payment.amount_received,
      payment.discount,
      payment.money_change_applied,
      payment.collected_by_user_id,
      payment.collected_date,
      payment.expected_collection_date,
    ],
  );
  const [draft, setDraft] = useState<Draft>(initial);
  useEffect(() => setDraft(initial), [initial]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const num = (text: string) => (text.trim() === "" ? 0 : Number(text));
  const receivedChanged = num(draft.received) !== num(initial.received);
  const discountChanged = num(draft.discount) !== num(initial.discount);
  const moneyChangeChanged = num(draft.moneyChange) !== num(initial.moneyChange);
  const dirty =
    receivedChanged ||
    discountChanged ||
    moneyChangeChanged ||
    draft.collectorId !== initial.collectorId ||
    draft.collectedDate !== initial.collectedDate ||
    draft.expectedDate !== initial.expectedDate;

  const save = async () => {
    if (!canUpdate || !dirty) return;
    const received = num(draft.received);
    const change = num(draft.moneyChange);
    const discount = num(draft.discount);
    if (!Number.isFinite(received) || received < 0) {
      toast.error("Enter the amount received as a number");
      return;
    }
    if (!Number.isFinite(discount) || discount < 0) {
      toast.error("Enter the discount as a number");
      return;
    }
    if (discount > Number(payment.amount)) {
      toast.error("The discount cannot be more than the bill amount");
      return;
    }
    if (!Number.isFinite(change) || change < 0) {
      toast.error("Enter the Money Change as a number");
      return;
    }

    const patch: PaymentPatch = {};
    // Money Change means "the whole bill plus this much arrived", so on its own
    // it sets Received too; a typed Received amount otherwise wins and the
    // Money Change is worked out from it.
    if (discountChanged) patch.discount = discount;
    if (moneyChangeChanged && !receivedChanged) patch.money_change_applied = change;
    else if (receivedChanged) patch.amount_received = received;
    if (draft.collectorId !== initial.collectorId) patch.collected_by_user_id = draft.collectorId;
    if (draft.collectedDate !== initial.collectedDate) {
      patch.collected_date = draft.collectedDate || null;
    }
    if (draft.expectedDate !== initial.expectedDate) {
      patch.expected_collection_date = draft.expectedDate || null;
    }
    await onSave(payment, patch);
  };

  return { draft, set, dirty, save, reset: () => setDraft(initial) };
}

type DraftApi = ReturnType<typeof usePaymentDraft>;

function numberBox(
  props: RowProps,
  api: DraftApi,
  field: "received" | "discount" | "moneyChange",
  label: string,
  title?: string,
) {
  return (
    <Input
      type="number"
      min={0}
      step="0.01"
      inputMode="decimal"
      value={api.draft[field]}
      readOnly={!props.canUpdate}
      disabled={props.saving}
      aria-label={label}
      title={title}
      className="num h-9 w-[110px] text-right sm:h-8"
      onChange={(e) => api.set({ [field]: e.target.value })}
      onKeyDown={(e) => {
        if (e.key === "Enter") void api.save();
      }}
    />
  );
}

/** What the shop handed over, plus the shortcut for the whole bill arriving at once. */
function ReceivedControl({
  props,
  api,
  className,
}: {
  props: RowProps;
  api: DraftApi;
  className?: string;
}) {
  const { payment, canUpdate, saving } = props;
  const discountInDraft = Number(api.draft.discount) || 0;
  const payable = Math.max(0, Number(payment.amount) - discountInDraft);
  const settledInDraft = Number(api.draft.received) >= payable;
  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      {numberBox(props, api, "received", `Amount received from ${payment.shops?.shop_name ?? "shop"}`)}
      {canUpdate && !settledInDraft && (
        <Button
          variant="ghost"
          size="icon"
          className="size-9 shrink-0 text-muted-foreground hover:text-success sm:size-8"
          aria-label={`Fill ${payment.shops?.shop_name ?? "this bill"} as paid in full`}
          title="Fill in the full bill amount"
          disabled={saving}
          onClick={() => api.set({ received: String(payable), moneyChange: "" })}
        >
          <CheckCircle2 className="size-4" />
        </Button>
      )}
    </div>
  );
}

/** Discount allowed on the bill: e.g. bill 6000, received 5500, discount 500 → paid in full. */
function DiscountControl({ props, api }: { props: RowProps; api: DraftApi }) {
  return numberBox(
    props,
    api,
    "discount",
    `Discount on ${props.payment.shops?.shop_name ?? "shop"} bill`,
    "Amount allowed off the bill. Counts towards paying it off and is deducted from that month's profit.",
  );
}

function MoneyChangeControl({ props, api }: { props: RowProps; api: DraftApi }) {
  return numberBox(
    props,
    api,
    "moneyChange",
    `Money Change (extra paid) on ${props.payment.shops?.shop_name ?? "shop"} bill`,
    "Extra cash paid beyond the bill",
  );
}

function CollectorControl({
  props,
  api,
  className,
}: {
  props: RowProps;
  api: DraftApi;
  className?: string;
}) {
  const { payment, canUpdate, collectors, saving } = props;
  const chosen = collectors.find((c) => c.id === api.draft.collectorId);
  // A collector whose account has gone still reads correctly on a historical row.
  const shownName =
    api.draft.collectorId === (payment.collected_by_user_id ?? null)
      ? (payment.collected_by ?? chosen?.full_name ?? "Nobody yet")
      : (chosen?.full_name ?? "Nobody yet");
  return (
    <Select
      value={api.draft.collectorId ?? NO_COLLECTOR}
      disabled={!canUpdate || saving}
      onValueChange={(value) => api.set({ collectorId: value === NO_COLLECTOR ? null : value })}
    >
      <SelectTrigger className={className} aria-label="Collected by">
        <SelectValue placeholder="Nobody yet">{shownName}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_COLLECTOR}>Nobody yet</SelectItem>
        {collectors.map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {c.full_name}
            {c.role_name && (
              <span className="ml-1.5 text-xs text-muted-foreground">{c.role_name}</span>
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function CollectedDateControl({
  props,
  api,
  className,
}: {
  props: RowProps;
  api: DraftApi;
  className?: string;
}) {
  return (
    <Input
      type="date"
      value={api.draft.collectedDate}
      readOnly={!props.canUpdate}
      disabled={props.saving}
      aria-label="Date of collection"
      className={className}
      onChange={(e) => api.set({ collectedDate: e.target.value })}
    />
  );
}

/**
 * When the shop has promised to pay. Once that day has passed on a bill that
 * still isn't settled, the date turns red — the promises that have slipped
 * are what a collector plans the day's round from.
 */
function ExpectedDateControl({
  props,
  api,
  className,
}: {
  props: RowProps;
  api: DraftApi;
  className?: string;
}) {
  const expected = api.draft.expectedDate;
  const overdue = !!expected && props.payment.status !== "Received" && expected < todayISO();
  return (
    <Input
      type="date"
      value={expected}
      readOnly={!props.canUpdate}
      disabled={props.saving}
      aria-label="Expected collection date"
      title={overdue ? "The promised date has passed" : undefined}
      className={cn(className, overdue && "border-destructive text-destructive")}
      onChange={(e) => api.set({ expectedDate: e.target.value })}
    />
  );
}

/** Submits the whole entry at once; lit up only while there is something to submit. */
function SaveEntry({
  props,
  api,
  className,
}: {
  props: RowProps;
  api: DraftApi;
  className?: string;
}) {
  if (!props.canUpdate) return null;
  return (
    <div className={cn("flex items-center justify-end gap-1.5", className)}>
      {api.dirty && !props.saving && (
        <Button variant="ghost" size="sm" onClick={api.reset}>
          Cancel
        </Button>
      )}
      <Button
        size="sm"
        disabled={!api.dirty || props.saving}
        onClick={() => void api.save()}
        aria-label={`Save payment entry for ${props.payment.shops?.shop_name ?? "shop"}`}
      >
        {props.saving ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}

function PaymentTableRow(props: RowProps) {
  const api = usePaymentDraft(props);
  const p = props.payment;
  return (
    <TableRow
      className={cn(
        p.status === "Received" && "bg-success/5",
        api.dirty && "bg-warning/5 ring-1 ring-inset ring-warning/30",
      )}
    >
      <TableCell className="whitespace-nowrap">{dateLabel(p.payment_date)}</TableCell>
      <TableCell className="font-medium">
        {p.shops?.shop_name ?? "—"}
        {p.shops?.label_name && <p className="text-xs text-muted-foreground">{p.shops.label_name}</p>}
      </TableCell>
      <TableCell className="num text-right">{p.orders?.order_no ?? "—"}</TableCell>
      <TableCell className="num text-right font-semibold">{inr(p.amount)}</TableCell>
      <TableCell>
        <ReceivedControl props={props} api={api} className="justify-end" />
      </TableCell>
      <TableCell>
        <DiscountControl props={props} api={api} />
      </TableCell>
      <TableCell>
        <MoneyChangeControl props={props} api={api} />
      </TableCell>
      <TableCell
        className={cn(
          "num text-right font-semibold",
          p.balance > 0 ? "text-destructive" : "text-success",
        )}
      >
        {p.balance > 0 ? inr(p.balance) : "—"}
      </TableCell>
      <TableCell>
        <PaymentStatusBadge payment={p} />
      </TableCell>
      <TableCell>
        <CollectorControl props={props} api={api} className="w-[160px]" />
      </TableCell>
      <TableCell>
        <CollectedDateControl props={props} api={api} className="w-[150px]" />
      </TableCell>
      <TableCell>
        <ExpectedDateControl props={props} api={api} className="w-[150px]" />
      </TableCell>
      <TableCell>
        <SaveEntry props={props} api={api} />
      </TableCell>
    </TableRow>
  );
}

function PaymentCardItem(props: RowProps) {
  const api = usePaymentDraft(props);
  const p = props.payment;
  return (
    <RecordCard
      className={cn(
        p.status === "Received" && "bg-success/5",
        api.dirty && "bg-warning/5 ring-1 ring-inset ring-warning/30",
      )}
      title={p.shops?.shop_name ?? "—"}
      subtitle={
        <>
          {p.shops?.label_name && <span>{p.shops.label_name} · </span>}
          Order {p.orders?.order_no ?? "—"} · {dateLabel(p.payment_date)}
        </>
      }
      badge={<PaymentStatusBadge payment={p} />}
    >
      <RecordField label="Bill amount">
        <span className="num font-semibold">{inr(p.amount)}</span>
      </RecordField>
      <RecordField label="Balance">
        <span
          className={cn("num font-semibold", p.balance > 0 ? "text-destructive" : "text-success")}
        >
          {p.balance > 0 ? inr(p.balance) : "Settled"}
        </span>
      </RecordField>
      <RecordField label="Received">
        <ReceivedControl props={props} api={api} className="justify-end" />
      </RecordField>
      <RecordField label="Discount">
        <DiscountControl props={props} api={api} />
      </RecordField>
      <RecordField label="Money Change">
        <MoneyChangeControl props={props} api={api} />
      </RecordField>
      <RecordField label="Collected by" align="stretch">
        <CollectorControl props={props} api={api} className="w-full sm:max-w-[260px]" />
      </RecordField>
      <RecordField label="Date of collection" align="stretch">
        <CollectedDateControl props={props} api={api} className="w-full sm:max-w-[260px]" />
      </RecordField>
      <RecordField label="Expected collection date" align="stretch">
        <ExpectedDateControl props={props} api={api} className="w-full sm:max-w-[260px]" />
      </RecordField>
      <RecordField label="Entry" align="stretch">
        <SaveEntry props={props} api={api} />
      </RecordField>
    </RecordCard>
  );
}

/**
 * The status a payment's two money figures add up to. Settled bills get the
 * green tick — the one thing a collector scanning the column is looking for.
 */
function PaymentStatusBadge({ payment }: { payment: PaymentRecord }) {
  if (payment.status === "Received") {
    return (
      <Badge className="gap-1 whitespace-nowrap border-transparent bg-success text-success-foreground hover:bg-success/90">
        <CheckCircle2 className="size-3.5" /> Paid in full
      </Badge>
    );
  }
  if (payment.status === "Partial") {
    return (
      <Badge variant="outline" className="whitespace-nowrap border-warning text-warning">
        Part paid · {inr(payment.balance)} left
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="whitespace-nowrap">
      Not paid
    </Badge>
  );
}
