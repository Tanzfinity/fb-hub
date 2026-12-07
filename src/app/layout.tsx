import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { headers } from "next/headers";
import { getMessages, getTranslations } from "next-intl/server";
import { pickClientMessages } from "@/i18n/client-namespaces";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});
// Inter is the public site's typeface (.brand-navy). Not preloaded: only those pages use it.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

/**
 * Applies the saved theme ("light", "dark" or absent = follow the device) and
 * the collapsed sidebar before first paint (no flash). Tiny and dependency-free.
 */
// Light is the default. "dark" forces dark; "system" follows the device setting.
const THEME_SCRIPT = `try{var d=document.documentElement,t=localStorage.getItem("fbhub-theme");if(t==="dark")d.dataset.theme="dark";else if(t==="system")delete d.dataset.theme;if(localStorage.getItem("fbhub-sidebar")==="collapsed")d.dataset.sidebar="collapsed"}catch(e){}`;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("brand");
  return {
    title: { default: t("name"), template: `%s · ${t("name")}` },
    description: t("tagline"),
    applicationName: t("name"),
    manifest: "/manifest.webmanifest",
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef6f3" },
    { media: "(prefers-color-scheme: dark)", color: "#081214" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [t, messages, h] = await Promise.all([getTranslations("common"), getMessages(), headers()]);
  // Set per request by src/proxy.ts; the CSP only lets scripts with it run.
  const nonce = h.get("x-nonce") ?? undefined;
  // Only the sections browser code uses (see client-namespaces.ts), not the whole file.
  const clientMessages = pickClientMessages(messages);
  return (
    <html
      lang="en-GB"
      data-theme="light"
      className={`${jakarta.variable} ${inter.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="bg-primary text-primary-foreground sr-only rounded-md px-4 py-2 focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50"
        >
          {t("skipToContent")}
        </a>
        <NextIntlClientProvider messages={clientMessages}>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
