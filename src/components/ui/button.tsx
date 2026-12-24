import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "ui-button inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-(--radius-button) text-(length:--button-text) font-bold transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /**
         * The page's main action: solid `--cta` (deep teal; plum in the signed-in app) with
         * the rim and shadow of `glass-rim`; every other button is `glass-button`. Heights and
         * corners come from tokens, so the signed-in app has 44 px, 10 px buttons. On the public site `.brand-navy` points `--cta` at its navy primary,
         * and `.brand-navy .glass-rim` drops the shadow there.
         */
        primary: "glass-rim bg-cta text-cta-foreground hover:bg-cta-hover",
        /** The same as `primary`: kept so older pages need no change. */
        accent: "glass-rim bg-cta text-cta-foreground hover:bg-cta-hover",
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
        sm: "h-11 px-4 sm:h-(--button-h-sm)",
        md: "h-11 px-(--button-x) sm:h-(--button-h)",
        lg: "h-12 px-7 text-base",
        icon: "ui-button-icon size-11 sm:size-(--button-h)",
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
