"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";

/** Asks the server for the page once more. */
export function TryAgain() {
  const router = useRouter();
  const [busy, start] = useTransition();
  return <button type="button" className="btn" disabled={busy} onClick={() => start(() => router.refresh())}><RotateCw aria-hidden />{busy ? "Loading..." : "Try again"}</button>;
}
