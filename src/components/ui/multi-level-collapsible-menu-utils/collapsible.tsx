"use client"

import * as CollapsiblePrimitive from "@radix-ui/react-collapsible"
import * as React from "react"

const Collapsible = CollapsiblePrimitive.Root

interface CollapsibleTriggerProps
  extends React.ComponentPropsWithoutRef<typeof CollapsiblePrimitive.CollapsibleTrigger> {
  nativeButton?: boolean
  render?: React.ReactElement
}

const CollapsibleTrigger = React.forwardRef<
  React.ElementRef<typeof CollapsiblePrimitive.CollapsibleTrigger>,
  CollapsibleTriggerProps
>(({ nativeButton = true, render, children, ...props }, ref) => {
  if (nativeButton === false && render) {
    return (
      <CollapsiblePrimitive.CollapsibleTrigger asChild ref={ref} {...props}>
        {React.cloneElement(render, {}, children)}
      </CollapsiblePrimitive.CollapsibleTrigger>
    )
  }

  return (
    <CollapsiblePrimitive.CollapsibleTrigger ref={ref} {...props}>
      {children}
    </CollapsiblePrimitive.CollapsibleTrigger>
  )
})
CollapsibleTrigger.displayName = "CollapsibleTrigger"

const CollapsibleContent = CollapsiblePrimitive.CollapsibleContent

export { Collapsible, CollapsibleTrigger, CollapsibleContent }
