"use client";

import { useCallback, useEffect, useState } from "react";

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  medicineIds: string[];
}

/** The supplier records; null while loading. */
export function useSuppliers() {
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/suppliers");
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error);
      setSuppliers(body.suppliers);
      setError(null);
    } catch (e) {
      setError((e as Error).message || "Could not load suppliers.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once on arrival
    void load();
  }, [load]);

  return { suppliers, error, load };
}
