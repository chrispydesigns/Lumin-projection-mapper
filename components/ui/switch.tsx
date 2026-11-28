"use client";

import * as SwitchPrimitive from "@radix-ui/react-switch";
import type React from "react";
import { cn } from "@/lib/utils";

export function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "peer inline-flex h-8 w-14 shrink-0 items-center rounded-full border border-border bg-secondary transition-colors data-[state=checked]:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-6 translate-x-1 rounded-full bg-white transition-transform data-[state=checked]:translate-x-7 data-[state=checked]:bg-[#1a1206]" />
    </SwitchPrimitive.Root>
  );
}
