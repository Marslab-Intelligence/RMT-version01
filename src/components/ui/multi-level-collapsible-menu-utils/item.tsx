"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const itemVariants = cva(
  "flex items-center gap-2 rounded-md text-sm transition-colors",
  {
    variants: {
      size: {
        default: "px-3 py-2",
        xs: "px-2 py-1",
        sm: "px-2.5 py-1.5",
        lg: "px-4 py-3",
      },
    },
    defaultVariants: {
      size: "default",
    },
  }
)

interface ItemProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof itemVariants> {}

const Item = React.forwardRef<HTMLDivElement, ItemProps>(
  ({ className, size, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(itemVariants({ size, className }))}
      {...props}
    />
  )
)
Item.displayName = "Item"

const ItemMedia = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { variant?: "icon" | "avatar" }
>(({ className, variant = "icon", ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "flex shrink-0 items-center justify-center",
      variant === "icon" && "size-4",
      variant === "avatar" && "size-8 rounded-full",
      className
    )}
    {...props}
  />
))
ItemMedia.displayName = "ItemMedia"

const ItemTitle = React.forwardRef<
  HTMLSpanElement,
  React.HTMLAttributes<HTMLSpanElement>
>(({ className, ...props }, ref) => (
  <span
    ref={ref}
    className={cn("truncate font-medium", className)}
    {...props}
  />
))
ItemTitle.displayName = "ItemTitle"

const ItemDescription = React.forwardRef<
  HTMLSpanElement,
  React.HTMLAttributes<HTMLSpanElement>
>(({ className, ...props }, ref) => (
  <span
    ref={ref}
    className={cn("truncate text-xs text-muted-foreground", className)}
    {...props}
  />
))
ItemDescription.displayName = "ItemDescription"

export { Item, ItemMedia, ItemTitle, ItemDescription, itemVariants }
