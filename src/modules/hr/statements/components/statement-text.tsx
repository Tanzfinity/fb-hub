import { useTranslations } from "next-intl";
import type { StatementBlock } from "../types";

/** The statement exactly as it is stored: the government's words with the employer's name and unions put in. */
export function StatementText({ content }: { content: StatementBlock[] }) {
  const t = useTranslations("hr.union.text");
  const out: React.ReactNode[] = [];
  for (let i = 0; i < content.length; i++) {
    const b = content[i];
    if (b.t === "li") {
      const items: string[] = [];
      let j = i;
      for (let c = content[j]; c?.t === "li"; c = content[++j]) items.push(c.text);
      out.push(
        <ul key={i} className="list-disc pl-6">
          {items.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>,
      );
      i = j - 1;
    } else if (b.t === "h2")
      out.push(
        <h2
          key={i}
          className={i ? "mt-3 text-lg font-bold" : "text-[22px] leading-tight font-bold"}
        >
          {b.text}
        </h2>,
      );
    else if (b.t === "h3")
      out.push(
        <h3 key={i} className="font-bold">
          {b.text}
        </h3>,
      );
    else if (b.t === "link")
      out.push(
        <p key={i}>
          <a
            href={b.text}
            target="_blank"
            rel="noreferrer"
            className="text-accent-text font-semibold break-all underline underline-offset-4"
          >
            {b.text}
          </a>
        </p>,
      );
    else if (b.t === "union")
      out.push(
        <div key={i} className="border-border border-l-2 pl-4 break-words">
          <p className="font-semibold">{b.name}</p>
          {b.covers ? <p>{b.covers}</p> : null}
          {b.email ? <p>{t("email", { value: b.email })}</p> : null}
          {b.phone ? <p>{t("phone", { value: b.phone })}</p> : null}
          {b.address ? <p>{t("address", { value: b.address })}</p> : null}
        </div>,
      );
    else out.push(<p key={i}>{b.text}</p>);
  }
  return (
    <article
      lang="en-GB"
      className="border-border bg-surface flex flex-col gap-3 rounded-(--radius-box) border px-5 py-6 md:px-10 md:py-9 print:border-0 print:p-0 [&>*]:max-w-[72ch]"
    >
      {out}
    </article>
  );
}
