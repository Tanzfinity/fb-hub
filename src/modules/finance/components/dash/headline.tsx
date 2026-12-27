import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

export type Headline = {
  key: string;
  label: string;
  value: string;
  /** Red, where the figure itself is the problem: a till that is short. */
  tone?: "bad";
  /** What it is made of. */
  href?: string;
  /** A second value of the same figure, beside it: its share of sales. */
  beside?: string;
  /** Under it: the comparison, coloured, then quiet words. */
  against?: { words: string; tone: "good" | "bad" | "quiet" };
  note?: string;
};
/** The strip colours in turn, as on Home. */
const TONES = ["peach", "mauve", "cream"] as const;
const TONE = {
  good: "text-success font-semibold",
  bad: "text-(--danger-text) font-semibold",
  quiet: "",
} as const;

/** The answer in one sentence and its figures: the top of every first screen. */
export function Answer({
  answer,
  why,
  figures,
}: {
  /** Left out where the page is a list, not a first screen. */
  answer?: string;
  why?: string;
  figures: Headline[];
}) {
  return (
    <div className="flex flex-col gap-4">
      {answer ? (
        <div data-answer>
          <p className="text-[19px] leading-snug font-bold text-balance break-words">{answer}</p>
          {why ? <p className="text-muted-foreground mt-1">{why}</p> : null}
        </div>
      ) : null}
      <dl
        data-lifts
        className={cn(
          "grid grid-cols-2 gap-y-5",
          figures.length === 5
            ? "lg:grid-cols-5"
            : figures.length === 3
              ? "lg:grid-cols-3"
              : "lg:grid-cols-4",
        )}
      >
        {figures.map((f, i) => (
          <div
            key={f.key}
            data-figure={f.key}
            data-lift=""
            data-tone={TONES[i % TONES.length]}
            className="border-input flex min-w-0 flex-col px-4 max-lg:odd:pl-0 max-lg:even:border-l lg:border-l lg:px-6 lg:first:border-l-0 lg:first:pl-0"
          >
            <dt className="order-2 font-medium">
              {f.href ? (
                <Link
                  href={f.href}
                  className="relative underline-offset-4 before:absolute before:-inset-x-1 before:-inset-y-2.5 hover:underline"
                >
                  {f.label}
                </Link>
              ) : (
                f.label
              )}
            </dt>
            <dd className="order-1 text-[24px] leading-tight font-bold tracking-tight break-words tabular-nums lg:text-[32px]">
              <span className={cn("mr-2", f.tone && "text-(--danger-text)")}>{f.value}</span>
              {f.beside ? (
                <span className="text-muted-foreground inline-block text-base font-semibold tracking-normal">
                  {f.beside}
                </span>
              ) : null}
            </dd>
            <dd className="text-muted-foreground order-3 text-sm break-words">
              {f.against ? (
                <span className={TONE[f.against.tone]}>
                  {f.against.words}
                  {f.note ? ". " : ""}
                </span>
              ) : null}
              {f.note}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
