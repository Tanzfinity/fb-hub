import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-(--radius-button) text-sm font-bold transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /**
         * The page's main action: solid blue with white text and the iPhone-style rim and shadow
         * (`glass-rim`). Option A (owner, 12/12/2026): one blue for the main button on each page;
         * every other button is clear glass (`glass-button`). The public site's primary token is
         * navy, and `.brand-navy .glass-rim` drops the shadow there.
         */
        primary: "glass-rim bg-primary text-primary-foreground hover:bg-primary-hover",
        /** The same as `primary`: kept so older pages need no change. */
        accent: "glass-rim bg-primary text-primary-foreground hover:bg-primary-hover",
        /**
         * Manager Assistant entry: clear glass with a turquoise icon, never a turquoise fill, so
         * it never competes with the main action. Pair with `AiLabel`.
         */
        assistant: "glass-button text-foreground [&_svg]:text-accent",
        ink: "glass-tint tint-ink",
        inverse: "glass-button glass-on-dark text-ink-foreground",
        secondary: "glass-button text-foreground",
        outline: "glass-button text-accent-text",
        ghost: "text-accent-text hover:bg-tint",
        destructive: "glass-tint tint-danger",
        link: "text-accent-text underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-9 px-4",
        md: "h-11 px-5 sm:h-10",
        lg: "h-12 px-7 text-base",
        icon: "size-11 sm:size-10",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { Button, buttonVariants };
