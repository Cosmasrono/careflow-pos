"use client";

// Supplier records: contacts, and which medicines each one sells. Orders to a
// supplier can only pick from that list.

import { useState } from "react";
import { useClinic } from "@/lib/store";
import { notify } from "@/lib/toast";
import { useSuppliers, type Supplier } from "@/lib/suppliers";
import { medicineLabel } from "@/components/SaleReceipt";
import { Button, Card, EmptyState, Field, PageHeader, inputClass } from "@/components/ui";

const tidy = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const NEW: Supplier = { id: "", name: "", phone: null, email: null, medicineIds: [] };

async function post(body: object): Promise<string | null> {
  const res = await fetch("/api/suppliers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (res?.ok) return null;
  return (await res?.json().catch(() => null))?.error ?? "That didn't save. Try again.";
}

export default function SuppliersPage() {
  const { suppliers, error, load } = useSuppliers();
  const [editing, setEditing] = useState<Supplier | null>(null);

  const done = () => {
    setEditing(null);
    void load();
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Suppliers" subtitle="Who you buy from, and which medicines each of them sells." />
      {!editing && <Button onClick={() => setEditing(NEW)}>+ New supplier</Button>}
      {editing && <SupplierForm key={editing.id} supplier={editing} onSaved={done} onCancel={() => setEditing(null)} />}
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {!suppliers ? (
        !error && <EmptyState>Loading…</EmptyState>
      ) : suppliers.length === 0 ? (
        <EmptyState>No suppliers yet.</EmptyState>
      ) : (
        suppliers.map((s) => (
          <Card key={s.id}>
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{s.name}</p>
                <p className="text-xs text-zinc-500">
                  {[s.phone, s.email].filter(Boolean).join(" · ") || "No contacts"} · {s.medicineIds.length} medicine
                  {s.medicineIds.length === 1 ? "" : "s"}
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setEditing(s)}>Edit</Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  if (!confirm(`Delete ${s.name}? Past orders and purchases are kept.`)) return;
                  const failed = await post({ action: "delete", id: s.id });
                  if (failed) notify("error", failed);
                  else done();
                }}
              >
                Delete
              </Button>
            </div>
          </Card>
        ))
      )}
    </div>
  );
}

function SupplierForm({ supplier, onSaved, onCancel }: { supplier: Supplier; onSaved: () => void; onCancel: () => void }) {
  const data = useClinic();
  const [name, setName] = useState(supplier.name);
  const [phone, setPhone] = useState(supplier.phone ?? "");
  const [email, setEmail] = useState(supplier.email ?? "");
  const [ids, setIds] = useState(supplier.medicineIds);
  const [query, setQuery] = useState("");
  const [pasted, setPasted] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const chosen = new Set(ids);
  const theirs = data.medicines.filter((m) => chosen.has(m.id));
  const needle = tidy(query);
  const matches =
    needle.length < 2 ? [] : data.medicines.filter((m) => !chosen.has(m.id) && tidy(medicineLabel(m)).includes(needle)).slice(0, 8);

  // One name per line; the first column if several were copied from Excel.
  const addPasted = () => {
    const names = pasted.split(/\r?\n/).map((l) => l.split("\t")[0].trim()).filter(Boolean);
    const found: string[] = [];
    const missed: string[] = [];
    for (const n of names) {
      const hit = data.medicines.find((m) => tidy(medicineLabel(m)) === tidy(n) || tidy(m.name) === tidy(n));
      if (hit) found.push(hit.id);
      else missed.push(n);
    }
    setIds((all) => [...new Set([...all, ...found])]);
    setPasted(missed.join("\n"));
    setNote(`${found.length} added${missed.length ? `; ${missed.length} not found in your inventory (left in the box)` : ""}.`);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const failed = await post({ action: "save", id: supplier.id, name, phone, email, medicineIds: ids });
    setBusy(false);
    if (failed) return setError(failed);
    notify("success", "Supplier saved.");
    onSaved();
  };

  return (
    <Card>
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Supplier name">
            <input className={`${inputClass} w-full`} value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
          <Field label="Phone">
            <input className={`${inputClass} w-full`} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Email">
            <input className={`${inputClass} w-full`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
        </div>

        <div>
          <p className="mb-1 text-sm font-semibold">Medicines they sell ({theirs.length})</p>
          <input
            aria-label="Add a medicine"
            className={`${inputClass} w-full`}
            placeholder="Search a medicine to add…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {matches.length > 0 && (
            <ul className="mt-1 divide-y divide-zinc-100 rounded-lg border border-zinc-200 text-sm">
              {matches.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className="w-full px-3 py-2 text-left hover:bg-teal-50"
                    onClick={() => {
                      setIds((all) => [...all, m.id]);
                      setQuery("");
                    }}
                  >
                    {medicineLabel(m)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <details className="mt-2">
            <summary className="cursor-pointer text-xs font-medium text-teal-700">Paste a list from Excel</summary>
            <textarea
              aria-label="Medicine names, one per line"
              className={`${inputClass} mt-1 h-24 w-full py-2 text-xs`}
              placeholder="One medicine name per line"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
            />
            <Button type="button" size="sm" variant="secondary" disabled={!pasted.trim()} onClick={addPasted}>Add these</Button>
            {note && <p className="mt-1 text-xs text-zinc-600">{note}</p>}
          </details>
          {theirs.length > 0 && (
            <ul className="mt-2 max-h-56 divide-y divide-zinc-100 overflow-y-auto rounded-lg border border-zinc-200 text-sm">
              {theirs.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <span>{medicineLabel(m)}</span>
                  <button type="button" className="text-xs text-red-700 underline" onClick={() => setIds((all) => all.filter((x) => x !== m.id))}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save supplier"}</Button>
          <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}
