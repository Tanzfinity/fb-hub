import { cn } from "@/lib/utils";

/**
 * Feature card (landing style): white card with a 5px gradient strip along the top, an optional
 * icon in a blue-to-teal disc and a title. `strip` picks one of the four strip gradients.
 */
export function FeatureCard({
  strip = 1,
  icon,
  title,
  children,
  className,
}: {
  strip?: 1 | 2 | 3 | 4;
  icon?: React.ReactNode;
  title: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  const stripClass = {
    1: "before:bg-(image:--strip-1)",
    2: "before:bg-(image:--strip-2)",
    3: "before:bg-(image:--strip-3)",
    4: "before:bg-(image:--strip-4)",
  }[strip];
  return (
    <section
      data-strip={strip}
      className={cn(
        "bg-surface shadow-card relative flex flex-col gap-3 overflow-hidden rounded-[18px] border border-(--card-edge) p-5 pt-6 before:absolute before:inset-x-0 before:top-0 before:h-[5px] before:content-['']",
        stripClass,
        className,
      )}
    >
      <div className="flex items-center gap-3">
        {icon ? (
          <span
            aria-hidden="true"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-(image:--icon-disc) text-white [&_svg]:size-5"
          >
            {icon}
          </span>
        ) : null}
        <h2 className="min-w-0 text-lg leading-6 font-extrabold tracking-tight">{title}</h2>
      </div>
      {children}
    </section>
  );
}
