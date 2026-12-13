import { useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

/**
 * "See more (n)" under a short list (landing style): n is the rows the summary does not show,
 * taken from the data the page already loads. Renders nothing when every row is shown.
 */
export function SeeMoreLink({
  href,
  total,
  shown,
  className,
}: {
  href: string;
  total: number;
  shown: number;
  className?: string;
}) {
  const t = useTranslations("common");
  const more = total - shown;
  if (more <= 0) return null;
  return (
    <Link
      href={href}
      className={cn(
        "text-accent-text inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-bold hover:underline",
        className,
      )}
    >
      {t("seeMoreCount", { count: more })}
      <ArrowRight className="size-4" aria-hidden />
    </Link>
  );
}
