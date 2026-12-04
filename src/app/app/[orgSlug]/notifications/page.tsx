import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Bell, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { getWorkspace } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { cn } from "@/lib/utils";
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
        eyebrow={ws.organisation.name}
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
      <Card>
        <CardContent className="pt-5 sm:pt-6">
          {!items?.length ? (
            <EmptyState icon={Bell} title={t("empty")} />
          ) : (
            <ul className="divide-border flex flex-col divide-y">
              {items.map((n) => (
                <li key={n.id}>
                  <Link
                    href={`/app/${ws.organisation.slug}/notifications/${n.id}`}
                    prefetch={false}
                    className="hover:bg-background -mx-3 flex items-center gap-3 rounded-md px-3 py-3"
                  >
                    <span
                      className={cn(
                        "size-2.5 shrink-0 rounded-full",
                        n.read_at ? "bg-transparent" : "bg-accent",
                      )}
                      aria-hidden
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span
                        className={cn(
                          "relative truncate",
                          n.read_at ? "text-muted-foreground" : "font-semibold",
                        )}
                      >
                        {n.title}
                        {!n.read_at ? <span className="sr-only"> ({t("unread")})</span> : null}
                      </span>
                      {n.body ? (
                        <span className="text-muted-foreground truncate text-sm">{n.body}</span>
                      ) : null}
                      <span className="text-muted-foreground text-xs">
                        {formatDateTime(n.created_at)}
                      </span>
                    </span>
                    <ChevronRight className="text-muted-foreground size-4" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
