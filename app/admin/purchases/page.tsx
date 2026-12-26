"use client";

// Money going out, tracked in one place like Sales: stock bought from
// suppliers and the clinic's running expenses. They stay separate records —
// a purchase puts units on the shelf and reaches profit as each is sold; an
// expense counts against profit straight away.

import { useEffect, useState } from "react";
import { addExpense, deleteExpense, receiveStock, useClinic } from "@/lib/store";
import { fetchInventoryLog, type InventoryLog } from "@/components/InventoryEvents";
import { useSession } from "@/components/SessionProvider";
import { canView } from "@/lib/auth/roles";
import { money, medicineLabel } from "@/components/SaleReceipt";
import { Button, Card, Field, PageHeader, cn, inputClass } from "@/components/ui";
import { downloadCsv, fileStamp, toCsv } from "@/lib/export";
import type { ExpenseCategory } from "@/lib/types";

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIODS = [
  ["today", "Today"],
  ["7d", "7 days"],
  ["30d", "30 days"],
  ["month", "This month"],
  ["all", "All time"],
] as const;
type Period = (typeof PERIODS)[number][0];
type Kind = "all" | "purchase" | "expense";

const CATEGORIES: [ExpenseCategory, string][] = [
  ["rent", "Rent"],
  ["salaries", "Salaries"],
  ["utilities", "Utilities"],
  ["supplies", "Supplies"],
  ["equipment", "Equipment"],
  ["other", "Other"],
];

interface Row {
  id: string;
  at: string;
  kind: "purchase" | "expense";
  what: string;
  detail: string;
  amount: number | null; // null: a delivery recorded without its cost
  by: string;
}

function periodStart(period: Period): number {
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (period === "today") return midnight;
  if (period === "7d") return midnight - 6 * DAY_MS;
  if (period === "30d") return midnight - 29 * DAY_MS;
  if (period === "month") return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return 1; // not 0: the stock log reads 0 as "use the default window"
}

export default function PurchasesAndExpensesPage() {
  const data = useClinic();
  const session = useSession();
  // Pharmacists record purchases; the clinic's expenses are for admins.
  const seesExpenses = !!session && canView(session.role, "clinic.finance.manage");

  const [period, setPeriod] = useState<Period>("30d");
  const [kind, setKind] = useState<Kind>("all");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<"purchase" | "expense" | null>(null);
  const [log, setLog] = useState<InventoryLog | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [saves, setSaves] = useState(0); // reloads the deliveries after a purchase

  useEffect(() => {
    let cancelled = false;
    fetchInventoryLog({ from: periodStart(period), type: "receive", limit: 500 })
      .then((d) => {
        if (cancelled) return;
        setLog(d);
        setLoadError(false);
      })
      .catch(() => !cancelled && setLoadError(true));
    return () => {
      cancelled = true;
    };
  }, [period, saves]);

  // What was paid and to whom is written into the stock log entry.
  const purchases: Row[] = (log?.events ?? []).map((e) => {
    const cost = e.details?.match(/cost KSh ([\d.]+)/)?.[1];
    const supplier = e.details?.match(/Supplier: (.*)$/)?.[1];
    return {
      id: e.id,
      at: e.createdAt,
      kind: "purchase",
      what: e.medicineName,
      detail: [`${e.quantity} units${cost ? ` @ ${money(Number(cost))}` : ""}`, supplier].filter(Boolean).join(" · "),
      amount: cost === undefined ? null : Number(cost) * e.quantity,
      by: e.byName ?? "",
    };
  });
  const from = periodStart(period);
  const expenses: Row[] = seesExpenses
    ? data.expenses
        .filter((e) => new Date(e.date).getTime() >= from)
        .map((e) => ({
          id: e.id,
          at: e.date,
          kind: "expense",
          what: e.description,
          detail: CATEGORIES.find(([key]) => key === e.category)?.[1] ?? e.category,
          amount: e.amount,
          by: e.recordedBy ?? "",
        }))
    : [];

  const sum = (list: Row[]) => list.reduce((t, r) => t + (r.amount ?? 0), 0);
  const needle = query.trim().toLowerCase();
  const rows = [...purchases, ...expenses]
    .filter(
      (r) =>
        (kind === "all" || r.kind === kind) &&
        (!needle || `${r.what} ${r.detail} ${r.by}`.toLowerCase().includes(needle)),
    )
    .sort((a, b) => b.at.localeCompare(a.at));

  const day = (at: string) => new Date(at).toLocaleDateString("en-KE", { dateStyle: "medium" });
  const exportCsv = () =>
    downloadCsv(
      `carepharm-clinic-money-out-${fileStamp()}.csv`,
      toCsv<Row>(
        [
          { header: "Date", value: (r) => new Date(r.at).toLocaleDateString("en-CA") },
          { header: "Type", value: (r) => (r.kind === "purchase" ? "Purchase" : "Expense") },
          { header: "Item", value: (r) => r.what },
          { header: "Details", value: (r) => r.detail },
          { header: "Amount (KSh)", value: (r) => r.amount ?? "" },
          { header: "Recorded by", value: (r) => r.by },
        ],
        rows,
      ),
    );

  return (
    <div className="space-y-4">
      <PageHeader
        title={seesExpenses ? "Purchases & expenses" : "Purchases"}
        subtitle={
          seesExpenses
            ? "Every shilling going out — stock bought from suppliers and the clinic's running costs."
            : "Stock bought from suppliers."
        }
      />

      <div className={cn("grid gap-3", seesExpenses && "sm:grid-cols-3")}>
        {seesExpenses && <Summary label="Total money out" value={sum(purchases) + sum(expenses)} count={purchases.length + expenses.length} />}
        <Summary label="Stock purchases" value={sum(purchases)} count={purchases.length} />
        {seesExpenses && <Summary label="Expenses" value={sum(expenses)} count={expenses.length} />}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setAdding((a) => (a === "purchase" ? null : "purchase"))}>+ New purchase</Button>
        {seesExpenses && (
          <Button variant="secondary" onClick={() => setAdding((a) => (a === "expense" ? null : "expense"))}>
            + New expense
          </Button>
        )}
      </div>
      {adding === "purchase" && <PurchaseForm onSaved={() => setSaves((n) => n + 1)} />}
      {adding === "expense" && <ExpenseForm onSaved={() => setAdding(null)} />}

      <Card className="flex flex-wrap items-center gap-3">
        <Segmented value={period} onChange={setPeriod} options={PERIODS} />
        {seesExpenses && (
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              ["all", "All"],
              ["purchase", "Purchases"],
              ["expense", "Expenses"],
            ]}
          />
        )}
        <input
          aria-label="Search"
          className={cn(inputClass, "h-8 w-56 text-xs")}
          placeholder="Search item, supplier, category…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button size="sm" variant="secondary" className="ml-auto" disabled={rows.length === 0} onClick={exportCsv}>
          Export CSV
        </Button>
      </Card>

      <Card className="p-0">
        <div className="border-b border-zinc-100 px-4 py-2.5 text-xs text-zinc-500">
          {rows.length} record{rows.length === 1 ? "" : "s"} · {money(sum(rows))}
          {loadError && <span className="ml-2 text-red-700">Could not load purchases. Refresh to try again.</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-500">
              <tr>
                <th className="py-2 pl-4 font-semibold">When</th>
                <th className="py-2 font-semibold">Type</th>
                <th className="py-2 font-semibold">Item</th>
                <th className="py-2 font-semibold">Details</th>
                <th className="py-2 text-right font-semibold">Amount</th>
                <th className="py-2 pl-4 pr-4 font-semibold">Recorded by</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map((r) => (
                <tr key={`${r.kind}-${r.id}`}>
                  <td className="whitespace-nowrap py-2.5 pl-4 text-xs text-zinc-500">{day(r.at)}</td>
                  <td className="py-2.5">
                    <span
                      className={cn(
                        "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset",
                        r.kind === "purchase"
                          ? "bg-sky-50 text-sky-700 ring-sky-200"
                          : "bg-amber-50 text-amber-800 ring-amber-200",
                      )}
                    >
                      {r.kind === "purchase" ? "Purchase" : "Expense"}
                    </span>
                  </td>
                  <td className="py-2.5 font-medium text-zinc-900">{r.what}</td>
                  <td className="py-2.5 text-xs text-zinc-600">{r.detail}</td>
                  <td className="py-2.5 text-right font-semibold tabular-nums">{r.amount === null ? "—" : money(r.amount)}</td>
                  <td className="py-2.5 pl-4 pr-4 text-xs text-zinc-600">
                    {r.by || "—"}
                    {/* A delivery already changed stock, so only expenses can be removed. */}
                    {r.kind === "expense" && (
                      <button
                        type="button"
                        className="ml-3 font-medium text-red-700 underline"
                        onClick={() => {
                          if (confirm(`Delete the expense "${r.what}"?`)) void deleteExpense(r.id);
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-zinc-400">
                    {log ? "Nothing matches these filters." : "Loading…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

const EMPTY_PURCHASE = { quantity: "", cost: "", supplier: "", batchNumber: "", expiryDate: "" };

function PurchaseForm({ onSaved }: { onSaved: () => void }) {
  const data = useClinic();
  const [query, setQuery] = useState("");
  const [medicineId, setMedicineId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_PURCHASE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const medicine = data.medicines.find((m) => m.id === medicineId);
  const needle = query.trim().toLowerCase();
  const matches =
    !medicine && needle.length >= 2
      ? data.medicines.filter((m) => medicineLabel(m).toLowerCase().includes(needle)).slice(0, 8)
      : [];
  const set = (key: keyof typeof EMPTY_PURCHASE) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const total = Number(form.quantity) * Number(form.cost);

  const record = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!medicine) return setError("Choose the medicine from the list.");
    setBusy(true);
    setError(null);
    const err = await receiveStock({
      medicineId: medicine.id,
      quantity: Number(form.quantity),
      costPrice: Number(form.cost),
      batchNumber: form.batchNumber,
      expiryDate: form.expiryDate || undefined,
      notes: form.supplier.trim() ? `Supplier: ${form.supplier.trim()}` : undefined,
    });
    setBusy(false);
    if (err) return setError(err);
    // Keep the supplier: one delivery usually has several medicines.
    setForm((f) => ({ ...EMPTY_PURCHASE, supplier: f.supplier }));
    setMedicineId(null);
    setQuery("");
    onSaved();
  };

  return (
    <Card>
      <form onSubmit={record} className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3">
          <Field label="Medicine">
            <input
              className={`${inputClass} w-full`}
              placeholder="Type at least two letters…"
              value={medicine ? medicineLabel(medicine) : query}
              onChange={(e) => {
                setMedicineId(null);
                setQuery(e.target.value);
              }}
              required
            />
          </Field>
          {matches.length > 0 && (
            <ul className="mt-1 divide-y divide-zinc-100 rounded-lg border border-zinc-200">
              {matches.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className="flex w-full justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-teal-50"
                    onClick={() => {
                      setMedicineId(m.id);
                      setForm((f) => ({ ...f, cost: m.costPrice ? String(m.costPrice) : "" }));
                    }}
                  >
                    <span>{medicineLabel(m)}</span>
                    <span className="text-zinc-500">{m.stock} in stock</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Field label="Units bought">
          <input className={`${inputClass} w-full`} type="number" min="1" step="1" value={form.quantity} onChange={set("quantity")} required />
        </Field>
        <Field label="Cost per unit (KSh)">
          <input className={`${inputClass} w-full`} type="number" min="0" step="0.01" value={form.cost} onChange={set("cost")} required />
        </Field>
        <Field label="Supplier (optional)">
          <input className={`${inputClass} w-full`} value={form.supplier} onChange={set("supplier")} />
        </Field>
        <Field label="Batch number (optional)">
          <input className={`${inputClass} w-full`} value={form.batchNumber} onChange={set("batchNumber")} />
        </Field>
        <Field label="Expiry date (optional)">
          <input className={`${inputClass} w-full`} type="date" value={form.expiryDate} onChange={set("expiryDate")} />
        </Field>
        <div className="flex items-end">
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Saving…" : total > 0 ? `Record purchase · ${money(total)}` : "Record purchase"}
          </Button>
        </div>
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700 sm:col-span-3">{error}</p>}
      </form>
    </Card>
  );
}

function ExpenseForm({ onSaved }: { onSaved: () => void }) {
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("other");
  const [amount, setAmount] = useState("");
  // "en-CA" formats as YYYY-MM-DD in local time, which the date box expects.
  const [date, setDate] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const record = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await addExpense({ description, category, amount: Number(amount), date });
    setBusy(false);
    if (err) return setError(err);
    onSaved();
  };

  return (
    <Card>
      <form onSubmit={record} className="grid gap-3 sm:grid-cols-4">
        <Field label="What was it for?">
          <input className={`${inputClass} w-full`} value={description} onChange={(e) => setDescription(e.target.value)} required />
        </Field>
        <Field label="Category">
          <select className={`${inputClass} w-full`} value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
            {CATEGORIES.map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </Field>
        <Field label="Amount (KSh)">
          <input className={`${inputClass} w-full`} type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </Field>
        <Field label="Date">
          <input className={`${inputClass} w-full`} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <div className="sm:col-span-4">
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Record expense"}</Button>
          {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        </div>
      </form>
    </Card>
  );
}

function Summary({ label, value, count }: { label: string; value: number; count: number }) {
  return (
    <div className="rounded-2xl border border-teal-200 bg-white p-4">
      <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-bold tracking-tight text-zinc-900">{money(value)}</p>
      <p className="text-xs text-zinc-500">
        {count} record{count === 1 ? "" : "s"}
      </p>
    </div>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly (readonly [T, string])[];
}) {
  return (
    <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5 text-xs font-medium">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          aria-pressed={value === key}
          className={cn("rounded-md px-2.5 py-1", value === key ? "bg-teal-700 text-white" : "text-zinc-600 hover:bg-zinc-50")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
