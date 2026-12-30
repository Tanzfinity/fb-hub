import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import { getWorkspace, isShowcase } from "@/core/tenancy";

/** One line on the pages with people's records, pay and money, in demos only. */
export async function DemoNote({ slug }: { slug: string }) {
  const ws = await getWorkspace(slug);
  if (!ws.organisation.is_demo) return null;
  const t = await getTranslations("app.demo");
  return (
    <div data-demo-banner className="mb-6 md:mb-8">
      <Alert tone="info" live={false}>
        {t(isShowcase(ws) ? "sharedRecords" : "ownRecords")}
      </Alert>
    </div>
  );
}
