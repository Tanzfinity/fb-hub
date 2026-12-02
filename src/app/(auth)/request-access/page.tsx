import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { RequestAccessForm } from "./request-access-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("access.request");
  return { title: t("title") };
}

export default function RequestAccessPage() {
  return <RequestAccessForm />;
}
