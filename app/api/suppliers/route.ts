// Supplier records and the medicines each one sells.
//   GET  /api/suppliers
//   POST /api/suppliers   { action: "save" | "delete", ... }

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth/session";
import { canView, hasPermission } from "@/lib/auth/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A dev server started before `prisma generate` has no supplier table yet.
const stale = () => !(prisma as unknown as { supplier?: unknown }).supplier;
const RESTART = "Restart the app (stop it, then run it again) to finish setting up suppliers.";

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const isId = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{24}$/i.test(v);

export async function GET() {
  const session = await getSession();
  if (!session) return fail("Unauthorized", 401);
  if (!canView(session.role, "clinic.medicine.manage")) return fail("Forbidden", 403);
  if (stale()) return fail(RESTART, 503);
  return NextResponse.json({ suppliers: await prisma.supplier.findMany({ orderBy: { name: "asc" } }) });
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return fail("Unauthorized", 401);
  if (!hasPermission(session.role, "clinic.medicine.manage")) return fail("Forbidden", 403);
  if (stale()) return fail(RESTART, 503);
  const body = await req.json().catch(() => null);
  const id = isId(body?.id) ? body.id : null;

  if (body?.action === "delete") {
    if (!id) return fail("Supplier not found.");
    await prisma.supplier.deleteMany({ where: { id } });
    return NextResponse.json({ ok: true });
  }
  if (body?.action !== "save") return fail("Unknown action.");

  const name = text(body.name, 80);
  if (!name) return fail("Enter the supplier's name.");
  const clash = await prisma.supplier.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
  if (clash && clash.id !== id) return fail("A supplier with that name already exists.");
  const data = {
    name,
    phone: text(body.phone, 30) || null,
    email: text(body.email, 120) || null,
    medicineIds: [...new Set<string>((Array.isArray(body.medicineIds) ? body.medicineIds : []).filter(isId))],
  };
  const supplier = id
    ? await prisma.supplier.update({ where: { id }, data })
    : await prisma.supplier.create({ data });
  return NextResponse.json({ supplier });
}
