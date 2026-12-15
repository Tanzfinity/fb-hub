import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Bell } from "lucide-react";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { getWorkspace } from "@/core/tenancy";
import { formatDateTime, formatLongDate } from "@/core/time";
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
  const { data: items } = await supabase
    .from("notifications")
    .select("id, title, body, link, read_at, created_at")
    .eq("organisation_id", ws.organisation.id)
    .order("created_at", { ascending: false })
    .limit(50);
  const unread = (items ?? []).filter((n) => !n.read_at).length;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        kicker={formatLongDate(new Date())}
        title={t("title")}
        description={t("unreadCount", { count: unread })}
        actions={
          unread > 0 ? (
            <ActionForm action={markAllNotificationsRead}>
              <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
              <SubmitButton variant="secondary" size="md">
                {t("markAllRead")}
              </SubmitButton>
            </ActionForm>
          ) : undefined
        }
      />
      {!items?.length ? (
        <Card>
          <EmptyState icon={Bell} title={t("empty")} />
        </Card>
      ) : (
        <ListRows label={t("title")}>
          {items.map((n) => (
            <ListRow
              key={n.id}
              href={`/app/${ws.organisation.slug}/notifications/${n.id}`}
              // Opening a notification marks it as read, so it is never prefetched.
              linkProps={{ prefetch: false }}
              icon={Bell}
              tone={n.read_at ? "neutral" : "accent"}
              title={
                <span className={n.read_at ? "text-muted-foreground font-medium" : "font-bold"}>
                  {n.title}
                </span>
              }
              meta={[formatDateTime(n.created_at), n.body].filter(Boolean).join(" · ")}
              trailing={
                n.read_at ? null : (
                  <>
                    {/* The word from 640 px; a dot on phones, where the title needs the room. */}
                    <Badge tone="accent" className="max-sm:sr-only">
                      {t("unread")}
                    </Badge>
                    <span
                      aria-hidden
                      className="bg-primary size-2.5 shrink-0 rounded-full sm:hidden"
                    />
                  </>
                )
              }
            />
          ))}
        </ListRows>
      )}
    </div>
  );
}
