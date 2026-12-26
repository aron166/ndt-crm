import { KIND_LABEL, kindOf, PAUSED } from "@/lib/leads/kinds";
import { getLeadStatuses, getLeadTransitions, getScriptVariants } from "@/lib/leads/queries";
import { LazyKanban } from "../LazyKanban";
import { kindsIn, perKind, tableHref, type LeadRow, type TableQuery } from "../table/rows";
import { aboutOf } from "./cards";
import { loadCards } from "./load";

/** The cards of one column. A board has no pages: past this its head leads to the list. */
const PER_COLUMN = 50;

/** The rows of the list as cards under the stages of the list. The head of a column counts all of them, also the ones past the last card. */
export async function Board({ tenantId, rows, query, now }: { tenantId: number; rows: LeadRow[]; query: TableQuery; now: Date }) {
  const [stages, table, scriptVariants] = await Promise.all([getLeadStatuses(tenantId), getLeadTransitions(tenantId), getScriptVariants(tenantId)]);
  const counts = perKind(rows), kinds = query.kind ? [query.kind] : kindsIn(query, counts);
  const leads = await loadCards(tenantId, kinds.flatMap((k) => rows.filter((r) => r.kind === k).slice(0, PER_COLUMN)), stages, table, now);
  return (
    <LazyKanban
      columns={kinds.map((k) => ({
        kind: k, label: KIND_LABEL[k], ...counts[k], all: tableHref(query, { board: false, kind: k }), about: aboutOf(k, stages),
        order: k !== "accepted" && stages.some((s) => s.isCommitment && s.key !== PAUSED && kindOf({ status: s.key }) === k),
      }))}
      leads={leads} stages={stages} scriptVariants={scriptVariants}
    />
  );
}
