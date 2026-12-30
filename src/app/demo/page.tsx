import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CheckCircle2 } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentUser } from "@/core/auth";
import { DemoFrame } from "./demo-frame";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("demo");
  return { title: t("title"), robots: { index: false, follow: true } };
}

/** Old links to the demo that anybody could start end here: demos are given by Taventra Hub (30/12/2026). */
export default async function DemoPage() {
  const user = await getCurrentUser();
  const t = await getTranslations("demo");
  return (
    <DemoFrame>
      <Card>
        <CardHeader>
          <CardTitle as="h1" className="text-2xl font-extrabold">
            {t("title")}
          </CardTitle>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <ul className="flex flex-col gap-2 text-sm">
            {(["points.own", "points.sample", "points.personal"] as const).map((k) => (
              <li key={k} className="flex gap-2">
                <CheckCircle2 className="text-success size-5 shrink-0" aria-hidden />
                {t(k)}
              </li>
            ))}
          </ul>
          <Link href="/request-access?for=demo" className={buttonVariants({ size: "lg" })}>
            {t("request")}
          </Link>
          <p className="text-muted-foreground text-center text-sm">{t("hasLink")}</p>
          {user ? (
            <p className="text-center text-sm">
              {t("signedIn")}{" "}
              <Link href="/app" className="text-primary font-semibold hover:underline">
                {t("openWorkspace")}
              </Link>
            </p>
          ) : null}
        </CardContent>
      </Card>
    </DemoFrame>
  );
}
