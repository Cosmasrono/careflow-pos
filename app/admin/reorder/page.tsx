"use client";

// The reorder list: every active medicine with what is left and what has been
// selling. Type the new quantities, price them one by one or as a lump sum,
// and turn them into a supplier order.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSuppliers } from "@/lib/suppliers";
import { useClinic } from "@/lib/store";
import { notify } from "@/lib/toast";
import { activeStock, shareLumpSum, type StockRow } from "@/lib/reorder";
import { downloadCsv, fileStamp, toCsv } from "@/lib/export";
import { money, medicineLabel } from "@/components/SaleReceipt";
import { Button, Card, Field, PageHeader, cn, inputClass } from "@/components/ui";

interface ExistingOrder {
  status: string;
  lines: { medicineId: string | null; quantity: number; received: number }[];
}

export default function ReorderPage() {
  const data = useClinic();
  const router = useRouter();
  const [orders, setOrders] = useState<ExistingOrder[] | null>(null);
  const [view, setView] = useState<"low" | "all">("low");
  const [query, setQuery] = useState("");
  // Only what has been typed; everything else follows the suggestion.
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [costs, setCosts] = useState<Record<string, string>>({});
  const [supplier, setSupplier] = useState("");
  const { suppliers, error: suppliersError } = useSuppliers();
  const [pricing, setPricing] = useState<"each" | "lump">("each");
  const [lumpSum, setLumpSum] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/purchase-orders")
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error);
        setOrders(body.orders);
      })
      .catch((e: Error) => {
        setError(e.message || "Could not load existing orders.");
        setOrders([]);
      });
  }, []);

  const onOrder = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of orders ?? []) {
      if (o.status !== "ordered" && o.status !== "partial") continue;
      for (const l of o.lines) {
        if (l.medicineId && l.received < l.quantity) {
          map.set(l.medicineId, (map.get(l.medicineId) ?? 0) + l.quantity - l.received);
        }
      }
    }
    return map;
  }, [orders]);

  const record = suppliers?.find((s) => s.name === supplier);
  const rows = useMemo(
    () => (record ? activeStock(data, onOrder, new Set(record.medicineIds)) : []),
    [data, onOrder, record],
  );
  const needle = query.trim().toLowerCase();
  const shown = rows.filter(
    (r) => (view === "all" || r.low) && (!needle || medicineLabel(r.medicine).toLowerCase().includes(needle)),
  );

  const quantityOf = (r: StockRow) => quantities[r.medicine.id] ?? (r.suggested ? String(r.suggested) : "");
  const costOf = (r: StockRow) => costs[r.medicine.id] ?? (r.medicine.costPrice ? String(r.medicine.costPrice) : "");

  // What will be ordered: every row with a quantity, shown or filtered away.
  const picked = rows.filter((r) => Number(quantityOf(r)) >= 1);
  const lines = picked.map((r) => ({ quantity: Math.round(Number(quantityOf(r))), unitCost: Number(costOf(r)) || 0 }));
  const lump = pricing === "lump" && Number(lumpSum) > 0 ? Number(lumpSum) : null;
  const unitCosts = lump === null ? lines.map((l) => l.unitCost) : shareLumpSum(lines, lump);
  const total = lump ?? lines.reduce((s, l) => s + l.quantity * l.unitCost, 0);
  const sharedCost = new Map(picked.map((r, i) => [r.medicine.id, unitCosts[i]]));

  const clearAll = () => setQuantities(Object.fromEntries(rows.map((r) => [r.medicine.id, ""])));

  const download = () =>
    downloadCsv(
      `carepharm-clinic-order-${fileStamp()}.csv`,
      toCsv<number>(
        [
          { header: "Name", value: (i) => medicineLabel(picked[i].medicine) },
          { header: "Quantity", value: (i) => lines[i].quantity },
          { header: "Cost", value: (i) => unitCosts[i] || "" },
        ],
        picked.map((_, i) => i),
      ),
    );

  const createOrder = async () => {
    setError(null);
    if (!record) return setError("Choose a supplier.");
    if (pricing === "lump" && lump === null) return setError("Enter the lump sum.");
    setBusy(true);
    const res = await fetch("/api/purchase-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create",
        supplier,
        lines: picked.map((r, i) => ({
          medicineId: r.medicine.id,
          name: medicineLabel(r.medicine),
          quantity: lines[i].quantity,
          unitCost: unitCosts[i],
        })),
      }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const body = await res?.json().catch(() => null);
      return setError(body?.error ?? "The order didn't save. Try again.");
    }
    notify("success", "Order saved. Receive it when the goods arrive.");
    router.push("/admin/orders");
  };

  const tab = (active: boolean) =>
    cn("rounded-md px-3 py-1", active ? "bg-teal-700 text-white" : "text-zinc-600 hover:bg-zinc-50");

  return (
    <div className="space-y-4">
      <PageHeader
        title="Reorder list"
        subtitle="Choose a supplier to see their medicines, what is left and what has been selling."
      />

      <Card className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Supplier"
          className={cn(inputClass, "h-8 w-56 py-0 text-xs font-semibold")}
          value={supplier}
          onChange={(e) => setSupplier(e.target.value)}
        >
          <option value="">Choose a supplier…</option>
          {suppliers?.map((s) => (
            <option key={s.id} value={s.name}>{s.name}</option>
          ))}
        </select>
        <Link href="/admin/suppliers" className="text-xs font-medium text-teal-700 underline">Manage suppliers</Link>
        {suppliersError && <span className="text-xs text-red-700">{suppliersError}</span>}
        <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5 text-xs font-medium">
          <button type="button" className={tab(view === "low")} onClick={() => setView("low")}>
            Low stock ({rows.filter((r) => r.low).length})
          </button>
          <button type="button" className={tab(view === "all")} onClick={() => setView("all")}>
            All theirs ({rows.length})
          </button>
        </div>
        <input
          aria-label="Search medicine"
          className={cn(inputClass, "h-8 w-56 text-xs")}
          placeholder="Search medicine…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button size="sm" variant="ghost" className="ml-auto" disabled={picked.length === 0} onClick={clearAll}>
          Clear all quantities
        </Button>
      </Card>

      <Card className="p-0">
        <div className="max-h-[55vh] overflow-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="sticky top-0 bg-zinc-50 text-xs text-zinc-500">
              <tr>
                <th className="py-2 pl-4 font-semibold">Medicine</th>
                <th className="py-2 text-right font-semibold">In stock</th>
                <th className="py-2 text-right font-semibold">Reorder level</th>
                <th className="py-2 text-right font-semibold">Sold (30 days)</th>
                <th className="py-2 text-right font-semibold">On order</th>
                <th className="py-2 pl-4 font-semibold">New order qty</th>
                <th className="py-2 font-semibold">Cost each</th>
                <th className="py-2 pr-4 text-right font-semibold">Line total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {shown.map((r) => {
                const id = r.medicine.id;
                const quantity = Number(quantityOf(r)) || 0;
                const cost = sharedCost.get(id) ?? (Number(costOf(r)) || 0);
                return (
                  <tr key={id} className={quantity > 0 ? "bg-teal-50/40" : undefined}>
                    <td className="py-2 pl-4 font-medium">{medicineLabel(r.medicine)}</td>
                    <td className={cn("py-2 text-right tabular-nums", r.low && "font-semibold text-red-700")}>{r.medicine.stock}</td>
                    <td className="py-2 text-right tabular-nums">{r.level}</td>
                    <td className="py-2 text-right tabular-nums">{r.sold30}</td>
                    <td className="py-2 text-right tabular-nums">{r.onOrder || "—"}</td>
                    <td className="py-2 pl-4">
                      <input
                        aria-label={`New order quantity for ${medicineLabel(r.medicine)}`}
                        className={cn(inputClass, "h-8 w-24 text-xs")}
                        type="number"
                        min="0"
                        value={quantityOf(r)}
                        onChange={(e) => setQuantities((q) => ({ ...q, [id]: e.target.value }))}
                      />
                    </td>
                    <td className="py-2">
                      <input
                        aria-label={`Cost each for ${medicineLabel(r.medicine)}`}
                        className={cn(inputClass, "h-8 w-24 text-xs disabled:bg-zinc-100")}
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={lump !== null}
                        value={lump !== null && quantity > 0 ? cost : costOf(r)}
                        onChange={(e) => setCosts((c) => ({ ...c, [id]: e.target.value }))}
                      />
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">{quantity > 0 ? money(quantity * cost) : "—"}</td>
                  </tr>
                );
              })}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-zinc-400">
                    {!orders || !suppliers
                      ? "Loading…"
                      : !record
                        ? "Choose a supplier above."
                        : rows.length === 0
                          ? "No medicines listed for this supplier. Add them under Manage suppliers."
                          : "Nothing is low. See All theirs."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="grid gap-3 sm:grid-cols-3">
        <Field label="How is it priced?">
          <select className={`${inputClass} w-full`} value={pricing} onChange={(e) => setPricing(e.target.value as "each" | "lump")}>
            <option value="each">Each medicine separately</option>
            <option value="lump">One lump sum</option>
          </select>
        </Field>
        {pricing === "lump" && (
          <Field label="Lump sum (KSh)">
            <input className={`${inputClass} w-full`} type="number" min="0" step="0.01" value={lumpSum} onChange={(e) => setLumpSum(e.target.value)} />
          </Field>
        )}
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700 sm:col-span-3">{error}</p>}
        <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
          <p className="mr-auto text-sm">
            {picked.length} medicine{picked.length === 1 ? "" : "s"} · <strong>{money(total)}</strong>
          </p>
          <Button variant="secondary" disabled={picked.length === 0} onClick={download}>
            Download for supplier (Excel)
          </Button>
          <Button disabled={busy || !orders || picked.length === 0 || picked.length > 500} onClick={createOrder}>
            {busy ? "Saving…" : "Create order"}
          </Button>
        </div>
        {picked.length > 500 && (
          <p className="text-xs text-red-700 sm:col-span-3">An order holds 500 medicines at most. Clear some quantities.</p>
        )}
      </Card>
    </div>
  );
}
