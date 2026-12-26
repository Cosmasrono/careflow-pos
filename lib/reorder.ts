// Working out what to reorder, and sharing a lump-sum price across lines.

import { isWalkIn } from "@/lib/selectors";
import type { ClinicData, Medicine } from "@/lib/types";

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_REORDER = 10;

export interface StockRow {
  medicine: Medicine;
  sold30: number;
  level: number;
  onOrder: number;
  low: boolean;
  suggested: number; // 0 when nothing needs ordering
}

/** Every active medicine — sold in the last 90 days, holding a delivery, or
 *  given a reorder level — whether or not it is low yet. A large catalogue is
 *  mostly medicines the clinic never carries, so those are left out. */
export function activeStock(
  data: ClinicData,
  onOrder: Map<string, number>,
  only?: Set<string>, // one supplier's medicines: all of them, active or not
): StockRow[] {
  const now = Date.now();
  const sold30 = new Map<string, number>();
  const active = new Set(data.batches.map((b) => b.medicineId));
  for (const v of data.visits) {
    const at = new Date(isWalkIn(v) ? v.createdAt : v.updatedAt).getTime();
    if (at < now - 90 * DAY_MS) continue;
    for (const item of v.saleItems ?? []) {
      active.add(item.medicineId);
      if (at >= now - 30 * DAY_MS) sold30.set(item.medicineId, (sold30.get(item.medicineId) ?? 0) + item.quantity);
    }
  }
  return data.medicines
    .filter((m) => (only ? only.has(m.id) : active.has(m.id) || m.reorderLevel != null || onOrder.has(m.id)))
    .map((medicine) => {
      const level = medicine.reorderLevel ?? DEFAULT_REORDER;
      const sold = sold30.get(medicine.id) ?? 0;
      const coming = onOrder.get(medicine.id) ?? 0;
      const low = medicine.stock <= level;
      // Enough for another month of sales, and at least twice the reorder level.
      const target = Math.max(sold, level * 2);
      return {
        medicine,
        sold30: sold,
        level,
        onOrder: coming,
        low,
        suggested: low ? Math.max(0, target - medicine.stock - coming) : 0,
      };
    })
    .sort((a, b) => Number(b.low) - Number(a.low) || b.sold30 - a.sold30);
}

/** Each line's unit cost when the supplier gives one price for everything:
 *  shared by expected value if every line has a cost, else equally per unit. */
export function shareLumpSum(lines: { quantity: number; unitCost: number }[], lump: number): number[] {
  const priced = lines.every((l) => l.unitCost > 0);
  const weight = (l: { quantity: number; unitCost: number }) => l.quantity * (priced ? l.unitCost : 1);
  const total = lines.reduce((s, l) => s + weight(l), 0);
  return lines.map((l) =>
    l.quantity > 0 && total > 0 ? Math.round(((lump * weight(l)) / total / l.quantity) * 10000) / 10000 : 0,
  );
}
