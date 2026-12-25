"use client";

import { useRef, useState } from "react";
import { addSuppression } from "@/app/actions/suppressions";
import k from "@/components/astryx/page.module.css";
import s from "../settings.module.css";
import { useBusy } from "@/lib/use-busy";

export function SuppressionForm() {
  const ref = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();

  function submit(fd: FormData) {
    setError(null);
    start(async () => {
      const res = await addSuppression(fd);
      if ("error" in res && res.error) setError(res.error);
      else ref.current?.reset();
    });
  }

  return (
    <form ref={ref} action={submit} className={s.form}>
      <div className={s.grid3}>
        <div>
          <label className={s.label} htmlFor="sup-target">Email address or domain</label>
          <input id="sup-target" name="target" required placeholder="name@company.hu or company.hu" className={s.field} />
        </div>
        <div>
          <label className={s.label} htmlFor="sup-date">Request date</label>
          <input id="sup-date" name="requestedAt" type="date" required className={s.field} />
        </div>
        <div>
          <label className={s.label} htmlFor="sup-channel">Channel</label>
          <select id="sup-channel" name="channel" defaultValue="" className={s.field}>
            <option value="">-</option>
            <option value="email">Email</option>
            <option value="phone">Phone</option>
            <option value="linkedin">LinkedIn</option>
            <option value="in_person">In person</option>
          </select>
        </div>
      </div>
      <div className={s.grid2}>
        <div>
          <label className={s.label} htmlFor="sup-source">Source</label>
          <input id="sup-source" name="source" maxLength={200} className={s.field} />
        </div>
        <div>
          <label className={s.label} htmlFor="sup-note">Note</label>
          <input id="sup-note" name="note" maxLength={1000} className={s.field} />
        </div>
      </div>
      {error && <div role="alert" className={s.alert}>{error}</div>}
      <div className={s.footer}>
        <button type="submit" disabled={pending} className={`${k.btn} ${k.btnPrimary}`}>Add</button>
      </div>
    </form>
  );
}
