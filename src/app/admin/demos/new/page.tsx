import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AdminPageHeader } from "@/app/admin/admin-page-header";
import { uuidSchema } from "@/core/schemas";
import { londonToday } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { CreateDemoForm } from "../demo-forms";
import { givenDemos } from "../demos";
import { TwoStepNeeded } from "../two-step-needed";

const PATH = "/admin/demos/new";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("platformAdmin.demos.create");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/** Create a demo for a business: one form, then its personal link to copy. */
export default async function NewDemoPage({ searchParams }: PageProps<"/admin/demos/new">) {
  const given = await givenDemos(PATH);
  const t = await getTranslations("platformAdmin.demos");
  const id = uuidSchema.safeParse((await searchParams).request);
  const supabase = await createClient();
  const [{ data: modules }, { data: plans }, { data: request }] = await Promise.all([
    loaded(
      supabase.from("modules").select("key, name").eq("status", "available").order("sort_order"),
    ),
    loaded(
      supabase.from("plans").select("key, name, module_keys").is("archived_at", null).order("name"),
    ),
    id.success
      ? loaded(
          supabase
            .from("access_requests")
            .select("id, business_name, contact_name, email")
            .eq("id", id.data)
            .maybeSingle(),
        )
      : { data: null },
  ]);
  return (
    <>
      <AdminPageHeader
        title={t("create.title")}
        description={t("create.description")}
        back={{ href: "/admin/demos", label: t("back") }}
      />
      {given ? (
        <CreateDemoForm
          today={londonToday()}
          modules={modules ?? []}
          plans={(plans ?? []).map((p) => ({ key: p.key, name: p.name, modules: p.module_keys }))}
          start={
            request
              ? {
                  request: request.id,
                  business: request.business_name,
                  contact: request.contact_name,
                  email: request.email,
                }
              : {}
          }
          copiesFull={given.copies >= given.copies_max}
        />
      ) : (
        <TwoStepNeeded path={PATH} />
      )}
    </>
  );
}
