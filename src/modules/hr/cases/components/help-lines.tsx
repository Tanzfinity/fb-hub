import { useTranslations } from "next-intl";
import { ACAS_PHONE } from "../shared";

const tel = (n: string) => `tel:${n.replace(/[^\d+]/g, "")}`;
const LINK = "text-accent-text font-semibold underline underline-offset-4";

/** 999, somebody outside the business and the Acas helpline: always on the page, never behind a press. */
export function HelpLines({ name, phone }: { name: string | null; phone: string | null }) {
  const t = useTranslations("hr.speakUp.help");
  const to = (number: string) =>
    function Phone(c: React.ReactNode) {
      return (
        <a href={tel(number)} className={LINK}>
          {c}
        </a>
      );
    };
  return (
    <div className="flex flex-col gap-2">
      <p>{t.rich("danger", { a: to("999") })}</p>
      {name && phone ? <p>{t.rich("outside", { name, phone, a: to(phone) })}</p> : null}
      <p>{t.rich("acas", { phone: ACAS_PHONE, a: to(ACAS_PHONE) })}</p>
    </div>
  );
}
