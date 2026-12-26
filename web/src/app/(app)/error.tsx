"use client";

import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";

/** A page that broke: the menu stays, the page can be tried again. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <>
      <PageHeader at="" title="Something went wrong" main={<button type="button" className="btn primary" onClick={reset}>Try again</button>} />
      <Sheet narrow>
        <p role="alert">This page could not be loaded.</p>
        {error.digest && <p className="ui-code mt-1 text-[var(--ui-text-muted)]">{error.digest}</p>}
      </Sheet>
    </>
  );
}
