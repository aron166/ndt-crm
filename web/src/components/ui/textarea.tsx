import * as React from "react"

import { cn } from "@/lib/utils"

/** As high as `rows` when it is empty, one line without it, and it grows with what is written. */
function Textarea({ className, rows, style, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      rows={rows}
      // field-sizing leaves `rows` out: said again as a height, the padding and the border with it.
      style={rows ? { minHeight: `max(var(--ui-control-h), calc(${rows}lh + 18px))`, ...style } : style}
      className={cn(
        "flex field-sizing-content min-h-[var(--ui-control-h)] pointer-coarse:min-h-[var(--ui-control-h-touch)] w-full rounded-[var(--ui-radius-control)] border border-[var(--ui-control-border)] bg-[var(--ui-surface)] px-3 py-2 text-[length:var(--ui-text-md)] pointer-coarse:text-base text-[var(--ui-text)] transition-colors placeholder:text-[var(--ui-text-muted)] focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-[var(--ui-focus)] disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-[var(--ui-danger)]",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
