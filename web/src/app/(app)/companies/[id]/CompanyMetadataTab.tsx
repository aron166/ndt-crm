"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  COMPANY_ATTR_TYPES, COMPANY_ATTR_DEFS, attrValueLabel, partitionAttrs,
  type CompanyAttrType, type AttrRow,
} from "@/lib/companies/attributes";
import {
  setPrimaryCompanyAttribute, addSecondaryCompanyAttribute, endCompanyAttribute,
} from "@/app/actions/company-attributes";
import { formatDate } from "@/lib/utils";
import { InPage } from "@/components/customer/InPage";
import { FormError } from "@/components/ui/FormError";
import { groupOf, type CompanyData } from "./profile";
import s from "./attributes.module.css";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

interface Props {
  company: CompanyData;
  attributes: AttrRow[];
}

/** At module scope: a component made inside AttrSection would lose the focus on every key. */
function AttrValueInput({ def, val, onVal, lbl, onLbl }: { def: (typeof COMPANY_ATTR_DEFS)[CompanyAttrType]; val: string; onVal: (v: string) => void; lbl: string; onLbl: (v: string) => void }) {
  if (def.options) return (
    <select className="input-ds" aria-label={def.label} value={val} onChange={(e) => onVal(e.target.value)} autoFocus>
      <option value="">Choose</option>
      {def.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
  return (
    <>
      <input className="input-ds" aria-label={def.label} value={val} onChange={(e) => onVal(e.target.value)} placeholder="Code, e.g. 2511" autoFocus />
      {def.primaryLabelColumn && <input className="input-ds" aria-label={`Name of the ${def.label}`} value={lbl} onChange={(e) => onLbl(e.target.value)} placeholder="Name" />}
    </>
  );
}

/** Its name, and its code where it has one of its own. */
const sayGroup = (type: CompanyAttrType, x: { value: string; label: string | null }) => { const word = attrValueLabel(type, x.value, x.label); return COMPANY_ATTR_DEFS[type].primaryLabelColumn && word !== x.value ? `${word} (${x.value})` : word; };

/** The groups a company is put in. Every value can be changed and the earlier one is kept. */
export function CompanyMetadataTab({ company, attributes }: Props) {
  const [opened, setOpened] = useState<CompanyAttrType[]>([]);
  const known = COMPANY_ATTR_TYPES.filter((type) => attributes.some((a) => a.attrType === type) || groupOf(company, type)), empty = COMPANY_ATTR_TYPES.filter((type) => !known.includes(type) && !opened.includes(type));
  return (
    <>
      <dl className={s.rows}>
        {COMPANY_ATTR_TYPES.filter((type) => !empty.includes(type)).map((type) => (
          <AttrSection key={type} company={company} type={type} attributes={attributes} fresh={!known.includes(type)} onCancel={() => setOpened((x) => x.filter((o) => o !== type))} />
        ))}
      </dl>
      {empty.length > 0 && (
        <div className={s.empty}>
          <span>Not set</span>
          <div className={s.line}>{empty.map((type) => <button key={type} type="button" className="btn-text" aria-label={`Set: ${COMPANY_ATTR_DEFS[type].label}`} onClick={() => setOpened((x) => [...x, type])}>{COMPANY_ATTR_DEFS[type].label}</button>)}</div>
        </div>
      )}
    </>
  );
}

function AttrSection({ company, type, attributes, fresh, onCancel }: { company: CompanyData; type: CompanyAttrType; attributes: AttrRow[]; /** Nothing was ever set: it opens on its form. */ fresh: boolean; onCancel: () => void }) {
  const router = useRouter(), companyId = company.id;
  const def = COMPANY_ATTR_DEFS[type];
  const { current, history } = partitionAttrs(attributes, type);
  const row = current.find((c) => c.isPrimary) ?? current[0] ?? null, primary = row ?? groupOf(company, type);
  const secondaries = current.filter((c) => c !== row);

  const [editing, setEditing] = useState(fresh);
  const [value, setValue] = useState(primary?.value ?? "");
  const [label, setLabel] = useState(primary?.label ?? "");
  const [adding, setAdding] = useState(false);
  const [newVal, setNewVal] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy(() => setError(NOT_SAVED));

  const leave = () => { setEditing(false); setError(null); if (fresh) onCancel(); }, leaveAdd = () => { setAdding(false); setError(null); };
  function savePrimary() {
    setError(null);
    start(async () => {
      const res = await setPrimaryCompanyAttribute(companyId, type, value, def.primaryLabelColumn ? label : undefined);
      if (res?.error) { setError(res.error); return; }
      setEditing(false);
      router.refresh();
    });
  }
  function addSecondary() {
    setError(null);
    start(async () => {
      const res = await addSecondaryCompanyAttribute(companyId, type, newVal, newLabel || undefined);
      if (res?.error) { setError(res.error); return; }
      setAdding(false); setNewVal(""); setNewLabel("");
      router.refresh();
    });
  }
  function removeSecondary(id: number) {
    setError(null);
    start(async () => {
      const res = await endCompanyAttribute(id);
      if (res?.error) { setError(res.error); return; }
      router.refresh();
    });
  }

  return (
    <div className={s.row}>
      <dt>{def.label}</dt>
      <dd>
        {editing ? (
          <InPage label={`Change: ${def.label}`} busy={pending} onClose={leave}>
            <form className={s.edit} onSubmit={(e) => { e.preventDefault(); savePrimary(); }}>
              <AttrValueInput def={def} val={value} onVal={setValue} lbl={label} onLbl={setLabel} />
              <button type="submit" className="btn primary" disabled={pending}>Save</button>
              <button type="button" className="btn" data-close onClick={leave} disabled={pending}>Cancel</button>
            </form>
          </InPage>
        ) : (
          <div className={s.line}>
            <span className={primary ? undefined : s.muted}>{primary ? sayGroup(type, primary) : "Not set"}{def.multi && secondaries.length > 0 && <span className={s.muted}> (main)</span>}</span>
            <button type="button" className="btn-text" aria-label={`${primary ? "Change" : "Set"}: ${def.label}`} onClick={() => { setValue(primary?.value ?? ""); setLabel(primary?.label ?? ""); setEditing(true); }} disabled={pending}>{primary ? "Change" : "Set"}</button>
            {def.multi && !adding && <button type="button" className="btn-text" aria-label={`Add another ${def.label}`} onClick={() => setAdding(true)} disabled={pending}>Add another</button>}
            {history.length > 0 && <button type="button" className="btn-text" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>Earlier ({history.length})</button>}
          </div>
        )}
        {secondaries.map((sec) => (
          <div key={sec.id} className={s.line}>
            <span>{sayGroup(type, sec)}</span>
            <button type="button" className="btn-text" aria-label={`Remove ${attrValueLabel(type, sec.value, sec.label)}`} title="It stays among the earlier ones" onClick={() => removeSecondary(sec.id)} disabled={pending}>Remove</button>
          </div>
        ))}
        {adding && (
          <InPage label={`Another ${def.label}`} busy={pending} onClose={leaveAdd}>
            <form className={s.edit} onSubmit={(e) => { e.preventDefault(); addSecondary(); }}>
              <AttrValueInput def={def} val={newVal} onVal={setNewVal} lbl={newLabel} onLbl={setNewLabel} />
              <button type="submit" className="btn primary" disabled={pending}>Add</button>
              <button type="button" className="btn" data-close onClick={leaveAdd} disabled={pending}>Cancel</button>
            </form>
          </InPage>
        )}
        <FormError>{error}</FormError>
        {showHistory && history.map((h) => <p key={h.id} className={s.muted}>{sayGroup(type, h)}, {formatDate(h.validFrom)} to {h.validTo ? formatDate(h.validTo) : "now"}</p>)}
      </dd>
    </div>
  );
}
