import { getTranslations } from "next-intl/server";
import { company } from "@/legal/company";

/** The company details required on the website (see src/legal/company.ts). */
export async function CompanyDetails({ className }: { className?: string }) {
  const t = await getTranslations("legal");
  const missing = t("missing");
  return (
    <div className={className}>
      <p>
        {t("company.line", {
          product: company.productName,
          name: company.legalName,
          country: company.registeredIn,
          number: company.companyNumber ?? missing,
          office: company.registeredOffice,
        })}
      </p>
      <p>
        {t("company.contact", {
          email: company.email ?? missing,
          telephone: company.telephone ?? missing,
        })}
      </p>
    </div>
  );
}
