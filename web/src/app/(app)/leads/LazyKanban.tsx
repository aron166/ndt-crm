"use client";

import dynamic from "next/dynamic";

/** The board is a second way to look at the leads: its code comes only when somebody opens it, not with the table. */
export const LazyKanban = dynamic(() => import("./LeadsKanban").then((m) => m.LeadsKanban));
