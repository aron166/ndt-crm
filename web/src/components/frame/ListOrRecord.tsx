"use client";

import type { ReactNode } from "react";
import { useAt } from "./SkeletonHeader";

/** The loading page of a list is also the first thing shown on the way to one of its records: then it is a record that loads. */
export function ListOrRecord({ at, list, record }: { at: string; list: ReactNode; record: ReactNode }) {
  return useAt(at).record ? record : list;
}
