import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { ActionRow } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, type Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { loadLinks } from "../link-load";
import { LINKS_PATH, nothingYet } from "../links";
import { DisconnectButton } from "./link-forms";

/** Settings → Integrations: the accounting software, for whoever may manage it. Disconnecting works here with Finance switched off. */
export async function AccountsConnections({
  ws,
  mfa,
  connected,
}: {
  ws: Workspace;
  mfa: React.ReactNode;
  /** The business has, or had, a connection to accounting software. */
  connected: boolean;
}) {
  if (!can(ws, "integrations.manage") || !can(ws, "finance.manage")) return null;
  const t = await getTranslations("finance.links");
  const slug = ws.organisation.slug;
  const finance = ws.enabledModules.has("finance");
  const signedIn = twoStepOk(ws);
  const links = signedIn ? await loadLinks(ws) : null;
  if (signedIn && (!links || (finance ? nothingYet(links) : !links.companies.some((c) => c.link))))
    return null;
  // Without the second step nobody is told what is connected, and nobody is asked for it when nothing ever was.
  if (!signedIn && (finance || !connected)) return null;
  return (
    <TintBox heading="h2" tone="cream" title={t("title")}>
      {links ? (
        <div className="divide-border border-border divide-y border-t">
          {finance ? (
            <ActionRow title={t("settingsRow")}>
              <Button asChild variant="secondary">
                <Link href={`/app/${slug}${LINKS_PATH}`}>
                  {t("settingsOpen")}
                  <span className="sr-only">, {t("title")}</span>
                </Link>
              </Button>
            </ActionRow>
          ) : (
            links.companies.map((c) =>
              c.link ? (
                <ActionRow key={c.id} title={c.name} meta={c.link.external_name}>
                  {links.may_manage ? (
                    <DisconnectButton
                      orgSlug={slug}
                      link={c.link.id}
                      name={c.name}
                      external={c.link.external_name}
                    />
                  ) : null}
                </ActionRow>
              ) : null,
            )
          )}
        </div>
      ) : (
        <div className="border-border border-t px-5 py-4">{mfa}</div>
      )}
    </TintBox>
  );
}
