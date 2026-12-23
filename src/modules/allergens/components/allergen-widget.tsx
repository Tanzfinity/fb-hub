import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ShieldAlert } from "lucide-react";
import { Alert, Badge } from "@/components/ui/feedback";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { can, type Workspace } from "@/core/tenancy";

/** Dashboard card: approved dishes, dishes needing review and dishes not yet approved. */
export async function AllergenChangesWidget({ workspace }: { workspace: Workspace }) {
  const t = await getTranslations("app.dashboard");
  const ta = await getTranslations("allergens");
  const tw = await getTranslations("widgets");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("allergen_recipes")
    .select("approved_version_id, review_since")
    .eq("organisation_id", workspace.organisation.id)
    .eq("is_sub_recipe", false)
    .is("archived_at", null);
  const rows = data ?? [];
  const approved = rows.filter((r) => r.approved_version_id).length;
  const review = rows.filter((r) => r.review_since).length;
  const unapproved = rows.filter((r) => !r.approved_version_id).length;
  const manager = can(workspace, "allergens.manage") || can(workspace, "allergens.approve");
  const base = `/app/${workspace.organisation.slug}/allergens`;
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="bg-neutral-tint text-foreground flex size-10 items-center justify-center rounded-full">
            <ShieldAlert className="text-primary size-5" aria-hidden />
          </span>
          <CardTitle>{tw("allergen_changes")}</CardTitle>
        </div>
        {review ? <Badge tone="warning">{t("allergenReview", { count: review })}</Badge> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {error ? (
          <Alert tone="danger">{ta("loadFailed")}</Alert>
        ) : (
          <p>{t("allergenApproved", { count: approved })}</p>
        )}
        {manager && unapproved ? (
          <p className="text-muted-foreground">{t("allergenUnapproved", { count: unapproved })}</p>
        ) : null}
        <Link
          href={manager && (review || unapproved) ? `${base}/dishes` : base}
          className="text-primary inline-flex min-h-11 items-center self-start font-semibold hover:underline"
        >
          {t("openAllergens")}
        </Link>
      </CardContent>
    </Card>
  );
}
