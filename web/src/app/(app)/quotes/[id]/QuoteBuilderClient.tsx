"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Trash2, Plus, FileText, ArrowLeft, Check, AlertTriangle, ChevronUp, ChevronDown } from "lucide-react";
import type { QuoteDTO } from "@/app/actions/quotes";
import { updateQuote, setQuoteStatus, deleteQuote } from "@/app/actions/quotes";
import type { CostRateEntry } from "@/app/actions/cost-rates";
import { COST_CODES, costCodeUnitHint } from "@/lib/tasks/costing";
import { quoteTotals, lineAmount, discountError, discountLabel, type QuoteDiscount } from "@/lib/quotes/calc";
import { QUOTE_STATUS_META, isFinalQuote, quoteStatusMeta, type QuoteStatus } from "@/lib/quotes/status";
import { formatHUF, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import q from "../quotes.module.css";
import { en } from "@/lib/en";
import { useCan } from "@/components/access/Access";
import { useBusy } from "@/lib/use-busy";

interface EditableLine {
  costCode: string;
  description: string;
  quantity: string;
  unit: string;
  unitRate: string;
  included: boolean;
}

const toEditable = (q: QuoteDTO): EditableLine[] =>
  q.items.map((i) => ({
    costCode: i.costCode ?? "",
    description: i.description,
    quantity: i.quantity != null ? String(i.quantity) : "",
    unit: i.unit ?? "",
    unitRate: i.unitRate != null ? String(i.unitRate) : "",
    included: i.included,
  }));

const numOrNull = (s: string): number | null => {
  const t = s.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

// Next status transitions offered from the current one.
const NEXT_ACTIONS: Record<QuoteStatus, QuoteStatus[]> = {
  draft: ["sent"],
  sent: ["accepted", "rejected", "expired"],
  accepted: ["sent"],
  rejected: ["draft", "sent"],
  expired: ["draft", "sent"],
};

export function QuoteBuilderClient({
  quote, contacts, rates,
}: {
  quote: QuoteDTO;
  contacts: Array<{ id: number; name: string }>;
  rates: CostRateEntry[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useBusy();
  const canDelete = useCan("records.delete");
  const final = isFinalQuote(quote);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [title, setTitle] = useState(quote.title);
  const [personId, setPersonId] = useState<number | null>(quote.personId);
  const [vatRate, setVatRate] = useState(String(quote.vatRate));
  const [validUntil, setValidUntil] = useState(quote.validUntil ? quote.validUntil.toISOString().slice(0, 10) : "");
  const [notes, setNotes] = useState(quote.notes ?? "");
  const [lines, setLines] = useState<EditableLine[]>(toEditable(quote));

  const [discType, setDiscType] = useState<"none" | "percent" | "amount">(quote.discount?.type ?? "none");
  const [discValue, setDiscValue] = useState(quote.discount ? String(quote.discount.value) : "");
  const [discLabel, setDiscLabel] = useState(quote.discount?.label ?? "");

  const discount: QuoteDiscount | null =
    discType === "none" || numOrNull(discValue) == null
      ? null
      : { type: discType, value: numOrNull(discValue) as number, label: discLabel.trim() || null };

  const linesForCalc = lines.map((l) => ({ quantity: numOrNull(l.quantity), unitRate: numOrNull(l.unitRate), included: l.included }));
  const vatNum = Number(vatRate.replace(",", ".")) || 0;
  const subtotalOnly = quoteTotals(linesForCalc, vatNum);
  const totals = quoteTotals(linesForCalc, vatNum, discount);
  const discErr = discType !== "none" && numOrNull(discValue) == null
    ? "Enter the discount value."
    : discount ? discountError(discount, subtotalOnly.subtotal) : null;

  function setLine<K extends keyof EditableLine>(idx: number, key: K, value: EditableLine[K]) {
    setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, [key]: value } : l)));
  }

  // Picking a cost code auto-fills unit + rate from the rate card (without clobbering edits).
  function setCostCode(idx: number, code: string) {
    setLines((ls) => ls.map((l, i) => {
      if (i !== idx) return l;
      const next = { ...l, costCode: code };
      const rate = rates.find((r) => r.code === code);
      const cc = COST_CODES.find((c) => c.value === code);
      if (cc && !l.description.trim()) next.description = cc.quoteName;
      if (!l.unit.trim()) next.unit = rate?.unit || costCodeUnitHint(code);
      if (rate && !l.unitRate.trim() && rate.unitRate != null) next.unitRate = String(rate.unitRate);
      return next;
    }));
  }

  function addCoded(code: string) {
    const cc = COST_CODES.find((c) => c.value === code);
    if (!cc) return;
    const rate = rates.find((r) => r.code === code);
    setLines((ls) => [...ls, {
      costCode: code, description: cc.quoteName, quantity: "1",
      unit: rate?.unit || cc.unitHint, unitRate: rate?.unitRate != null ? String(rate.unitRate) : "", included: true,
    }]);
  }
  function addLine() {
    setLines((ls) => [...ls, { costCode: "", description: "", quantity: "", unit: "", unitRate: "", included: true }]);
  }
  function moveLine(idx: number, dir: -1 | 1) {
    setLines((ls) => {
      const j = idx + dir;
      if (j < 0 || j >= ls.length) return ls;
      const n = [...ls];
      [n[idx], n[j]] = [n[j], n[idx]];
      return n;
    });
  }
  function removeLine(idx: number) {
    setLines((ls) => ls.filter((_, i) => i !== idx));
  }

  function handleSave() {
    setMsg(null);
    const rate = Number(vatRate.replace(",", "."));
    if (!Number.isFinite(rate) || rate < 0) { setMsg({ ok: false, text: "Invalid VAT rate" }); return; }
    if (discErr) { setMsg({ ok: false, text: discErr }); return; }
    startTransition(async () => {
      const res = await updateQuote(quote.id, {
        companyId: quote.companyId,
        personId,
        leadId: quote.leadId,
        dealId: quote.dealId,
        title,
        vatRate: rate,
        validUntil: validUntil || null,
        notes,
        discount,
        lines: lines.map((l) => ({
          included: l.included,
          costCode: l.costCode || null,
          description: l.description,
          quantity: numOrNull(l.quantity),
          unit: l.unit || null,
          unitRate: numOrNull(l.unitRate),
        })),
      });
      if ("error" in res) { setMsg({ ok: false, text: res.error }); return; }
      router.refresh();
      setMsg({ ok: true, text: "Saved." });
    });
  }

  function handleStatus(next: QuoteStatus) {
    startTransition(async () => {
      const res = await setQuoteStatus(quote.id, next);
      if ("error" in res) { setMsg({ ok: false, text: res.error }); return; }
      router.refresh();
    });
  }

  function handleDelete() {
    if (!confirm("Delete this offer? Its line items are deleted too.")) return;
    startTransition(async () => {
      const res = await deleteQuote(quote.id);
      if ("error" in res) { setMsg({ ok: false, text: res.error }); return; }
      router.push("/quotes");
    });
  }

  const meta = quoteStatusMeta(quote.status);

  const labelStyle: React.CSSProperties = { fontSize: 12, color: "var(--ui-text-muted)" };
  const boxCls = `${q.box} mb-4`;

  return (
    <div className="max-w-4xl">
      <Link href="/quotes" className={k.back}>
        <ArrowLeft className="size-3.5" /> Back to offers
      </Link>

      <PageHeader
        title={
          <>
            <span className={q.mono}>{quote.quoteNumber}</span>{" "}
            <span className={q.badge} style={{ fontSize: 14, color: meta.color, background: meta.bg, verticalAlign: "middle" }}>
              {meta.label}
            </span>
          </>
        }
        eyebrow={
          <Link href={quote.companyId != null ? `/companies/${quote.companyId}` : `/persons/${quote.personId}`} className="hover:underline">
            {quote.companyName}
          </Link>
        }
        actions={
          <>
            <a href={`/quotes/${quote.id}/pdf`} target="_blank" rel="noopener noreferrer" className={k.btn}>
              <FileText className="size-3.5" /> PDF
            </a>
            {(NEXT_ACTIONS[quote.status] ?? []).filter((next) => next !== "draft" || !final).map((next) => (
              <button key={next} className={k.btn} disabled={pending} onClick={() => handleStatus(next)}>
                {next === "sent" ? "Sent" : QUOTE_STATUS_META[next].label}
              </button>
            ))}
          </>
        }
      />

      {/* Header fields */}
      <div className={boxCls}>
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2">
            <label style={labelStyle}>Subject</label>
            <input className={q.input} style={{ marginTop: 4 }} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label style={labelStyle}>Recipient (contact)</label>
            <select className={q.input} style={{ marginTop: 4 }} value={personId ?? ""} onChange={(e) => setPersonId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">-</option>
              {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label style={labelStyle}>Offer validity (valid until)</label>
            <input type="date" className={q.input} style={{ marginTop: 4 }} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          </div>
        </div>
      </div>

      {/* Line items */}
      <div className={boxCls}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className={k.h2} style={{ fontSize: 16 }}>Line items</h2>
          <div className="flex flex-wrap items-center gap-2">
            <select className={q.input} style={{ width: 220 }} value="" aria-label="Add line item" onChange={(e) => addCoded(e.target.value)}>
              <option value="">Add line item</option>
              {COST_CODES.map((c) => <option key={c.value} value={c.value}>{en(c.quoteName)}</option>)}
            </select>
            <button className={k.btn} onClick={addLine}><Plus className="size-3.5" /> Custom line</button>
          </div>
        </div>

        <div className={k.tableWrap}>
          <table className={k.table} style={{ minWidth: 760 }}>
            <thead>
              <tr>
                {["", "Code", "Description", "Qty", "Unit", "Unit price", "Amount", ""].map((h, i) => (
                  <th key={i} style={{ textAlign: i >= 3 && i <= 6 ? "right" : "left" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, idx) => (
                <tr key={idx} style={l.included ? undefined : { opacity: 0.5 }}>
                  <td style={{ width: 36 }}>
                    <input type="checkbox" checked={l.included} aria-label="Included in the offer" onChange={(e) => setLine(idx, "included", e.target.checked)} />
                  </td>
                  <td style={{ width: 110 }}>
                    <select className={q.input} value={l.costCode} onChange={(e) => setCostCode(idx, e.target.value)}>
                      <option value="">-</option>
                      {COST_CODES.map((c) => <option key={c.value} value={c.value}>{c.value}</option>)}
                    </select>
                  </td>
                  <td>
                    <input className={q.input} value={l.description} onChange={(e) => setLine(idx, "description", e.target.value)} placeholder="Line item name" />
                  </td>
                  <td style={{ width: 80 }}>
                    <input type="number" inputMode="decimal" step="any" className={`${q.input} ${q.numCell}`} value={l.quantity} onChange={(e) => setLine(idx, "quantity", e.target.value)} />
                  </td>
                  <td style={{ width: 80 }}>
                    <input className={`${q.input} ${q.numCell}`} value={l.unit} onChange={(e) => setLine(idx, "unit", e.target.value)} placeholder={costCodeUnitHint(l.costCode) || ""} />
                  </td>
                  <td style={{ width: 110 }}>
                    <input type="number" inputMode="decimal" step="any" className={`${q.input} ${q.numCell}`} value={l.unitRate} onChange={(e) => setLine(idx, "unitRate", e.target.value)} />
                  </td>
                  <td className={q.numCell} style={{ width: 110, whiteSpace: "nowrap" }}>
                    {formatHUF(lineAmount({ quantity: numOrNull(l.quantity), unitRate: numOrNull(l.unitRate) }))}
                  </td>
                  <td style={{ width: 130, whiteSpace: "nowrap" }}>
                    <button type="button" onClick={() => moveLine(idx, -1)} disabled={idx === 0} className={`${k.btn} ${k.btnIcon}`} title="Move up" aria-label="Move up">
                      <ChevronUp className="size-3.5" />
                    </button>
                    <button type="button" onClick={() => moveLine(idx, 1)} disabled={idx === lines.length - 1} className={`${k.btn} ${k.btnIcon}`} title="Move down" aria-label="Move down">
                      <ChevronDown className="size-3.5" />
                    </button>
                    <button type="button" onClick={() => removeLine(idx)} className={`${k.btn} ${k.btnIcon}`} title="Delete line" aria-label="Delete line">
                      <Trash2 className="size-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {lines.length === 0 && (
                <tr><td colSpan={8} style={{ padding: "16px 6px", textAlign: "center", color: "var(--ui-text-muted)" }}>No line items: add a line.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Totals */}
        <div className="flex justify-end mt-4">
          <div style={{ width: "100%", maxWidth: 320, fontVariantNumeric: "tabular-nums" }}>
            <div className="flex flex-wrap items-center gap-2 pb-2">
              <span style={labelStyle}>Discount</span>
              <select className={q.input} style={{ flex: "1 1 140px" }} aria-label="Discount type" value={discType} onChange={(e) => setDiscType(e.target.value as "none" | "percent" | "amount")}>
                <option value="none">None</option>
                <option value="percent">Percentage (%)</option>
                <option value="amount">Amount (Ft)</option>
              </select>
              {discType !== "none" && (
                <>
                  <input type="number" inputMode="decimal" step="any" min={0} className={`${q.input} ${q.numCell}`} style={{ flex: "1 1 80px" }}
                    aria-label="Discount value" value={discValue} onChange={(e) => setDiscValue(e.target.value)} />
                  <input className={q.input} style={{ flex: "1 1 100%" }} aria-label="Label on the document" placeholder="Discount"
                    value={discLabel} onChange={(e) => setDiscLabel(e.target.value)} />
                </>
              )}
            </div>
            {discErr && <div role="alert" style={{ fontSize: 13, color: "var(--ui-danger-text)", paddingBottom: 8 }}>{discErr}</div>}
            <div className="flex justify-between py-1" style={{ fontSize: 14, color: "var(--ui-text-muted)" }}>
              <span>Subtotal</span><span>{formatHUF(totals.subtotal)}</span>
            </div>
            {totals.discount > 0 && discount && (
              <div className="flex justify-between py-1" style={{ fontSize: 14, color: "var(--ui-text-muted)" }}>
                <span>{en(discountLabel(discount))}</span><span>{formatHUF(-totals.discount)}</span>
              </div>
            )}
            <div className="flex justify-between py-1" style={{ fontSize: 14, color: "var(--ui-text-muted)" }}>
              <span>Total net</span><span>{formatHUF(totals.net)}</span>
            </div>
            <div className="flex items-center justify-between py-1" style={{ fontSize: 14, color: "var(--ui-text-muted)" }}>
              <span className="inline-flex items-center gap-1">
                VAT
                <input type="number" inputMode="decimal" step="any" min={0}
                  className={q.input}
                  style={{ width: 64, padding: "0 6px", textAlign: "right" }}
                  value={vatRate} onChange={(e) => setVatRate(e.target.value)} />
                %
              </span>
              <span>{formatHUF(totals.vat)}</span>
            </div>
            <div className="flex justify-between py-2 mt-1" style={{ fontSize: 16, fontWeight: 600, color: "var(--ui-text)", borderTop: "1px solid var(--ui-border)" }}>
              <span>Total gross</span><span>{formatHUF(totals.gross)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Notes */}
      <div className={boxCls}>
        <label style={labelStyle}>Note (shown on the document)</label>
        <textarea rows={3} className={q.input} style={{ marginTop: 4, height: "auto", padding: "8px 10px", resize: "vertical" }} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. payment terms, the price includes travel…" />
      </div>

      {/* Action bar */}
      <div className="flex items-center justify-between">
        {final || !canDelete ? <span /> : <button className={k.btn} disabled={pending} onClick={handleDelete} style={{ color: "var(--ui-danger-text)" }}>
          Delete
        </button>}
        <div className="flex items-center gap-3">
          {msg && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 14, color: msg.ok ? "var(--ui-success-text)" : "var(--ui-danger-text)" }}>
              {msg.ok ? <Check size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />} {msg.text}
            </span>
          )}
          {quote.sentAt && <span style={{ fontSize: 14, color: "var(--ui-text-muted)" }}>Sent: {formatDate(quote.sentAt)}</span>}
          {!final && <button className={`${k.btn} ${k.btnPrimary}`} disabled={pending} onClick={handleSave}>{pending ? "Saving…" : "Save"}</button>}
        </div>
      </div>
    </div>
  );
}
