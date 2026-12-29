import type { MetadataRoute } from "next";
import { helpGuides } from "@/help/guides";
import { legalSlugs } from "@/legal/documents";
import { siteOrigin } from "@/lib/site-origin";
import { INTEGRATIONS } from "./integrations/integrations";

/** The public pages, and nothing that belongs to a business or needs a sign-in. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = await siteOrigin();
  return [
    "",
    "/request-access",
    "/demo",
    "/integrations",
    ...INTEGRATIONS.map((i) => `/integrations/${i.key}`),
    "/help",
    ...helpGuides.map((g) => `/help/${g.slug}`),
    "/legal",
    ...legalSlugs.map((s) => `/legal/${s}`),
  ].map((path) => ({ url: `${origin}${path || "/"}` }));
}
