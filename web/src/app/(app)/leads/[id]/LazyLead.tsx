"use client";

import dynamic from "next/dynamic";

/** The lead beside the table: its code comes when a lead is opened, not with the list. */
export const LazyLeadDetailClient = dynamic(() => import("./LeadDetailClient").then((m) => m.LeadDetailClient));
export const LazyLeadOffersPanel = dynamic(() => import("./LeadOffersPanel").then((m) => m.LeadOffersPanel));
