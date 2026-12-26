"use client";

import { useCan } from "@/components/access/Access";

export function ExportCsv({ id }: { id: number }) {
  return useCan("records.export") ? <a href={`/marketing/campaigns/${id}/export`} className="btn-text">Export CSV</a> : null;
}
