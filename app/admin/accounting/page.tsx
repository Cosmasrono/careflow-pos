"use client";

// The accountant's page, for admins: see the cost of medicines sold, and read the resulting profit & loss —
// all computed from the same /api/clinic dataset, filtered by period.

import { useMemo, useState } from "react";
import Link from "next/link";
import { PrinterIcon } from "lucide-react";
import { useClinic } from "@/lib/store";
import { paymentsOf } from "@/lib/selectors";
import type { ExpenseCategory } from "@/lib/types";
import {
  Button,
  Card,
  PageHeader,
  cn,
} from "@/components/ui";

const money = (n: number) =>
  `KSh ${n.toLocaleString("en-KE", { maximumFractionDigits: 0 })}`;

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: "Rent",
  salaries: "Salaries",
  utilities: "Utilities",
  supplies: "Supplies",
  equipment: "Equipment",
  other: "Other",
};

type Period = "today" | "7d" | "month" | "30d" | "all";

const PERIODS: { key: Period; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "month", label: "This month" },
  { key: "30d", label: "Last 30 days" },
  { key: "all", label: "All time" },
];

function periodStart(period: Period): number {
  const now = new Date();
  if (period === "all") return 0;
  if (period === "month") return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  if (period === "today") {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  }
  const days = period === "7d" ? 7 : 30;
  return now.getTime() - days * 24 * 60 * 60 * 1000;
}

export default function AccountingPage() {
  const data = useClinic();
  const [period, setPeriod] = useState<Period>("month");

  const report = useMemo(() => {
    const start = periodStart(period);
    const inPeriod = (iso: string) => new Date(iso).getTime() >= start;

    // Revenue and cost of goods sold, from money taken in the period. Every
    // payment on a visit counts, not just the one that closed it — per-stage
    // patients pay for the consultation and their labs along the way.
    const takings = data.visits
      .flatMap((v) => paymentsOf(v).map((payment) => ({ visit: v, payment })))
      .filter((t) => inPeriod(t.payment.paidAt));
    const paid = [...new Set(takings.map((t) => t.visit))];
    const revenue = takings.reduce((s, t) => s + t.payment.amount, 0);
    let cogs = 0;
    let missingCost = false;
    for (const v of paid) {
      for (const item of v.saleItems ?? []) {
        if (item.unitCost === undefined) missingCost = true;
        else cogs += item.quantity * item.unitCost;
      }
    }

    // Operating expenses in the period, newest first.
    const expenses = data.expenses
      .filter((e) => inPeriod(e.date))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const byCategory = new Map<ExpenseCategory, number>();
    for (const e of expenses) {
      byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amount);
    }

    const grossProfit = revenue - cogs;
    const netProfit = grossProfit - totalExpenses;

    return {
      paidCount: paid.length,
      revenue,
      cogs,
      missingCost,
      expenses,
      totalExpenses,
      byCategory,
      grossProfit,
      netProfit,
    };
  }, [data, period]);

  const profitable = report.netProfit >= 0;

  const periodLabel = PERIODS.find((p) => p.key === period)!.label;

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title="Accounting"
          subtitle="Record expenses, see the cost of medicines sold, and read the profit & loss."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1 rounded-full border border-zinc-200 bg-white p-1 shadow-sm">
                {PERIODS.map((p) => (
                  <button
                    key={p.key}
                    onClick={() => setPeriod(p.key)}
                    className={cn(
                      "rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                      period === p.key
                        ? "bg-teal-700 text-white"
                        : "text-zinc-600 hover:bg-teal-50 hover:text-teal-900",
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => window.print()}
              >
                <PrinterIcon className="size-4" />
                Print report
              </Button>
            </div>
          }
        />
      </div>

      {/* Letterhead shown only on the printed report */}
      <div className="mb-5 hidden border-b border-zinc-300 pb-4 print:block">
        <h1 className="text-xl font-semibold text-zinc-900">
          CarePharm Clinic — Profit &amp; Loss Report
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Period: {periodLabel} · Printed{" "}
          {new Date().toLocaleDateString("en-KE", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </p>
      </div>

      {/* Profit & loss statement */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-700">
            Profit &amp; loss
          </h2>
          <span
            className={cn(
              "rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset",
              profitable
                ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                : "bg-red-50 text-red-700 ring-red-600/25",
            )}
          >
            {profitable ? "Net profit" : "Net loss"}{" "}
            {money(Math.abs(report.netProfit))}
            {report.revenue > 0 &&
              ` · ${Math.round((report.netProfit / report.revenue) * 100)}% margin`}
          </span>
        </div>

        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <div className="text-sm">
            <PnlLine
              label={`Revenue (${report.paidCount} paid visit${report.paidCount === 1 ? "" : "s"})`}
              amount={report.revenue}
            />
            <PnlLine
              label="Cost of medicines sold"
              amount={-report.cogs}
              muted
            />
            <div className="my-2 border-t border-zinc-200" />
            <PnlLine label="Gross profit" amount={report.grossProfit} bold />
            <PnlLine
              label="Operating expenses"
              amount={-report.totalExpenses}
              muted
            />
            <div className="my-2 border-t border-zinc-200" />
            <div className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2.5">
              <span className="font-semibold text-zinc-800">
                {profitable ? "Net profit" : "Net loss"}
              </span>
              <span
                className={cn(
                  "text-lg font-bold tabular-nums",
                  profitable ? "text-emerald-700" : "text-red-700",
                )}
              >
                {!profitable && "−"}
                {money(Math.abs(report.netProfit))}
              </span>
            </div>
            {report.missingCost && (
              <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                Some older sales have no recorded cost price, so the cost of
                medicines sold may be understated. Set each medicine&apos;s
                cost price on the Medicines page to make future figures exact.
              </p>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase text-zinc-400">
              Operating expenses by category
            </h3>
            {report.byCategory.size === 0 ? (
              <p className="mt-3 text-sm text-zinc-400">
                No expenses logged in this window — record rent, salaries and
                other running costs under Purchases & expenses.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {[...report.byCategory.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .map(([cat, amount]) => (
                    <div key={cat} className="flex items-center gap-2 text-xs">
                      <span className="w-20 shrink-0 text-zinc-500">
                        {CATEGORY_LABELS[cat]}
                      </span>
                      <div className="h-4 flex-1 overflow-hidden rounded-full bg-teal-900/5">
                        <div
                          className="h-full rounded-full bg-amber-500"
                          style={{
                            width: `${(amount / Math.max(1, report.totalExpenses)) * 100}%`,
                          }}
                        />
                      </div>
                      <span className="w-24 shrink-0 text-right tabular-nums text-zinc-700">
                        {money(amount)}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      </Card>

      <p className="mt-4 text-sm text-zinc-600 print:hidden">
        Expenses are recorded and listed under{" "}
        <Link href="/admin/purchases" className="font-medium text-teal-700 underline">
          Purchases &amp; expenses
        </Link>
        .
      </p>
    </div>
  );
}

/** One line of the P&L statement. Negative amounts render as deductions. */
function PnlLine({
  label,
  amount,
  bold,
  muted,
}: {
  label: string;
  amount: number;
  bold?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="flex items-center justify-between px-3 py-1.5">
      <span
        className={cn(bold ? "font-semibold text-zinc-800" : "text-zinc-600")}
      >
        {label}
      </span>
      <span
        className={cn(
          "tabular-nums",
          bold && "font-semibold",
          muted ? "text-zinc-500" : "text-zinc-800",
        )}
      >
        {amount < 0 && "− "}
        {money(Math.abs(amount))}
      </span>
    </div>
  );
}
