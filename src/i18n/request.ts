import { getRequestConfig } from "next-intl/server";

// English (UK) only for now. The architecture supports more locales later
// (profiles.preferred_locale); no translation services are used.
export const defaultLocale = "en-GB";
export const timeZone = "Europe/London";

export default getRequestConfig(async () => {
  return {
    locale: defaultLocale,
    timeZone,
    messages: (await import(`../messages/${defaultLocale}.json`)).default,
    formats: {
      dateTime: {
        short: { day: "2-digit", month: "2-digit", year: "numeric" },
        time: { hour: "2-digit", minute: "2-digit", hour12: false },
      },
    },
  };
});
