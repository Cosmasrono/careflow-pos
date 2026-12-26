// What a supplier order is worth and what is still to be paid. Used by the
// server (to refuse over-payment) and the orders page.

interface MoneyOrder {
  status: string;
  lines: { quantity: number; received: number; unitCost: number; receivedValue?: number }[];
  payments: { amount: number }[];
}

const cents = (n: number) => Math.round(n * 100) / 100;

export function orderMoney(order: MoneyOrder) {
  const received = cents(order.lines.reduce((s, l) => s + (l.receivedValue || l.received * l.unitCost), 0));
  // A cancelled order only ever costs what had already arrived.
  const toCome =
    order.status === "cancelled"
      ? 0
      : order.lines.reduce((s, l) => s + Math.max(0, l.quantity - l.received) * l.unitCost, 0);
  const total = cents(received + toCome);
  const paid = cents(order.payments.reduce((s, p) => s + p.amount, 0));
  return {
    total,
    received,
    paid,
    owed: cents(Math.max(0, received - paid)), // for goods already here
    balance: cents(Math.max(0, total - paid)), // including paying in advance
  };
}
