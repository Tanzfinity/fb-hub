import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { getWorkspace, isShowcase, type Workspace } from "@/core/tenancy";

/** One line on the pages with people's records, pay and money, in demos only. */
export async function DemoNote({ slug }: { slug: string }) {
  const ws = await getWorkspace(slug);
  if (!ws.organisation.is_demo) return null;
  // Real people's details may be here: say how to protect them, once per page and only until it is done.
  if (ws.demoKind === "own" && ws.user.aal === "aal2") return null;
  const t = await getTranslations("app.demo");
  return (
    <div data-demo-banner className="mb-6 md:mb-8">
      <Alert tone="info" live={false}>
        {ws.demoKind === "own"
          ? t.rich("ownNote", {
              link: (chunks) => (
                <Link
                  href="/account/security"
                  className="font-semibold underline underline-offset-2"
                >
                  {chunks}
                </Link>
              ),
            })
          : t(isShowcase(ws) ? "sharedRecords" : "ownRecords")}
      </Alert>
    </div>
  );
}

/** Whether this business's public pages are closed because it is a demo that was given (private.demo_not_public decides). */
export const closedToPublic = ({ demoKind }: Pick<Workspace, "demoKind">) =>
  demoKind === "own" || demoKind === "sample";

/** One line where a business sets up a page for the public: during a demo nobody outside can open it. */
export async function NotPublicNote({ ws }: { ws: Pick<Workspace, "demoKind"> }) {
  if (!closedToPublic(ws)) return null;
  const t = await getTranslations("app.demo");
  return (
    <Alert tone="info" live={false}>
      {t("notPublic")}
    </Alert>
  );
}
