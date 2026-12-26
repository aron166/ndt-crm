"use client"

import { Menu as MenuPrimitive } from "@base-ui/react/menu"

import { cn } from "@/lib/utils"

const DropdownMenu = MenuPrimitive.Root
const DropdownMenuTrigger = MenuPrimitive.Trigger

function DropdownMenuContent({
  align = "start",
  side = "bottom",
  sideOffset = 6,
  className,
  ...props
}: MenuPrimitive.Popup.Props & Pick<MenuPrimitive.Positioner.Props, "align" | "side" | "sideOffset">) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner className="isolate z-50 outline-none" align={align} side={side} sideOffset={sideOffset}>
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={cn("max-h-(--available-height) w-auto min-w-44 max-w-72 origin-(--transform-origin) overflow-y-auto rounded-[var(--ui-radius-popup)] bg-[var(--ui-surface-overlay)] p-1 text-[var(--ui-text)] shadow-[var(--ui-shadow-overlay)] outline-none transition-[opacity,scale] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-out)] data-starting-style:scale-[0.97] data-starting-style:opacity-0", className)}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

function DropdownMenuItem({
  className,
  variant = "default",
  ...props
}: MenuPrimitive.Item.Props & {
  variant?: "default" | "destructive"
}) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-variant={variant}
      className={cn(
        "flex min-h-[var(--ui-control-h)] cursor-pointer items-center gap-2 rounded-[var(--ui-radius-small)] px-2.5 py-1.5 text-[length:var(--ui-text-md)] leading-5 font-medium outline-hidden select-none focus:bg-[var(--ui-hover)] pointer-coarse:min-h-[var(--ui-control-h-touch)] pointer-coarse:text-base data-[variant=destructive]:text-[var(--ui-danger-text)] data-[variant=destructive]:focus:bg-[var(--ui-danger-surface)] data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    />
  )
}

function DropdownMenuSeparator({ className, ...props }: MenuPrimitive.Separator.Props) {
  return <MenuPrimitive.Separator data-slot="dropdown-menu-separator" className={cn("mx-2.5 my-1 h-px bg-[var(--ui-border)]", className)} {...props} />
}

export { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger }
