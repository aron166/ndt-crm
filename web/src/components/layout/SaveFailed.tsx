"use client";

import { useEffect } from "react";
import { useToast } from "@astryxdesign/core/Toast";
import { NOT_SAVED, onFailure } from "@/lib/use-busy";

/** One line for a save that broke and whose form has no words for it. The form stays open with everything in it. */
export function SaveFailed() {
  const toast = useToast();
  useEffect(() => onFailure(() => { toast({ type: "error", body: navigator.onLine ? NOT_SAVED : "No connection. Nothing was saved, try again." }); }), [toast]);
  return null;
}
