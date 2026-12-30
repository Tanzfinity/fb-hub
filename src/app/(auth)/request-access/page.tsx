import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { RequestAccessForm } from "./request-access-form";
import { newAccessChallenge } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("access.request");
  return { title: t("title") };
}

export default async function RequestAccessPage({ searchParams }: PageProps<"/request-access">) {
  // A new signed challenge for every visit; the browser solves it while the person types.
  const challenge = await newAccessChallenge();
  return <RequestAccessForm challenge={challenge} demo={(await searchParams).for === "demo"} />;
}
