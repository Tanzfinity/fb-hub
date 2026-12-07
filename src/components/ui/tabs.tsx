"use client";

import * as React from "react";
import { Tabs as TabsPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

const Tabs = TabsPrimitive.Root;
const TabsContent = TabsPrimitive.Content;

type Variant = "segmented" | "underline";
const VariantContext = React.createContext<Variant>("segmented");

const listStyles: Record<Variant, string> = {
  segmented: "relative inline-flex max-w-full gap-1 overflow-x-auto p-[5px]",
  underline: "border-border relative flex max-w-full gap-6 overflow-x-auto border-b",
};

const triggerStyles: Record<Variant, string> = {
  segmented:
    "text-muted-foreground data-[state=active]:bg-tint data-[state=active]:text-tint-foreground rounded-sm px-4 py-2 text-[13px] font-semibold",
  underline:
    "text-muted-foreground data-[state=active]:text-accent-text focus-visible:outline-offset-[-3px] px-0.5 pb-2.5 text-sm font-semibold data-[state=active]:shadow-[inset_0_-2px_var(--accent)]",
};

function TabsList({
  variant = "segmented",
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & { variant?: Variant }) {
  return (
    <VariantContext.Provider value={variant}>
      <TabsPrimitive.List className={cn(listStyles[variant], className)} {...props} />
    </VariantContext.Provider>
  );
}

function TabsTrigger({
  count,
  className,
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger> & { count?: number }) {
  const variant = React.useContext(VariantContext);
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex items-center gap-2 whitespace-nowrap transition-colors disabled:opacity-50",
        triggerStyles[variant],
        className,
      )}
      {...props}
    >
      {children}
      {count !== undefined ? (
        <span className="bg-surface-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-bold">
          <span className="sr-only"> (</span>
          {count}
          <span className="sr-only">)</span>
        </span>
      ) : null}
    </TabsPrimitive.Trigger>
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
