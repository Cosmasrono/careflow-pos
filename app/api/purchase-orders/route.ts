// Supplier orders.
//   GET  /api/purchase-orders           the latest orders
//   POST /api/purchase-orders           { action: "create" | "receive" | "cancel" | "pay", ... }

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth/session";
import { canView, hasPermission } from "@/lib/auth/roles";
import { branchContext } from "@/lib/server/branches";
import { cancelOrder, createOrder, payOrder, receiveOrder } from "@/lib/server/purchase-orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A dev server started before `prisma generate` has no purchaseOrder table yet.
const stale = () => !(prisma as unknown as { purchaseOrder?: unknown }).purchaseOrder;
const RESTART = "Restart the app (stop it, then run it again) to finish setting up supplier orders.";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canView(session.role, "clinic.medicine.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (stale()) return NextResponse.json({ error: RESTART }, { status: 503 });
  const ctx = await branchContext(session);
  const orders = await prisma.purchaseOrder.findMany({
    where: ctx.viewBranchId ? { branchId: ctx.viewBranchId } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return NextResponse.json({ orders });
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(session.role, "clinic.medicine.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (stale()) return NextResponse.json({ error: RESTART }, { status: 503 });
  const body = await req.json().catch(() => null);
  const ctx = await branchContext(session);
  const actor = { name: session.name, id: session.id, branchId: ctx.writeBranchId };

  const result =
    body?.action === "create"
      ? await createOrder(body, actor)
      : body?.action === "receive"
        ? await receiveOrder(body, actor)
        : body?.action === "cancel"
          ? await cancelOrder(body.id)
          : body?.action === "pay"
            ? await payOrder(body, actor)
            : { error: "Unknown action." };
  if (result && "error" in result) return NextResponse.json(result, { status: 400 });
  return NextResponse.json(result ?? { ok: true });
}
