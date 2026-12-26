// Supplier orders. Creating one changes no stock. Receiving books each line in
// through receiveStock, so batches, cost price, the stock log and the
// Purchases page all behave as for any other delivery.

import { prisma } from "@/lib/prisma";
import { receiveStock } from "@/lib/server/clinic-repo";
import { orderMoney } from "@/lib/order-money";

export interface Actor {
  name: string;
  id: string;
  branchId: string;
}

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const isId = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{24}$/i.test(v);

export async function createOrder(
  input: { supplier?: unknown; lines?: unknown },
  actor: Actor,
): Promise<{ error: string } | { number: string }> {
  const supplier = text(input.supplier, 80);
  if (!supplier) return { error: "Enter the supplier's name." };
  const raw = Array.isArray(input.lines) ? (input.lines as Record<string, unknown>[]) : [];
  if (raw.length === 0) return { error: "Add at least one medicine to the order." };
  if (raw.length > 500) return { error: "Keep one order to 500 lines or fewer." };

  const lines = [];
  for (const [i, line] of raw.entries()) {
    const name = text(line.name, 160);
    const quantity = Math.round(Number(line.quantity));
    const unitCost = Number(line.unitCost);
    if (!name || !(quantity >= 1) || !(unitCost >= 0) || !Number.isFinite(quantity + unitCost)) {
      return { error: `Line ${i + 1} needs a name, a quantity of at least 1 and a cost.` };
    }
    lines.push({
      id: crypto.randomUUID(),
      medicineId: isId(line.medicineId) ? line.medicineId : null,
      name,
      quantity,
      received: 0,
      unitCost,
      receivedValue: 0,
    });
  }

  const record = await prisma.supplier.findFirst({ where: { name: { equals: supplier, mode: "insensitive" } } });
  if (!record) return { error: "Choose a supplier from your supplier records." };
  const theirs = new Set(record.medicineIds);
  const stranger = lines.find((l) => l.medicineId && !theirs.has(l.medicineId));
  if (stranger) return { error: `${record.name} isn't listed as selling "${stranger.name}". Add it under Suppliers.` };

  const number = `PO-${String((await prisma.purchaseOrder.count()) + 1).padStart(4, "0")}`;
  await prisma.purchaseOrder.create({
    data: { number, supplier: record.name, lines, branchId: actor.branchId, createdBy: actor.name },
  });
  return { number };
}

export async function cancelOrder(id: unknown): Promise<{ error: string } | void> {
  if (!isId(id)) return { error: "Order not found." };
  const order = await prisma.purchaseOrder.findUnique({ where: { id } });
  if (!order) return { error: "Order not found." };
  if (order.status === "received") return { error: "This order was already received." };
  await prisma.purchaseOrder.update({ where: { id }, data: { status: "cancelled", version: { increment: 1 } } });
}

interface Delivery {
  lineId: string;
  quantity: number;
  unitCost: number;
  medicineId?: string;
  batchNumber?: string;
  expiryDate?: string;
}

const statusOf = (lines: { quantity: number; received: number }[]) =>
  lines.every((l) => l.received >= l.quantity)
    ? "received"
    : lines.some((l) => l.received > 0)
      ? "partial"
      : "ordered";

export async function receiveOrder(
  input: { id?: unknown; deliveries?: unknown },
  actor: Actor,
): Promise<{ error: string } | void> {
  if (!isId(input.id)) return { error: "Order not found." };
  const order = await prisma.purchaseOrder.findUnique({ where: { id: input.id } });
  if (!order) return { error: "Order not found." };
  if (order.status === "cancelled") return { error: "This order was cancelled." };

  const deliveries = (Array.isArray(input.deliveries) ? (input.deliveries as Delivery[]) : []).filter(
    (d) => Number(d.quantity) > 0,
  );
  if (deliveries.length === 0) return { error: "Enter how many units arrived." };

  // Check every line before touching stock, so a typo can't half-receive.
  const lines = order.lines.map((l) => ({ ...l }));
  const booked = [];
  for (const d of deliveries) {
    const line = lines.find((l) => l.id === d.lineId);
    if (!line) return { error: "That line is not on this order." };
    const quantity = Math.round(Number(d.quantity));
    const unitCost = Number(d.unitCost);
    const medicineId = isId(d.medicineId) ? d.medicineId : line.medicineId;
    if (!medicineId) return { error: `Link "${line.name}" to a medicine before receiving it.` };
    if (quantity > line.quantity - line.received) {
      return { error: `"${line.name}": only ${line.quantity - line.received} still to come.` };
    }
    if (!(unitCost >= 0)) return { error: `"${line.name}": enter a valid cost.` };
    if (d.expiryDate && !(new Date(`${d.expiryDate}T00:00:00`).getTime() > Date.now())) {
      return { error: `"${line.name}": that expiry date has passed or isn't valid.` };
    }
    if (!(await prisma.medicine.findUnique({ where: { id: medicineId }, select: { id: true } }))) {
      return { error: `"${line.name}" is no longer in the catalogue. Link it again.` };
    }
    line.receivedValue += quantity * unitCost;
    line.received += quantity;
    line.medicineId = medicineId;
    booked.push({ line, quantity, unitCost, medicineId, d });
  }

  // Claim the order first: if someone else received meanwhile, stop here.
  const claimed = await prisma.purchaseOrder.updateMany({
    where: { id: order.id, version: order.version },
    data: { lines: { set: lines }, status: statusOf(lines), version: { increment: 1 } },
  });
  if (claimed.count !== 1) return { error: "This order just changed. Reload it and try again." };

  const failed: string[] = [];
  for (const { line, quantity, unitCost, medicineId, d } of booked) {
    const result = await receiveStock({
      medicineId,
      quantity,
      costPrice: unitCost,
      batchNumber: text(d.batchNumber, 60) || undefined,
      expiryDate: d.expiryDate || undefined,
      notes: `Supplier: ${order.supplier}`,
      receivedBy: actor.name,
      receivedById: actor.id === "000000000000000000000000" ? undefined : actor.id,
      branchId: actor.branchId,
    }).catch((err) => {
      console.error("receive order line", order.number, err);
      return { error: "could not be saved" };
    });
    if (result) {
      line.received -= quantity; // not in stock, so still to come
      line.receivedValue -= quantity * unitCost;
      failed.push(`${line.name}: ${result.error}`);
    }
  }
  if (failed.length > 0) {
    await prisma.purchaseOrder.update({
      where: { id: order.id },
      data: { lines: { set: lines }, status: statusOf(lines), version: { increment: 1 } },
    });
    return { error: `Not received — ${failed.join("; ")}` };
  }
}

const METHODS = ["cash", "mpesa", "card", "bank"];

export async function payOrder(
  input: { id?: unknown; amount?: unknown; method?: unknown; reference?: unknown },
  actor: Actor,
): Promise<{ error: string } | void> {
  if (!isId(input.id)) return { error: "Order not found." };
  const order = await prisma.purchaseOrder.findUnique({ where: { id: input.id } });
  if (!order) return { error: "Order not found." };
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!(amount > 0) || !Number.isFinite(amount)) return { error: "Enter the amount paid." };
  const method = String(input.method);
  if (!METHODS.includes(method)) return { error: "Choose how it was paid." };
  const { balance } = orderMoney(order);
  if (amount > balance + 0.5) return { error: `Only KSh ${balance} is left to pay on this order.` };

  // Claim the version so a double click can't record the payment twice.
  const saved = await prisma.purchaseOrder.updateMany({
    where: { id: order.id, version: order.version },
    data: {
      payments: {
        push: [{ amount, method, reference: text(input.reference, 60) || null, paidAt: new Date(), by: actor.name }],
      },
      version: { increment: 1 },
    },
  });
  if (saved.count !== 1) return { error: "This order just changed. Reload it and try again." };
}
