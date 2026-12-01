import { redirect } from "next/navigation";
import { requireUser } from "@/core/auth";
import { listMyOrganisations } from "@/core/tenancy";

/** Entry point after sign-in: go to the user's organisation, or set one up. */
export default async function AppIndexPage() {
  await requireUser("/app");
  const organisations = await listMyOrganisations();
  if (organisations.length === 0) redirect("/onboarding");
  redirect(`/app/${organisations[0].slug}`);
}
