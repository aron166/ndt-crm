"use client"

import { Select as SelectPrimitive } from "@base-ui/react/select"

import { cn } from "@/lib/utils"
import { CheckIcon, ChevronDownIcon } from "lucide-react"

const Select = SelectPrimitive.Root

function SelectValue({ className, ...props }: SelectPrimitive.Value.Props) {
  return <SelectPrimitive.Value data-slot="select-value" className={cn("min-w-0 flex-1 truncate text-left", className)} {...props} />
}

function SelectTrigger({ className, children, ...props }: SelectPrimitive.Trigger.Props) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        "flex w-fit min-h-[var(--ui-control-h)] items-center justify-between gap-1.5 rounded-[var(--ui-radius-control)] border border-[var(--ui-control-border)] bg-[var(--ui-surface)] py-1.5 pr-2.5 pl-3 text-[length:var(--ui-text-md)] text-[var(--ui-text)] whitespace-nowrap transition-colors select-none focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-[var(--ui-focus)] pointer-coarse:min-h-[var(--ui-control-h-touch)] pointer-coarse:text-base disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-[var(--ui-danger)] data-placeholder:text-[var(--ui-text-muted)]",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon className="shrink-0 text-[var(--ui-text-muted)]"><ChevronDownIcon className="size-4" /></SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

function SelectContent({ className, children, ...props }: SelectPrimitive.Popup.Props) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner sideOffset={4} alignItemWithTrigger={false} className="isolate z-50">
        <SelectPrimitive.Popup
          data-slot="select-content"
          className={cn("max-h-(--available-height) w-(--anchor-width) min-w-36 overflow-x-hidden overflow-y-auto rounded-[var(--ui-radius-popup)] bg-[var(--ui-surface-overlay)] p-1 text-[var(--ui-text)] shadow-[var(--ui-shadow-overlay)] outline-none", className)}
          {...props}
        >
          <SelectPrimitive.List>{children}</SelectPrimitive.List>
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

function SelectItem({ className, children, ...props }: SelectPrimitive.Item.Props) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "relative flex w-full min-h-[var(--ui-control-h)] cursor-pointer items-center rounded-[var(--ui-radius-small)] py-1 pr-8 pl-2.5 text-[length:var(--ui-text-md)] outline-hidden select-none data-highlighted:bg-[var(--ui-hover)] pointer-coarse:min-h-[var(--ui-control-h-touch)] pointer-coarse:text-base data-disabled:pointer-events-none data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <SelectPrimitive.ItemText className="min-w-0 truncate">{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-2.5 flex size-4 items-center justify-center">
        <CheckIcon className="size-4" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

export { Select, SelectContent, SelectItem, SelectTrigger, SelectValue }
