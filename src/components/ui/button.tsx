import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-(--radius-button) text-sm font-bold transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /** Turquoise with navy text (never white). The public site keeps its navy primary. */
        primary:
          "gloss-accent bg-accent text-accent-foreground hover:brightness-105 [.brand-navy_&]:bg-primary [.brand-navy_&]:bg-none [.brand-navy_&]:shadow-none [.brand-navy_&]:text-primary-foreground [.brand-navy_&]:hover:bg-primary-hover [.brand-navy_&]:hover:brightness-100",
        accent: "gloss-accent bg-accent text-accent-foreground hover:brightness-105",
        /**
         * Manager Assistant entry: soft mint (navy in dark) with a turquoise icon, never a
         * turquoise fill, so it never competes with the main action. Pair with `AiLabel`.
         */
        assistant:
          "border border-ai-edge bg-ai-surface text-foreground hover:bg-tint [&_svg]:text-accent",
        ink: "gloss-ink bg-ink text-ink-foreground hover:opacity-90",
        inverse: "border border-ink-foreground/30 text-ink-foreground hover:bg-ink-foreground/10",
        secondary: "border border-foreground bg-surface text-foreground hover:bg-surface-muted",
        outline: "border border-accent-text bg-surface text-accent-text hover:bg-tint",
        ghost: "text-accent-text hover:bg-tint",
        destructive: "bg-danger text-danger-foreground hover:opacity-90",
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
