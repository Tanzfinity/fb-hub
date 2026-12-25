import { getTranslations } from "next-intl/server";
import { company } from "@/legal/company";

/**
 * The company details required on the website (see src/legal/company.ts). A detail that is not
 * known yet is left out, and shows by itself once it is filled in there.
 */
export async function CompanyDetails({
  className,
  details = company,
}: {
  className?: string;
  details?: typeof company;
}) {
  const t = await getTranslations("legal.company");
  const { companyNumber: number, email, telephone } = details;
  const who = [
    t("line", {
      product: details.productName,
      name: details.legalName,
      country: details.registeredIn,
    }),
    number ? t("number", { number }) : null,
    t("office", { office: details.registeredOffice }),
  ].filter(Boolean);
  const contact = [
    email ? t("email", { email }) : null,
    telephone ? t("telephone", { telephone }) : null,
  ].filter(Boolean);
  return (
    <div className={className}>
      <p>{who.join(" ")}</p>
      {contact.length ? <p>{contact.join(" · ")}</p> : null}
    </div>
  );
}
