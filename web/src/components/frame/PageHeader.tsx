import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { listName, placeOf } from "@/components/layout/nav-items";
import { SearchButton } from "./SearchButton";
import { Tabs } from "./Tabs";
import s from "./page-header.module.css";

/**
 * The header of every page, straight on the sky: the room and its lists, or "Sales / Bakony Kft." on a record.
 * It holds the one h1 of the page. Under it comes the <Sheet>.
 */
export function PageHeader({ at, title, record, named, back, backLabel, facts, quiet, main }: {
  /** The address of the list this page is, or belongs to ("/quotes"): it gives the title, the tabs and the breadcrumb. */
  at: string;
  /** Another title than the name of the room. */
  title?: string;
  /** A record page: its name, after the breadcrumb. */
  record?: ReactNode;
  /** The name of the record stands large in the band and is the h1 there: the breadcrumb only says it small, on a phone not at all. */
  named?: boolean;
  /** Where the breadcrumb leads, when not to the list itself (a filtered list, the job of a paper). */
  back?: string;
  backLabel?: string;
  /** Small facts after the title: a date, "15 due, 10 late". */
  facts?: ReactNode;
  /** Quiet buttons, before the main one. */
  quiet?: ReactNode;
  /** The one main button of the page. Start it with an icon: on a phone only the icon shows, the words stay for a screen reader. */
  main?: ReactNode;
}) {
  const place = placeOf(at);
  const tabs = !record && place && place.room.tabs.length > 1 ? place.room.tabs : null;
  const name = title ?? place?.room.label;
  return (
    <header className={s.head} data-tabs={tabs ? "" : undefined}>
      {record ? (
        <div className={s.crumbs} data-named={named || undefined}>
          {named && <ChevronLeft className={s.chevron} aria-hidden />}
          {place && <><Link href={back ?? place.tab.href} className={s.crumb}>{backLabel ?? listName(place)}</Link><span className={s.slash} aria-hidden>/</span></>}
          {named ? <span className={s.name}>{record}</span> : <h1 className={s.title}>{record}</h1>}
        </div>
      ) : (
        <h1 className={s.title}>{name}{tabs && <span className="sr-only">: {place!.tab.label}</span>}</h1>
      )}
      {tabs && <Tabs label={place!.room.label} items={tabs} current={place!.tab.href} />}
      {facts && <div className={s.facts}>{facts}</div>}
      <div className={s.actions}>
        <SearchButton />
        {quiet}
        {main && <div className={s.main}>{main}</div>}
      </div>
    </header>
  );
}
