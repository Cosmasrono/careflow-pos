"use client";

import { useState } from "react";
import { completeServiceOrder, startServiceOrder, useClinic } from "@/lib/store";
import type { LabParameter, Order, OrderType } from "@/lib/types";
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  StatusBadge,
  inputClass,
} from "@/components/ui";
import { openServiceOrders, patientName } from "@/lib/selectors";
import { useSession } from "@/components/SessionProvider";

/** Which side of the normal range a value falls, if it is numeric. */
function flagOf(p: LabParameter, value?: string): "low" | "high" | null {
  const raw = value?.trim() ?? "";
  const n = Number(raw);
  if (raw === "" || !Number.isFinite(n)) return null;
  if (p.refLow != null && n < p.refLow) return "low";
  if (p.refHigh != null && n > p.refHigh) return "high";
  return null;
}

/** What has been typed into each parameter box of one test. */
type Values = Record<string, string>;

type Filter = "all" | Exclude<OrderType, "prescription">;
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "lab", label: "Lab" },
  { key: "radiology", label: "Radiology" },
  { key: "procedure", label: "Procedures" },
];

export default function ServicesPage() {
  const data = useClinic();
  const session = useSession();
  // Technicians land on their own department; everyone can still switch tabs.
  const [filter, setFilter] = useState<Filter>(
    session?.role === "lab" || session?.role === "radiology"
      ? session.role
      : "all",
  );
  const items = openServiceOrders(
    data,
    filter === "all" ? undefined : filter,
  );
  // One row per patient, so one person's tests can't be mistaken for another's.
  const groups = new Map<string, typeof items>();
  for (const item of items) {
    const key = item.patient?.id ?? item.order.visitId;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  const [viewing, setViewing] = useState<string | null>(null);
  // Falls back to the list once the patient has nothing left here.
  const selected = viewing ? groups.get(viewing) : undefined;

  // Lab findings and the report live here, not in the cards: one report covers
  // all of a patient's tests and is sent in one go.
  const [findings, setFindings] = useState<Record<string, Values>>({});
  const [reports, setReports] = useState<Record<string, string>>({});
  // Labs report against the catalog's parameter panel; radiology and
  // procedures report a free-text finding instead.
  const parametersOf = (order: Order) =>
    data.serviceCatalog.find((s) => s.id === order.serviceItemId)?.parameters ?? [];
  const labOrders = (selected ?? [])
    .filter((item) => item.order.type === "lab")
    .map((item) => item.order);

  return (
    <div>
      <PageHeader
        title="Lab / Radiology / Procedures"
        subtitle="Complete only the tests requested by the doctor, then return the patient for review."
      />

      <div className="mb-4 flex gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
              filter === f.key
                ? "bg-teal-600 text-white"
                : "bg-white text-zinc-600 border border-zinc-300 hover:bg-zinc-50"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <EmptyState>No outstanding orders in this department.</EmptyState>
      ) : (
        <>
          {selected ? (
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <Button variant="secondary" onClick={() => setViewing(null)}>
                ← All patients
              </Button>
              <p className="font-display text-lg font-semibold">
                {patientName(selected[0].patient)}
              </p>
              <p className="text-sm text-zinc-500">{selected[0].patient?.mrn}</p>
            </div>
          ) : (
            <Card>
              <ul className="divide-y divide-zinc-100">
                {[...groups].map(([id, orders]) => (
                  <li key={id} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {patientName(orders[0].patient)}
                        <span className="ml-2 text-xs font-normal text-zinc-500">{orders[0].patient?.mrn}</span>
                      </p>
                      <p className="text-sm text-zinc-600">
                        {orders.length} {orders.length === 1 ? "test" : "tests"}: {orders.map((o) => o.order.title).join(", ")}
                      </p>
                    </div>
                    <Button onClick={() => setViewing(id)} aria-label={`View tests for ${patientName(orders[0].patient)}`}>
                      View
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {/* Every card stays mounted and only the chosen patient's are shown,
              so half-typed results survive going back to the list. */}
          <div className={selected ? "grid gap-3 sm:grid-cols-2" : "hidden"}>
            {items.map(({ order, patient }) => (
              <div key={order.id} className={(patient?.id ?? order.visitId) === viewing ? undefined : "hidden"}>
                <ResultCard
                  order={order}
                  parameters={parametersOf(order)}
                  patient={patientName(patient)}
                  values={findings[order.id] ?? {}}
                  onValue={(name, value) =>
                    setFindings((all) => ({
                      ...all,
                      [order.id]: { ...all[order.id], [name]: value },
                    }))
                  }
                />
              </div>
            ))}
          </div>

          {viewing && labOrders.length > 0 && (
            <PatientReport
              key={viewing}
              tests={labOrders.map((order) => ({
                order,
                parameters: parametersOf(order),
                values: findings[order.id] ?? {},
              }))}
              report={reports[viewing] ?? ""}
              onReport={(text) => setReports((all) => ({ ...all, [viewing]: text }))}
            />
          )}
        </>
      )}
    </div>
  );
}

function ResultCard({
  order,
  parameters,
  patient,
  values,
  onValue,
}: {
  order: Order;
  parameters: LabParameter[];
  patient: string;
  // Panel entry keyed by parameter name; free-text for everything else.
  values: Values;
  onValue: (name: string, value: string) => void;
}) {
  const [freeText, setFreeText] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  const status = order.status;
  const locked = status === "requested";
  const isLab = order.type === "lab";
  const panel = parameters.length > 0;
  const completedFields = panel
    ? parameters.filter((p) => values[p.name]?.trim()).length
    : freeText.trim()
      ? 1
      : 0;
  const filled = panel
    ? parameters.every((p) => values[p.name]?.trim())
    : freeText.trim() !== "";

  // Radiology and procedures are filed one at a time; lab tests are sent
  // together by PatientReport.
  const file = async () => {
    setBusy(true);
    const error = await completeServiceOrder(
      order.id,
      panel
        ? {
            results: parameters.map((p) => ({
              parameter: p.name,
              value: values[p.name]?.trim() ?? "",
            })),
            // A panel can still carry an overall comment.
            result: freeText.trim() || undefined,
          }
        : { result: freeText },
    );
    setBusy(false);
    if (error) setReviewing(false);
  };

  return (
    <Card>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold uppercase text-teal-700">
            Doctor requested
          </p>
          <p className="font-medium">{order.title}</p>
          <p className="text-xs text-zinc-500">
            {patient} · <span className="capitalize">{order.type}</span>
          </p>
        </div>
        <StatusBadge status={status} />
      </div>
      {order.instructions && (
        <div className="mt-2 rounded-lg bg-sky-50 p-3 text-sm text-sky-900">
          <span className="font-medium">Doctor&apos;s note:</span>{" "}
          {order.instructions}
        </div>
      )}
      {locked && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Step 1</p>
          <p className="mt-1 text-sm text-amber-900">Confirm that the sample or patient has been received before entering findings.</p>
        <Button
          className="mt-3 w-full"
          variant="secondary"
          onClick={() => startServiceOrder(order.id)}
        >
          Receive & start work
        </Button>
        </div>
      )}

      {!locked && !reviewing && (panel ? (
        <div className="mt-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">Step 2 · Record findings</p>
            <p className="text-xs text-zinc-500">
              {completedFields} of {parameters.length} complete
            </p>
          </div>
          {parameters.map((p) => {
            const value = values[p.name] ?? "";
            const numericValue = Number(value);
            const isNumeric = p.refLow != null || p.refHigh != null;
            const low = value.trim() !== "" && Number.isFinite(numericValue) && p.refLow != null && numericValue < p.refLow;
            const high = value.trim() !== "" && Number.isFinite(numericValue) && p.refHigh != null && numericValue > p.refHigh;
            return (
            <div key={p.name} className="rounded-lg border border-zinc-200 p-3">
              <div className="mb-1 flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-zinc-700">
                {p.name}
                {p.unit && (
                  <span className="ml-1 text-zinc-400">({p.unit})</span>
                )}
              </label>
              {(p.refLow != null || p.refHigh != null) && (
                <span className="text-[11px] tabular-nums text-zinc-500">
                  Normal: {p.refLow ?? "—"}–{p.refHigh ?? "—"} {p.unit}
                </span>
              )}
              </div>
              <input
                className={`${inputClass} w-full ${low || high ? "border-red-400 bg-red-50" : ""}`}
                type={isNumeric ? "number" : "text"}
                step={isNumeric ? "any" : undefined}
                list={isNumeric ? undefined : `results-${order.id}`}
                placeholder={isNumeric ? "Enter measured value" : "e.g. Positive, Negative or finding"}
                value={value}
                disabled={locked}
                onChange={(e) => onValue(p.name, e.target.value)}
              />
              {(low || high) && (
                <p className="mt-1 text-xs font-medium text-red-700">
                  Outside the configured normal range ({low ? "low" : "high"})
                </p>
              )}
            </div>
          )})}
          <datalist id={`results-${order.id}`}>
            <option value="Negative" />
            <option value="Positive" />
            <option value="Normal" />
            <option value="Abnormal" />
            <option value="Not seen" />
            <option value="Not done" />
            <option value="Not required" />
          </datalist>
          {!isLab && (
            <textarea
              className={`${inputClass} h-14 w-full py-2`}
              placeholder="Comment (optional)…"
              value={freeText}
              disabled={locked}
              onChange={(e) => setFreeText(e.target.value)}
            />
          )}
        </div>
      ) : isLab ? null : (
        <textarea
          className={`${inputClass} mt-3 h-20 w-full py-2`}
          placeholder="Enter result / findings…"
          value={freeText}
          disabled={locked}
          onChange={(e) => setFreeText(e.target.value)}
        />
      ))}

      {!locked && !reviewing && !isLab && <Button
        className="mt-3 w-full"
        disabled={!filled}
        onClick={() => setReviewing(true)}
      >
        {filled ? "Review findings" : panel ? "Complete every result" : "Enter findings"}
      </Button>}

      {reviewing && (
        <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
            Step 3 · Review & return
          </p>
          <p className="mt-1 text-sm text-teal-950">
            Check these findings carefully. Confirming completes the order and returns the patient to the doctor when all requested services are done.
          </p>
          {panel && (
            <ul className="mt-3 space-y-1 text-sm">
              {parameters.map((p) => {
                const flag = flagOf(p, values[p.name]);
                return (
                  <li key={p.name} className="flex justify-between gap-3">
                    <span>{p.name}</span>
                    <strong className={flag ? "text-red-700" : undefined}>
                      {values[p.name]} {p.unit}
                      {flag ? ` (${flag})` : ""}
                    </strong>
                  </li>
                );
              })}
            </ul>
          )}
          {!panel && <p className="mt-3 rounded-lg bg-white p-3 text-sm">{freeText}</p>}
          {freeText && panel && <p className="mt-3 text-sm text-teal-900">Comment: {freeText}</p>}
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => setReviewing(false)}>Back to edit</Button>
            <Button className="flex-1" disabled={busy} onClick={file}>
              {busy ? "Sending…" : "Confirm & return"}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

/** The technician's one written report to the doctor, covering every lab test
 *  this patient has waiting, sent with all their results at once. */
function PatientReport({
  tests,
  report,
  onReport,
}: {
  tests: { order: Order; parameters: LabParameter[]; values: Values }[];
  report: string;
  onReport: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  const notStarted = tests.some((t) => t.order.status === "requested");
  const findingsFilled = tests.every((t) =>
    t.parameters.every((p) => t.values[p.name]?.trim()),
  );
  const ready = !notStarted && findingsFilled;
  const filled = ready && report.trim() !== "";

  // A starting point for the report: every out-of-range value, which the
  // technician then edits into their own words.
  const draftReport = () => {
    const abnormal = tests.flatMap((t) =>
      t.parameters.flatMap((p) => {
        const flag = flagOf(p, t.values[p.name]);
        return flag
          ? [`- ${t.order.title}, ${p.name}: ${t.values[p.name]?.trim()} ${p.unit} (${flag}; normal ${p.refLow ?? "—"}–${p.refHigh ?? "—"})`]
          : [];
      }),
    );
    const draft = abnormal.length
      ? `Abnormal findings:\n${abnormal.join("\n")}\n\nComment: `
      : "No measured value is outside its normal range.\n\nComment: ";
    onReport(report.trim() ? `${report.trimEnd()}\n\n${draft}` : draft);
  };

  const send = async () => {
    setBusy(true);
    // Each test is filed with the same report; stop at the first refusal so
    // whatever is left stays here to be sent again.
    for (const { order, parameters, values } of tests) {
      const error = await completeServiceOrder(order.id, {
        results: parameters.length
          ? parameters.map((p) => ({ parameter: p.name, value: values[p.name]?.trim() ?? "" }))
          : undefined,
        report: report.trim(),
      });
      if (error) {
        setReviewing(false);
        break;
      }
    }
    setBusy(false);
  };

  return (
    <Card className="mt-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
        Report to doctor · {tests.length} {tests.length === 1 ? "test" : "tests"}
      </p>
      <p className="mt-1 text-sm text-zinc-600">{tests.map((t) => t.order.title).join(", ")}</p>

      {!reviewing ? (
        <>
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              className="text-xs font-medium text-teal-700 hover:underline disabled:text-zinc-400 disabled:no-underline"
              disabled={!ready}
              onClick={draftReport}
            >
              Draft from findings
            </button>
          </div>
          <textarea
            aria-label="Report to doctor"
            className={`${inputClass} mt-1 h-32 w-full py-2`}
            placeholder="One report for all these tests: what is abnormal, what it suggests, sample quality, any repeat advised…"
            value={report}
            onChange={(e) => onReport(e.target.value)}
          />
          <Button className="mt-3 w-full" disabled={!filled} onClick={() => setReviewing(true)}>
            {filled
              ? "Review report"
              : notStarted
                ? "Receive & start every test first"
                : !findingsFilled
                  ? "Complete every result"
                  : "Write the report for the doctor"}
          </Button>
        </>
      ) : (
        <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50 p-3">
          <p className="text-sm text-teal-950">
            Check the results and your report carefully. Sending files all of them on the patient&apos;s record.
          </p>
          {tests.map(({ order, parameters, values }) => (
            <div key={order.id} className="mt-3">
              <p className="text-sm font-semibold">{order.title}</p>
              <ul className="mt-1 space-y-1 text-sm">
                {parameters.map((p) => {
                  const flag = flagOf(p, values[p.name]);
                  return (
                    <li key={p.name} className="flex justify-between gap-3">
                      <span>{p.name}</span>
                      <strong className={flag ? "text-red-700" : undefined}>
                        {values[p.name]} {p.unit}
                        {flag ? ` (${flag})` : ""}
                      </strong>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <div className="mt-3 rounded-lg bg-white p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Report to doctor</p>
            <p className="mt-1 whitespace-pre-wrap text-sm">{report.trim()}</p>
          </div>
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => setReviewing(false)}>Back to edit</Button>
            <Button className="flex-1" disabled={busy || !filled} onClick={send}>
              {busy ? "Sending…" : "Send report to doctor"}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
