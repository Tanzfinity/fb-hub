import Link from "@/components/ui/link";
import { ArrowLeft } from "lucide-react";

/** Consistent page heading: eyebrow, title, optional description, actions and back link. */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  back,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="flex flex-col gap-3">
      {back ? (
        <Link
          href={back.href}
          className="text-accent-text flex items-center gap-1 self-start text-sm font-semibold hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden />
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h1 className="text-[26px] font-bold tracking-tight sm:text-[28px]">{title}</h1>
          {description ? <p className="text-muted-foreground max-w-2xl">{description}</p> : null}
        </div>
        {actions ? (
          <div className="flex flex-wrap gap-2 lg:shrink-0 lg:flex-nowrap">{actions}</div>
        ) : null}
      </div>
    </div>
  );
}
