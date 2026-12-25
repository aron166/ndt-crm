"use client";

import Link from "next/link";
import { Mail, MoreHorizontal, Phone } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { telHref } from "@/lib/phone";
import type { Move } from "@/lib/leads/next-move";
import { SaleTrack } from "@/components/sale-line/SaleLine";
import type { Kind } from "@/lib/leads/kinds";
import s from "./lead2.module.css";
import { useCan } from "@/components/access/Access";

/** Who this is and how to reach them. The stage is said here and nowhere else on the page. */
export function Header(p: {
  name: string;
  companyId: number | null;
  contactName: string | null;
  personHref: string | null;
  role: string | null;
  /** The person named under the title is the main contact. */
  isMain?: boolean;
  /** Said after the stage: paused until a date, or how far the job is. */
  note?: string | null;
  town: string | null;
  phone: string | null;
  /** An older number of theirs, when the first one does not answer. */
  otherPhone?: string | null;
  email: string | null;
  kind: Kind;
  canMove: boolean;
  canClose: boolean;
  deleting: boolean;
  /** What else can be done now, beyond the buttons of the block. */
  more: Move[];
  onRun: (m: Move) => void;
  onEdit: () => void;
  onOwner: () => void;
  onStage: () => void;
  onClose: () => void;
  onDelete: () => void;
}) {
  const named = p.contactName && p.contactName !== p.name ? (p.personHref ? <Link href={p.personHref}>{p.contactName}</Link> : p.contactName) : null;
  const contact = named && p.isMain ? <>{named} (main contact)</> : named;
  const subParts = [contact, p.role, p.town].filter(Boolean);
  const tel = telHref(p.phone);
  const canDelete = useCan("records.delete");
  return (
    <div className={s.who}>
      <div className={s.chips}>
        <SaleTrack kind={p.kind} />
        {p.note && <span className={s.muted}>{p.note}</span>}
        <span className={s.menu}>
          <DropdownMenu>
            <DropdownMenuTrigger className={buttonVariants({ variant: "outline", size: "icon" })} aria-label="Opportunity actions" /* own name, the nav already has More */>
              <MoreHorizontal size={18} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-56 max-w-72">
              {p.more.map((m) => <DropdownMenuItem key={m.key} onClick={() => p.onRun(m)}>{m.hint ? `${m.label}: ${m.hint}` : m.label}</DropdownMenuItem>)}
              {p.more.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem onClick={p.onEdit}>Edit</DropdownMenuItem>
              <DropdownMenuItem onClick={p.onOwner}>Change owner</DropdownMenuItem>
              {p.canMove && <DropdownMenuItem onClick={p.onStage}>Change stage</DropdownMenuItem>}
              {p.canClose && <DropdownMenuItem onClick={p.onClose}>Close as lost</DropdownMenuItem>}
              <DropdownMenuSeparator />
              {canDelete && <DropdownMenuItem disabled={p.deleting} onClick={p.onDelete}>{p.deleting ? "Deleting…" : "Delete"}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>
      <h1 className={s.name}>{p.companyId ? <Link href={`/companies/${p.companyId}`}>{p.name}</Link> : p.name}</h1>
      {subParts.length > 0 && (
        <p className={s.sub}>{subParts.map((x, i) => <span key={i}>{i > 0 && ", "}{x}</span>)}</p>
      )}
      {(tel || p.email) && (
        <div className={s.reach}>
          {tel && <a href={tel} className={s.phone}><Phone size={16} aria-hidden />{p.phone}</a>}
          {p.otherPhone && <a href={telHref(p.otherPhone) ?? undefined}><Phone size={16} aria-hidden />{p.otherPhone}</a>}
          {p.email && <a href={`mailto:${p.email}`}><Mail size={16} aria-hidden />{p.email}</a>}
        </div>
      )}
    </div>
  );
}
