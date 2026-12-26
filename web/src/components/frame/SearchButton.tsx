"use client";

import { Search } from "lucide-react";
import { useShellActions } from "@/components/layout/ShellActions";
import s from "./search-button.module.css";

/** Phone and tablet: the search of the menu, in the header. */
export function SearchButton() {
  const { search } = useShellActions();
  return <button type="button" data-search className={s.search} onClick={search} aria-label="Search"><Search size={20} aria-hidden /></button>;
}
