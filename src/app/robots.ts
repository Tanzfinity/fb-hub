import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site-origin";

/**
 * Search engines are for the public pages (sitemap.ts). The booking and enquiry pages (/book, /enquire,
 * /embed) and the job pages (/jobs) are not listed here on purpose: they carry "noindex", and a search engine that may not open a
 * page cannot read that and may still list its address.
 */
export const PRIVATE_PATHS = [
  "/app",
  "/admin",
  "/account",
  "/api",
  "/auth",
  "/clock",
  "/event-document",
  "/invite",
  "/kiosk",
  "/onboarding",
  "/reset-password",
  "/suspended",
  "/verify",
];

export default async function robots(): Promise<MetadataRoute.Robots> {
  return {
    rules: { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
    sitemap: `${await siteOrigin()}/sitemap.xml`,
  };
}
