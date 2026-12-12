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
         * Turquoise with navy text (never white). The public site keeps its navy primary.
         * Coloured buttons keep their colour with a glass rim and shadow (`glass-rim`); neutral
         * ones are clear glass (`glass-button`), as iPhone buttons (owner, 12/12/2026).
         */
        primary:
          "gloss-accent glass-rim bg-accent text-accent-foreground hover:brightness-105 [.brand-navy_&]:bg-primary [.brand-navy_&]:bg-none [.brand-navy_&]:shadow-none [.brand-navy_&]:text-primary-foreground [.brand-navy_&]:hover:bg-primary-hover [.brand-navy_&]:hover:brightness-100",
        accent: "gloss-accent glass-rim bg-accent text-accent-foreground hover:brightness-105",
        /**
         * Manager Assistant entry: clear glass with a turquoise icon, never a turquoise fill, so
         * it never competes with the main action. Pair with `AiLabel`.
         */
        assistant: "glass-button text-foreground [&_svg]:text-accent",
        ink: "gloss-ink glass-rim bg-ink text-ink-foreground hover:opacity-90",
        inverse: "glass-button glass-on-dark text-ink-foreground",
        secondary: "glass-button text-foreground",
        outline: "glass-button text-accent-text",
        ghost: "text-accent-text hover:bg-tint",
        destructive: "gloss-danger glass-rim bg-danger text-danger-foreground hover:brightness-105",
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
