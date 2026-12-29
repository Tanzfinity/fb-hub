import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { getWorkspace } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { markAllNotificationsRead } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("notifications");
  return { title: t("title") };
}

export default async function NotificationsPage({
  params,
}: PageProps<"/app/[orgSlug]/notifications">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("notifications");
  const supabase = await createClient();
  const { data: items } = await loaded(
    supabase
      .from("notifications")
      .select("id, title, body, link, read_at, created_at")
      .eq("organisation_id", ws.organisation.id)
      .order("created_at", { ascending: false })
      .limit(50),
  );
  const unread = (items ?? []).filter((n) => !n.read_at).length;

  return (
    <div className="flex w-full flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("unreadCount", { count: unread })}
        actions={
          unread > 0 ? (
            <ActionForm action={markAllNotificationsRead}>
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <SubmitButton variant="secondary">{t("markAllRead")}</SubmitButton>
            </ActionForm>
          ) : undefined
        }
      />
      <ListRows title={t("title")} count={items?.length ?? 0}>
        {!items?.length ? (
          <EmptyState title={t("empty")} />
        ) : (
          items.map((n) => (
            <ListRow
              key={n.id}
              href={`/app/${ws.organisation.slug}/notifications/${n.id}`}
              // Opening a notification marks it as read, so it is never prefetched.
              linkProps={{ prefetch: false }}
              tone={n.read_at ? "neutral" : "accent"}
              title={
                <span className={n.read_at ? "text-muted-foreground font-medium" : "font-bold"}>
                  {n.title}
                </span>
              }
              fullTitle
              meta={[formatDateTime(n.created_at), n.body].filter(Boolean).join(" · ")}
              status={n.read_at ? undefined : { label: t("unread"), tone: "accent" }}
            />
          ))
        )}
      </ListRows>
    </div>
  );
}
