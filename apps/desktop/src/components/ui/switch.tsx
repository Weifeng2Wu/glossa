"use client";

import * as SwitchPrimitive from "@radix-ui/react-switch";
import * as React from "react";

interface SwitchProps extends React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root> {
  className?: string;
}

export const Switch = React.forwardRef<
  React.ComponentRef<typeof SwitchPrimitive.Root>,
  SwitchProps
>(({ className, ...props }, ref) => (
  <SwitchPrimitive.Root
    ref={ref}
    className={`
      peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full
      border transition-colors duration-150
      focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background
      disabled:cursor-not-allowed disabled:opacity-50
      data-[state=checked]:bg-accent data-[state=checked]:border-accent
      data-[state=unchecked]:bg-surface-secondary data-[state=unchecked]:border-border data-[state=unchecked]:hover:border-border-dark
      ${className ?? ""}
    `.trim()}
    {...props}
  >
    <SwitchPrimitive.Thumb
      className={`
        pointer-events-none block size-3.5 rounded-full shadow-sm transition-transform duration-150
        data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-accent-foreground
        data-[state=unchecked]:translate-x-[2px] data-[state=unchecked]:bg-border-dark
      `.trim()}
    />
  </SwitchPrimitive.Root>
));
Switch.displayName = "Switch";
