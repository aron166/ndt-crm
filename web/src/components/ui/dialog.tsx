"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { inSight, openersNow } from "@/components/ui/opener"
import { XIcon } from "lucide-react"

const Openers = React.createContext<HTMLElement[]>([])

function Dialog({ open = false, ...props }: DialogPrimitive.Root.Props) {
  // Read while the dialog is still being rendered: a field with autoFocus takes the focus before base-ui looks, and base-ui
  // would then give it back to that field, which is gone.
  const [was, setWas] = React.useState(false)
  const [openers, setOpeners] = React.useState<HTMLElement[]>([])
  if (open !== was) {
    setWas(open)
    if (open && typeof document !== "undefined") setOpeners(openersNow())
  }
  return (
    <Openers value={openers}>
      <DialogPrimitive.Root open={open} {...props} />
    </Openers>
  )
}

function DialogContent({ className, children, ...props }: DialogPrimitive.Popup.Props) {
  const openers = React.useContext(Openers)
  return (
    <DialogPrimitive.Portal>
      {/* No blur: `backdrop-filter` over the whole viewport costs a full composite on every open
          (docs/PERF_2026-09-08_INP.md, a test pins it out). The short fade is a transition, not a
          keyframe: re-measured 2026-12-25 on a production build at 4x CPU, median 104 to 112 ms
          without it, 96 to 120 with it. */}
      <DialogPrimitive.Backdrop
        data-slot="dialog-overlay"
        className="fixed inset-0 isolate z-50 bg-[var(--ui-scrim)] transition-opacity duration-[var(--ui-dur-fast)] data-starting-style:opacity-0"
      />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        finalFocus={() => openers.find(inSight) ?? true}
        className={cn(
          "fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-1rem)] w-full max-w-[calc(100%-1rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto overscroll-contain rounded-[var(--ui-radius-surface)] bg-[var(--ui-surface-overlay)] p-[var(--ui-pad)] text-[length:var(--ui-text-md)] text-[var(--ui-text)] shadow-[var(--ui-shadow-overlay)] outline-none transition-[opacity,scale] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-out)] data-starting-style:scale-[0.97] data-starting-style:opacity-0 sm:max-w-[480px]",
          className
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          data-slot="dialog-close"
          aria-label="Close"
          render={<Button variant="ghost" size="icon" className="absolute top-5 right-4 pointer-coarse:top-2 pointer-coarse:right-2" />}
        >
          <XIcon />
        </DialogPrimitive.Close>
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-header" className={cn("flex flex-col gap-2", className)} {...props} />
}

/** Cancel first, the action last. On a phone they share the width. */
function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-footer" className={cn("flex flex-wrap justify-end gap-2 max-sm:*:flex-1", className)} {...props} />
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("pr-10 text-xl leading-7 font-semibold tracking-[-0.01em] text-[var(--ui-text)]", className)}
      {...props}
    />
  )
}

export { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle }
