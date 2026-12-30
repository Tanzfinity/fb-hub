import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { pickClientMessages } from "@/i18n/client-namespaces";

/**
 * The words of the demo forms go to the browser on these pages only: every visitor gets the shared
 * sections (client-namespaces.ts), and the Console's own words are nobody else's business.
 */
export default async function DemosLayout({ children }: LayoutProps<"/admin/demos">) {
  const messages = await getMessages();
  return (
    <NextIntlClientProvider
      messages={{
        ...pickClientMessages(messages),
        platformAdmin: { demos: messages.platformAdmin.demos },
      }}
    >
      {children}
    </NextIntlClientProvider>
  );
}
