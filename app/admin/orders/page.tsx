"use client";

// Supplier orders: make one (by hand or from the supplier's Excel/CSV list),
// then receive it when the goods arrive. Only receiving changes stock.

import { useCallback, useEffect, useMemo, useState } from "react";
import { refresh, useClinic } from "@/lib/store";
import { notify } from "@/lib/toast";
import { money, medicineLabel } from "@/components/SaleReceipt";
import { Button, Card, EmptyState, Field, PageHeader, cn, inputClass } from "@/components/ui";
import { parseSupplierList } from "@/lib/order-import";
import { downloadCsv, fileStamp, toCsv } from "@/lib/export";
import Link from "next/link";
import { useSuppliers } from "@/lib/suppliers";
import { orderMoney } from "@/lib/order-money";
import { shareLumpSum } from "@/lib/reorder";
import type { Medicine } from "@/lib/types";

interface Line {
  id: string;
  medicineId: string | null;
  name: string;
  quantity: number;
  received: number;
  unitCost: number;
}
interface Order {
  id: string;
  number: string;
  supplier: string;
  status: "ordered" | "partial" | "received" | "cancelled";
  lines: Line[];
  createdAt: string;
  createdBy: string | null;
  payments: { amount: number; method: string; reference: string | null; paidAt: string; by: string | null }[];
}
interface DraftLine {
  key: string;
  medicineId: string | null;
  name: string;
  quantity: string;
  unitCost: string;
}

const STATUS = {
  ordered: ["Ordered", "bg-sky-50 text-sky-700 ring-sky-200"],
  partial: ["Part received", "bg-amber-50 text-amber-800 ring-amber-200"],
  received: ["Received", "bg-emerald-50 text-emerald-700 ring-emerald-200"],
  cancelled: ["Cancelled", "bg-zinc-100 text-zinc-500 ring-zinc-200"],
} as const;

const tidy = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Exact name matches only: a near miss is linked by a person, not guessed. */
function matcher(medicines: Medicine[]) {
  const byName = new Map<string, string | null>();
  for (const m of medicines) {
    for (const key of new Set([tidy(medicineLabel(m)), tidy(m.name)])) {
      // Two medicines with the same name: leave it to the person.
      byName.set(key, byName.has(key) && byName.get(key) !== m.id ? null : m.id);
    }
  }
  return (name: string) => byName.get(tidy(name)) ?? null;
}

async function post(body: object): Promise<string | null> {
  try {
    const res = await fetch("/api/purchase-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return null;
    return ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "That didn't save.";
  } catch {
    return "Network error. Try again.";
  }
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/purchase-orders");
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setError(body.error ?? "Could not load orders.");
      setOrders(body.orders);
      setError(null);
    } catch {
      setError("Could not load orders.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once on arrival
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Supplier orders"
        subtitle="Order from a supplier, then receive the goods into stock when they arrive."
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => setCreating((v) => !v)}>{creating ? "Close" : "+ New order"}</Button>
        <Link href="/admin/reorder" className="text-sm font-medium text-teal-700 underline">
          Order from the reorder list
        </Link>
      </div>
      {creating && (
        <NewOrder
          onSaved={() => {
            setCreating(false);
            void load();
          }}
        />
      )}
      {orders && orders.length > 0 && (
        <Card>
          <p className="text-xs font-semibold uppercase text-zinc-500">Owed to suppliers for goods received</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{money(orders.reduce((s, o) => s + orderMoney(o).owed, 0))}</p>
        </Card>
      )}
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {!orders ? (
        !error && <EmptyState>Loading…</EmptyState>
      ) : orders.length === 0 ? (
        <EmptyState>No supplier orders yet.</EmptyState>
      ) : (
        orders.map((order) => {
          const [label, style] = STATUS[order.status];
          const open = openId === order.id;
          return (
            <Card key={order.id}>
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {order.number} · {order.supplier}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {new Date(order.createdAt).toLocaleDateString("en-KE", { dateStyle: "medium" })} ·{" "}
                    {order.lines.length} medicine{order.lines.length === 1 ? "" : "s"} ·{" "}
                    {money(orderMoney(order).total)} · paid {money(orderMoney(order).paid)}
                    {orderMoney(order).owed > 0 ? ` · owe ${money(orderMoney(order).owed)}` : ""}
                    {order.createdBy ? ` · by ${order.createdBy}` : ""}
                  </p>
                </div>
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", style)}>{label}</span>
                <Button size="sm" variant="secondary" onClick={() => setOpenId(open ? null : order.id)}>
                  {open ? "Close" : order.status === "ordered" || order.status === "partial" ? "Receive / pay" : orderMoney(order).balance > 0 ? "Pay" : "View"}
                </Button>
              </div>
              {open && (
                <>
                  <OrderDetail key={`${order.id}-${order.status}`} order={order} onChanged={load} />
                  <Payments order={order} onChanged={load} />
                </>
              )}
            </Card>
          );
        })
      )}
    </div>
  );
}

/** Choose which catalogue medicine a line is — from the supplier's own list
 *  when there is one. */
function LinkMedicine({
  value,
  allowed,
  onPick,
}: {
  value: string | null;
  allowed?: Set<string>;
  onPick: (id: string | null) => void;
}) {
  const data = useClinic();
  const [query, setQuery] = useState("");
  const linked = data.medicines.find((m) => m.id === value);
  if (linked) {
    return (
      <span className="text-xs text-emerald-700">
        {medicineLabel(linked)} · {linked.stock} in stock{" "}
        <button type="button" className="underline" onClick={() => onPick(null)}>change</button>
      </span>
    );
  }
  if (allowed) {
    return (
      <select aria-label="Choose a medicine" className={cn(inputClass, "h-8 w-full py-0 text-xs")} value="" onChange={(e) => onPick(e.target.value || null)}>
        <option value="">Choose from this supplier&apos;s medicines…</option>
        {data.medicines.filter((m) => allowed.has(m.id)).map((m) => (
          <option key={m.id} value={m.id}>{medicineLabel(m)}</option>
        ))}
      </select>
    );
  }
  const needle = tidy(query);
  const matches = needle.length < 2 ? [] : data.medicines.filter((m) => tidy(medicineLabel(m)).includes(needle)).slice(0, 6);
  return (
    <div>
      <input
        aria-label="Link to a medicine"
        className={cn(inputClass, "h-8 w-full border-amber-400 text-xs")}
        placeholder="Not matched — search to link…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {matches.length > 0 && (
        <ul className="mt-1 divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white text-xs">
          {matches.map((m) => (
            <li key={m.id}>
              <button type="button" className="w-full px-2 py-1.5 text-left hover:bg-teal-50" onClick={() => onPick(m.id)}>
                {medicineLabel(m)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NewOrder({ onSaved }: { onSaved: () => void }) {
  const data = useClinic();
  const [supplier, setSupplier] = useState("");
  const { suppliers, error: suppliersError } = useSuppliers();
  const record = suppliers?.find((s) => s.name === supplier);
  const allowed = useMemo(() => new Set(record?.medicineIds ?? []), [record]);
  const match = useMemo(() => matcher(data.medicines.filter((m) => allowed.has(m.id))), [data.medicines, allowed]);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [lumpSum, setLumpSum] = useState(""); // one price for the whole order
  const [pasted, setPasted] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const add = (rows: Omit<DraftLine, "key">[]) =>
    setLines((all) => [...all, ...rows.map((r) => ({ ...r, key: crypto.randomUUID() }))]);
  const update = (key: string, patch: Partial<DraftLine>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const importText = (text: string) => {
    const result = parseSupplierList(text);
    if ("error" in result) {
      setNote(null);
      return setError(result.error);
    }
    setError(null);
    add(
      result.lines.map((l) => ({
        medicineId: match(l.name),
        name: l.name,
        quantity: String(l.quantity),
        unitCost: String(l.unitCost),
      })),
    );
    setPasted("");
    setNote(`${result.lines.length} line(s) added${result.skipped ? `, ${result.skipped} skipped (missing name, quantity or cost)` : ""}.`);
  };

  // With a lump sum, each line takes its share of the one price.
  const lump = Number(lumpSum) > 0 ? Number(lumpSum) : null;
  const shares =
    lump === null
      ? null
      : shareLumpSum(lines.map((l) => ({ quantity: Number(l.quantity) || 0, unitCost: Number(l.unitCost) || 0 })), lump);
  const unitCostOf = (l: DraftLine) => (shares ? shares[lines.indexOf(l)] : Number(l.unitCost) || 0);

  const download = () =>
    downloadCsv(
      `carepharm-clinic-order-${fileStamp()}.csv`,
      toCsv<DraftLine>(
        [
          { header: "Name", value: (l) => l.name },
          { header: "Quantity", value: (l) => l.quantity },
          { header: "Cost", value: (l) => (lump === null ? l.unitCost : unitCostOf(l)) },
        ],
        lines,
      ),
    );

  const save = async () => {
    setBusy(true);
    setError(null);
    const failed = await post({
      action: "create",
      supplier,
      lines: lines.map((l) => ({ ...l, quantity: Number(l.quantity), unitCost: unitCostOf(l) })),
    });
    setBusy(false);
    if (failed) return setError(failed);
    notify("success", "Order saved. Stock changes when you receive it.");
    onSaved();
  };

  const unmatched = lines.filter((l) => !l.medicineId).length;
  const total = lump ?? lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0);

  return (
    <Card className="space-y-4">
      <Field label="Supplier">
        <select
          className={`${inputClass} w-full`}
          value={supplier}
          onChange={(e) => {
            setSupplier(e.target.value);
            setLines([]); // the last supplier's medicines don't carry over
          }}
        >
          <option value="">Choose a supplier…</option>
          {suppliers?.map((s) => (
            <option key={s.id} value={s.name}>{s.name}</option>
          ))}
        </select>
      </Field>
      <Link href="/admin/suppliers" className="text-xs font-medium text-teal-700 underline">Manage suppliers</Link>
      {suppliersError && <p className="text-xs text-red-700">{suppliersError}</p>}
      {!record ? null : (<>

      <div className="rounded-xl border border-dashed border-teal-700/30 bg-teal-50/40 p-3">
        <p className="text-sm font-semibold">Import the supplier&apos;s list</p>
        <p className="mb-2 text-xs text-zinc-600">
          Copy the cells in Excel, including the headings (Name, Quantity, Cost), and paste them here. Or choose a CSV file.
        </p>
        <textarea
          aria-label="Paste from Excel"
          className={`${inputClass} h-20 w-full py-2 font-mono text-xs`}
          placeholder={"Name\tQuantity\tCost"}
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={!pasted.trim()} onClick={() => importText(pasted)}>
            Add pasted rows
          </Button>
          <input
            aria-label="Choose a CSV file"
            type="file"
            accept=".csv,.tsv,.txt"
            className="text-xs"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) importText(await file.text());
            }}
          />
          <button
            type="button"
            className="text-xs font-medium text-teal-700 underline"
            onClick={() => downloadCsv("carepharm-clinic-order-template.csv", "Name,Quantity,Cost\n")}
          >
            Download blank template
          </button>
        </div>
        {note && <p className="mt-2 text-xs text-emerald-700">{note}</p>}
      </div>

      {lines.map((l) => (
        <div key={l.key} className="grid items-start gap-2 border-b border-zinc-100 pb-3 sm:grid-cols-[2fr_90px_110px_2fr_auto]">
          <input aria-label="Name on the order" className={`${inputClass} w-full`} value={l.name} onChange={(e) => update(l.key, { name: e.target.value })} />
          <input aria-label="Quantity" className={`${inputClass} w-full`} type="number" min="1" placeholder="Qty" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} />
          <input aria-label="Cost per unit" className={`${inputClass} w-full disabled:bg-zinc-100`} type="number" min="0" step="0.01" placeholder="Cost" disabled={lump !== null} value={lump === null ? l.unitCost : unitCostOf(l)} onChange={(e) => update(l.key, { unitCost: e.target.value })} />
          <LinkMedicine
            value={l.medicineId}
            allowed={allowed}
            onPick={(id) => {
              const m = data.medicines.find((x) => x.id === id);
              update(l.key, {
                medicineId: id,
                ...(m && !l.name && { name: medicineLabel(m) }),
                ...(m && !l.unitCost && m.costPrice && { unitCost: String(m.costPrice) }),
              });
            }}
          />
          <Button size="sm" variant="ghost" onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}>
            Remove
          </Button>
        </div>
      ))}

      <Button size="sm" variant="secondary" onClick={() => add([{ medicineId: null, name: "", quantity: "", unitCost: "" }])}>
        + Add a line
      </Button>

      {unmatched > 0 && (
        <p className="text-xs text-amber-800">
          {unmatched} line(s) not matched to this supplier&apos;s medicines. Choose them here or when you receive. To add
          to the supplier&apos;s list, go to Manage suppliers.
        </p>
      )}
      <div className="max-w-xs">
        <Field label="Lump sum for the whole order (optional)">
          <input className={`${inputClass} w-full`} type="number" min="0" step="0.01" placeholder="Leave empty to price each line" value={lumpSum} onChange={(e) => setLumpSum(e.target.value)} />
        </Field>
      </div>
      {lump !== null && <p className="text-xs text-zinc-600">The total is shared across the lines to give each medicine a cost.</p>}

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || lines.length === 0 || !supplier.trim()} onClick={save}>
          {busy ? "Saving…" : `Save order · ${money(total)}`}
        </Button>
        <Button variant="secondary" disabled={lines.length === 0} onClick={download}>
          Download for supplier (Excel)
        </Button>
      </div>
      </>)}
    </Card>
  );
}

function OrderDetail({ order, onChanged }: { order: Order; onChanged: () => Promise<void> }) {
  const data = useClinic();
  const { suppliers } = useSuppliers();
  const record = suppliers?.find((s) => s.name === order.supplier);
  const allowed = useMemo(() => record && new Set(record.medicineIds), [record]);
  const match = useMemo(() => matcher(data.medicines), [data.medicines]);
  const open = order.status === "ordered" || order.status === "partial";
  const [entries, setEntries] = useState(() =>
    Object.fromEntries(
      order.lines.map((l) => [
        l.id,
        {
          medicineId: l.medicineId ?? match(l.name),
          quantity: String(Math.max(0, l.quantity - l.received)),
          unitCost: String(l.unitCost),
          batchNumber: "",
          expiryDate: "",
        },
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (id: string, patch: object) => setEntries((e) => ({ ...e, [id]: { ...e[id], ...patch } }));

  const run = async (body: object, done: string) => {
    setBusy(true);
    setError(null);
    const failed = await post(body);
    setBusy(false);
    if (failed) setError(failed);
    else notify("success", done);
    refresh(); // stock levels changed
    await onChanged();
  };

  const receive = () =>
    run(
      {
        action: "receive",
        id: order.id,
        deliveries: order.lines
          .filter((l) => l.received < l.quantity)
          .map((l) => ({ lineId: l.id, ...entries[l.id], quantity: Number(entries[l.id].quantity), unitCost: Number(entries[l.id].unitCost) })),
      },
      "Goods received into stock.",
    );

  const arriving = order.lines.reduce((s, l) => s + (l.received < l.quantity ? Number(entries[l.id].quantity) || 0 : 0), 0);

  return (
    <div className="mt-4 space-y-3 border-t border-zinc-100 pt-3">
      {order.lines.map((l) => {
        const entry = entries[l.id];
        const left = l.quantity - l.received;
        return (
          <div key={l.id} className="rounded-lg border border-zinc-200 p-3">
            <p className="text-sm font-medium">{l.name}</p>
            <p className="mb-2 text-xs text-zinc-500">
              Ordered {l.quantity} @ {money(l.unitCost)} · received {l.received}
              {left > 0 ? ` · ${left} to come` : ""}
            </p>
            {open && left > 0 && (
              <>
                <LinkMedicine value={entry.medicineId} allowed={allowed} onPick={(id) => update(l.id, { medicineId: id })} />
                <div className="mt-2 grid gap-2 sm:grid-cols-4">
                  <Field label="Arrived now">
                    <input className={`${inputClass} w-full`} type="number" min="0" max={left} value={entry.quantity} onChange={(e) => update(l.id, { quantity: e.target.value })} />
                  </Field>
                  <Field label="Cost per unit">
                    <input className={`${inputClass} w-full`} type="number" min="0" step="0.01" value={entry.unitCost} onChange={(e) => update(l.id, { unitCost: e.target.value })} />
                  </Field>
                  <Field label="Batch (optional)">
                    <input className={`${inputClass} w-full`} value={entry.batchNumber} onChange={(e) => update(l.id, { batchNumber: e.target.value })} />
                  </Field>
                  <Field label="Expiry (optional)">
                    <input className={`${inputClass} w-full`} type="date" value={entry.expiryDate} onChange={(e) => update(l.id, { expiryDate: e.target.value })} />
                  </Field>
                </div>
              </>
            )}
          </div>
        );
      })}
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {open && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || arriving <= 0} onClick={receive}>
            {busy ? "Saving…" : `Receive ${arriving} unit(s) into stock`}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (confirm(`Cancel what is still to come on ${order.number}?`)) void run({ action: "cancel", id: order.id }, "Order cancelled.");
            }}
          >
            Cancel order
          </Button>
        </div>
      )}
    </div>
  );
}

const METHOD_LABELS: Record<string, string> = { cash: "Cash", mpesa: "M-Pesa", card: "Card", bank: "Bank" };

/** What has been paid on an order, and recording another payment. */
function Payments({ order, onChanged }: { order: Order; onChanged: () => Promise<void> }) {
  const { total, received, paid, owed, balance } = orderMoney(order);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("mpesa");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const failed = await post({ action: "pay", id: order.id, amount: Number(amount), method, reference });
    setBusy(false);
    if (failed) return setError(failed);
    setAmount("");
    setReference("");
    notify("success", "Payment recorded.");
    await onChanged();
  };

  return (
    <div className="mt-4 border-t border-zinc-100 pt-3">
      <p className="text-sm font-semibold">Supplier payment</p>
      <p className="text-xs text-zinc-600">
        Order {money(total)} · received {money(received)} · paid {money(paid)} · owed now <strong>{money(owed)}</strong>
      </p>
      {order.payments.map((p, i) => (
        <p key={i} className="mt-1 text-xs text-zinc-500">
          {new Date(p.paidAt).toLocaleDateString("en-KE", { dateStyle: "medium" })} · {money(p.amount)} ·{" "}
          {METHOD_LABELS[p.method] ?? p.method}
          {p.reference ? ` · ${p.reference}` : ""}
          {p.by ? ` · ${p.by}` : ""}
        </p>
      ))}
      {balance > 0 && (
        <form onSubmit={pay} className="mt-2 grid items-end gap-2 sm:grid-cols-4">
          <Field label="Amount (KSh)">
            <input className={`${inputClass} w-full`} type="number" min="0.01" step="0.01" max={balance} value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </Field>
          <Field label="Paid by">
            <select className={`${inputClass} w-full`} value={method} onChange={(e) => setMethod(e.target.value)}>
              {Object.entries(METHOD_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </Field>
          <Field label="Reference (optional)">
            <input className={`${inputClass} w-full`} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Record payment"}</Button>
          <button type="button" className="text-left text-xs text-teal-700 underline sm:col-span-4" onClick={() => setAmount(String(owed > 0 ? owed : balance))}>
            Fill in {money(owed > 0 ? owed : balance)}
          </button>
        </form>
      )}
      {error && <p className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    </div>
  );
}
